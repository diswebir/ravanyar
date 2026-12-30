'use strict';
const path = require('path');
const express = require('express');
const session = require('express-session');

const crypto = require('crypto');
const config = require('./config');
const db = require('./db');
const { audit } = require('./audit');
const { rateLimit } = require('./ratelimit');
const { securityHeaders, ensureCsrf, checkCsrf, verifyPassword } = require('./security');
const { makeFmt, ROLE_LABEL, STATUS_LABEL, GENDER_LABEL, AUDIT_LABEL } = require('./format');
const { flash } = require('./middleware-utils');
const reportText = require('./report-text');

const ROOT = path.join(__dirname, '..');
const MemoryStore = session.MemoryStore;

// مسیرهایی که پوسته‌ی پنل (sidebar) ندارند
const BARE_PATH = /^\/(t|install|login|healthz)(\/|$)/;
// مسیرهایی که نیازی به توکن CSRF در قالب ندارند (صفحات عمومی آزمون‌دهنده)
const NO_CSRF_PATH = /^\/(t|healthz)(\/|$)/;

// ذخیره‌ساز سشن: قبل از نصب در حافظه، بعد از نصب در MySQL
class DynamicStore extends session.Store {
  constructor() {
    super();
    this.mem = new MemoryStore();
  }
  get(sid, cb) {
    if (!db.hasPool()) return this.mem.get(sid, cb);
    db.one('SELECT data, expires FROM sessions WHERE sid = ?', [sid])
      .then((row) => {
        if (!row || Number(row.expires) < Date.now()) return cb(null, null);
        cb(null, JSON.parse(row.data));
      })
      .catch(cb);
  }
  set(sid, sess, cb) {
    if (!db.hasPool()) return this.mem.set(sid, sess, cb);
    const exp = sess.cookie && sess.cookie.expires
      ? new Date(sess.cookie.expires).getTime()
      : Date.now() + 8 * 3600 * 1000;
    db.query('REPLACE INTO sessions (sid, data, expires) VALUES (?, ?, ?)', [sid, JSON.stringify(sess), exp])
      .then(() => cb && cb(null))
      .catch((e) => cb && cb(e));
  }
  destroy(sid, cb) {
    if (!db.hasPool()) return this.mem.destroy(sid, cb);
    db.query('DELETE FROM sessions WHERE sid = ?', [sid])
      .then(() => cb && cb(null))
      .catch((e) => cb && cb(e));
  }
  touch(sid, sess, cb) { this.set(sid, sess, cb); }
}

// محدودکننده تلاش ورود ناموفق (به‌ازای IP + ایمیل)
const loginFails = new Map();
function loginLocked(key) {
  const rec = loginFails.get(key);
  return !!rec && rec.count >= 5 && Date.now() - rec.at < 15 * 60 * 1000;
}
function recordFail(key) {
  const rec = loginFails.get(key) || { count: 0, at: 0 };
  if (Date.now() - rec.at > 15 * 60 * 1000) rec.count = 0;
  rec.count += 1;
  rec.at = Date.now();
  loginFails.set(key, rec);
}

async function loadUser(req, res, next) {
  if (!req.session.userId) return next();
  try {
    const u = await db.one('SELECT id, role, name, email, center_id, status FROM users WHERE id = ?', [req.session.userId]);
    if (!u || u.status !== 'active') {
      req.session.userId = null;
      return next();
    }
    if (u.role !== 'superadmin') {
      const c = await db.one('SELECT * FROM centers WHERE id = ?', [u.center_id]);
      if (!c || c.status !== 'active') {
        req.session.userId = null;
        flash(req, 'error', 'حساب مرکز شما فعال نیست. با پشتیبانی تماس بگیرید.');
        return next();
      }
      u.center = c;
    }
    req.user = u;
    res.locals.user = u;
    res.locals.shell = !BARE_PATH.test(req.path);
    next();
  } catch (e) {
    next(e);
  }
}

