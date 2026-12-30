/**
 * app.js — پیکربندی Express (بدون استارت سرور؛ server.js استارت می‌کند)
 */
'use strict';

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');

const config = require('./src/config');
const { isInstalled } = require('./src/config');
const { verifySession } = require('./src/middleware/auth');
const { checkConnection } = require('./src/db/pool');

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'src', 'views'));
app.set('trust proxy', 1); // پشت پروکسی cPanel / Passenger
app.disable('x-powered-by');

/* ===== امنیت پایه ===== */
/* مقادیر پیش‌فرض قالب در ابتدای زنجیره (حتی برای پاسخ‌های خطای زودهنگام مثل CSRF) */
app.use((req, res, next) => {
  res.locals.user = null;
  res.locals.path = req.path;
  res.locals.siteName = config.siteName || 'NEOSAAS';
  res.locals.installed = isInstalled();
  res.locals.fmtDate = fmtDate;
  next();
});

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
});

/** محافظت CSRF سبک: درخواست‌های تغییردهنده فقط از همان مبدأ مجازند */
app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (origin) {
    let originHost = '';
    try { originHost = new URL(origin).host; } catch (_) { originHost = ''; }
    if (originHost !== req.get('host')) {
      return res.status(403).render('error', { title: 'درخواست نامعتبر', message: 'درخواست از مبدأ مجاز ارسال نشده است.' });
    }
  }
  return next();
});

app.use(express.urlencoded({ extended: true, limit: '256kb' }));
app.use(express.json({ limit: '256kb' }));
app.use(express.static(path.join(__dirname, 'src', 'public'), { maxAge: '1d' }));

/* ===== متغیرهای عمومی قالب ===== */
const DATE_FMT = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
});
/** نمایش تاریخ شمسی برای مقادیر DATETIME (رشته یا Date) */
function fmtDate(v) {
  if (!v) return '—';
  const d = v instanceof Date ? v : new Date(String(v).replace(' ', 'T'));
  return isNaN(d.getTime()) ? String(v) : DATE_FMT.format(d);
}

/* ===== نشست ===== */
function buildSessionMiddleware() {
  const secret = config.appSecret || crypto.randomBytes(32).toString('hex');
  const opts = {
    secret,
    name: 'neosaas.sid',
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: 'auto', // روی HTTP هم کار می‌کند؛ روی HTTPS خودکار امن می‌شود
      maxAge: config.sessionTtl,
    },
  };
  try {
    const MysqlStore = require('./src/db/sessionStore');
    opts.store = new MysqlStore();
  } catch (e) {
    console.error('session store fallback to memory:', e.message);
  }
  return session(opts);
}
app.use(buildSessionMiddleware());

app.use((req, res, next) => {
  res.locals.user = (req.session && req.session.user) || null;
  next();
});

/* ===== بررسی زنده نصب و سلامت ===== */
app.get('/healthz', async (req, res) => {
  const db = await checkConnection();
  res.status(db.ok ? 200 : 503).json({
    ok: db.ok,
    installed: isInstalled(),
    database: db.ok ? 'connected' : 'unavailable',
  });
});

app.use('/install', require('./src/routes/install'));
app.use('/auth', require('./src/routes/auth'));

/* ===== محافظ نصب: تا نصب نشده همه‌چیز به جادوگر نصب می‌رود ===== */
app.use((req, res, next) => {
  if (!isInstalled()) return res.redirect('/install');
  return next();
});

/* ===== اعتبار حساب در هر درخواست ===== */
app.use(verifySession);

app.use('/admin', require('./src/routes/admin'));
app.use('/center', require('./src/routes/center'));
app.use('/exam', require('./src/routes/patient'));
app.use('/analytics', require('./src/routes/analytics'));

app.get('/', (req, res) => {
  if (!req.session.user) return res.redirect('/auth/login');
  if (req.session.user.role === 'super_admin') return res.redirect('/admin');
  return res.redirect('/center');
});

/* ===== 404 و خطا ===== */
app.use((req, res) => {
  res.status(404).render('error', { title: 'صفحه یافت نشد', message: 'نشانی مورد نظر وجود ندارد.' });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  console.error('[NEOSAAS] unhandled:', err);
  if (err && err.type === 'entity.too.large') {
    return res.status(413).render('error', { title: 'درخواست بزرگ', message: 'حجم درخواست بیش از حد مجاز است.' });
  }
  res.status(500).render('error', { title: 'خطای سرور', message: 'خطای داخلی سرور. لطفاً دوباره تلاش کنید.' });
});

module.exports = app;