function createApp() {
  const app = express();
  const cfg0 = config.loadConfig();
  app.set('view engine', 'ejs');
  app.set('views', path.join(ROOT, 'views'));
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.get('/healthz', (req, res) => res.json({ ok: true, installed: config.isInstalled() }));
  app.use(securityHeaders);
  app.use(express.static(path.join(ROOT, 'public'), { maxAge: '1h', index: false }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(express.json({ limit: '100kb' }));

  app.use(session({
    name: 'psy.sid',
    secret: cfg0.sessionSecret,
    resave: false,
    saveUninitialized: false,
    store: new DynamicStore(),
    cookie: { httpOnly: true, sameSite: 'lax', secure: 'auto', maxAge: 8 * 60 * 60 * 1000 },
  }));

  // متغیرهای مشترک قالب‌ها
  app.use((req, res, next) => {
    const cfg = config.loadConfig();
    res.locals.siteName = cfg.siteName;
    res.locals.text = reportText;
    res.locals.fmt = makeFmt(cfg.timezone);
    res.locals.labels = { role: ROLE_LABEL, status: STATUS_LABEL, gender: GENDER_LABEL, audit: AUDIT_LABEL };
    // صفحات داده‌ی شخصی و پنل نباید در کش مرورگر یا پروکسی بمانند
    res.setHeader('Cache-Control', 'no-store');
    res.locals.user = null;
    res.locals.shell = false;
    res.locals.nav = req.path;
    res.locals.testMode = false;
    res.locals.csrf = NO_CSRF_PATH.test(req.path) ? '' : ensureCsrf(req);
    res.locals.flash = req.session.flash || null;
    delete req.session.flash;
    next();
  });

  // ویزارد نصب (قبل از هر چیز دیگر)
  app.use('/install', require('./routes/install'));
  app.use((req, res, next) => {
    if (!config.isInstalled()) return res.redirect('/install');
    next();
  });

  app.use(loadUser);

  app.get('/', (req, res) => {
    if (!req.user) return res.redirect('/login');
    return res.redirect(req.user.role === 'superadmin' ? '/admin' : '/center');
  });

  app.get('/login', (req, res) => {
    if (req.user) return res.redirect('/');
    res.render('login', { title: 'ورود', error: null, email: '' });
  });

  const loginLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 30, message: 'تلاش ورود زیاد بود؛ ۱۰ دقیقه بعد دوباره امتحان کنید.' });
  app.post('/login', loginLimiter, checkCsrf, async (req, res, next) => {
    const email = String(req.body.email || '').trim().toLowerCase().slice(0, 190);
    const key = `${req.ip}|${email}`;
    const fail = (status, msg) => res.status(status).render('login', { title: 'ورود', error: msg, email });
    if (loginLocked(key)) return fail(429, 'تلاش‌های ناموفق زیاد بود. ۱۵ دقیقه بعد دوباره امتحان کنید.');
    try {
      const u = await db.one("SELECT * FROM users WHERE email = ? AND status = 'active'", [email]);
      if (!u || !verifyPassword(req.body.password, u.password_hash)) {
        recordFail(key);
        await audit(req, 'auth.login_failed', {
          actorId: null, centerId: null,
          target: crypto.createHash('sha256').update(email).digest('hex').slice(0, 16),
        });
        return fail(401, 'ایمیل یا رمز عبور نادرست است.');
      }
      if (u.role !== 'superadmin') {
        const c = await db.one('SELECT status FROM centers WHERE id = ?', [u.center_id]);
        if (!c || c.status !== 'active') return fail(403, 'حساب مرکز شما فعال نیست. با پشتیبانی تماس بگیرید.');
      }
      loginFails.delete(key);
      req.session.regenerate((err) => {
        if (err) return next(err);
        req.session.userId = u.id;
        req.session.save((err2) => {
          if (err2) return next(err2);
          db.query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [u.id]).catch(() => {});
          audit(req, 'auth.login', { actorId: u.id, centerId: u.center_id });
          res.redirect(u.role === 'superadmin' ? '/admin' : '/center');
        });
      });
    } catch (e) {
      next(e);
    }
  });

  app.post('/logout', checkCsrf, (req, res) => {
    req.session.destroy(() => res.redirect('/login'));
  });

  app.use('/account', require('./routes/account'));
  app.use('/admin', require('./routes/admin'));
  app.use('/center', require('./routes/center'));
  // آزمون‌دهنده با یک لینک کار می‌کند؛ محدودیت نرخ برای جلوگیری از حدس زدن توکن و سوءاستفاده
  app.use('/t', rateLimit({ windowMs: 10 * 60 * 1000, max: 3000 }), require('./routes/patient'));

  app.use((req, res) => res.status(404).render('error', { title: 'یافت نشد', message: 'صفحه مورد نظر پیدا نشد.' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err);
    if (res.headersSent) return;
    res.status(500).render('error', { title: 'خطای سیستم', message: 'خطایی رخ داد. دوباره تلاش کنید؛ اگر تکرار شد، با پشتیبانی تماس بگیرید.' });
  });

  return app;
}

// اتصال دیتابیس هنگام شروع، اگر نصب شده باشد
async function bootDb() {
  if (!config.isInstalled()) return;
  const cfg = config.loadConfig();
  const pool = db.createPool(cfg.db);
  db.setPool(pool);
  // مهاجرت خودکار: جداول جدید (مثل audit_logs) برای نصب‌های قبلی ساخته می‌شوند؛ دستورها idempotent هستند
  await db.applySchema(pool);
}

module.exports = { createApp, bootDb };
