'use strict';
/**
 * ساخت برنامه‌ی Express و ترتیب میان‌افزارها:
 *   امنیت ‹ فایل‌های ایستا ‹ نشست ‹ CSRF ‹ نصب (بدون DB) ‹ دروازه‌ی DB ‹ کاربر فعلی ‹ مسیرها ‹ 404 ‹ خطا
 */
const fs = require('fs');
const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const config = require('./config');
const db = require('./db');
const box = require('./crypto-box');
const { runMigrations } = require('./migrations');
const { MySqlSessionStore, SwitchableStore } = require('./session-store');
const security = require('./security');
const { loadUser } = require('./middleware/auth');
const { renderErrorPage } = require('./error-page');

const RETRY_MS = 5000;

async function createApp(options = {}) {
  const rootDir = options.rootDir || path.resolve(__dirname, '..');
  const paths = config.storagePaths(rootDir, options.storageDir);
  fs.mkdirSync(paths.storage, { recursive: true, mode: 0o700 });

  const secret = config.getOrCreateSecret(paths.secret, process.env.SESSION_SECRET);
  box.init(secret);

  // پیش از اتصال به پایگاه‌داده نشست در حافظه است؛ بعد از اتصال به MySQL منتقل می‌شود
  const store = new SwitchableStore(new session.MemoryStore());
  const state = { ready: false, installedAt: null, lastError: '', lastTry: 0, publicUrl: '' };
  const isInstalled = () => fs.existsSync(paths.config);

  async function connect(cfg) {
    const pool = db.createPool(cfg);
    db.setPool(pool);
    try {
      await runMigrations(pool);
    } catch (err) {
      db.setPool(null);
      await pool.end().catch(() => {});
      state.ready = false;
      state.lastError = db.describeDbError(err);
      console.error('[db] migration/connection failed:', err && err.code ? err.code : '', err && err.message);
      throw err;
    }
    store.switchTo(new MySqlSessionStore());
    state.ready = true;
    state.lastError = '';
    state.publicUrl = cfg.publicUrl || '';
  }

  /** اگر پیکربندی هست ولی اتصال نیست، هر چند ثانیه یک‌بار دوباره تلاش می‌کند (مثلاً بعد از ریستارت سرور) */
  let inflight = null;

  /** یک اتصال هم‌زمان؛ درخواست‌های همزمان منتظر همان تلاش می‌مانند */
  function ensureReady() {
    if (state.ready) return Promise.resolve(true);
    if (!isInstalled()) return Promise.resolve(false);
    if (inflight) return inflight;
    if (Date.now() - state.lastTry < RETRY_MS) return Promise.resolve(false);
    state.lastTry = Date.now();
    inflight = (async () => {
      try {
        const raw = JSON.parse(fs.readFileSync(paths.config, 'utf8'));
        const cfg = config.readDbConfig(paths.config);
        if (!cfg) throw new Error('فایل پیکربندی پایگاه‌داده ناقص است.');
        await connect({ ...cfg, publicUrl: raw.publicUrl || '' });
        return true;
      } catch (_) {
        return false;
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  await ensureReady();

  const ctx = {
    paths,
    state,
    isInstalled,
    ensureReady,
    /** پس از نصب موفق؛ پایگاه‌داده را installer آماده کرده است */
    async onInstalled() {
      const raw = JSON.parse(fs.readFileSync(paths.config, 'utf8'));
      state.publicUrl = raw.publicUrl || '';
      state.installedAt = new Date().toISOString().slice(0, 10);
      store.switchTo(new MySqlSessionStore());
      state.ready = true;
      state.lastError = '';
    },
  };

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'"],
        'style-src-attr': ["'unsafe-inline'"],
        'img-src': ["'self'", 'data:'],
        'font-src': ["'self'"],
        'form-action': ["'self'"],
        'frame-ancestors': ["'none'"],
        'base-uri': ["'self'"],
        'object-src': ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  }));

  app.use('/static', express.static(path.join(rootDir, 'public'), {
    maxAge: '1d', index: false, dotfiles: 'ignore',
  }));

  app.use(express.urlencoded({ extended: false, limit: '32kb' }));

  app.use(session({
    name: 'rs.sid',
    secret,
    resave: false,
    saveUninitialized: false,
    store,
    proxy: true,
    rolling: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: 'auto',
      maxAge: 8 * 60 * 60 * 1000,
      path: '/',
    },
  }));

  app.use(security.csrfProtection);

  app.get('/healthz', (req, res) => {
    res.set('Cache-Control', 'no-store').json({
      ok: true,
      installed: isInstalled(),
      database: state.ready ? 'connected' : 'unavailable',
    });
  });

  // نصب باید بدون پایگاه‌داده‌ی آماده کار کند
  app.use(require('./routes/install')(ctx));

  // دروازه‌ی پایگاه‌داده برای همه‌ی بخش‌های بعدی
  app.use(async (req, res, next) => {
    try {
      if (await ensureReady()) return next();
      if (!isInstalled()) return res.redirect(303, '/install');
      return renderErrorPage(req, res, 503, 'سامانه به پایگاه‌داده دسترسی ندارد',
        'لطفاً چند دقیقه بعد دوباره تلاش کنید. اگر مشکل ادامه داشت، تنظیمات پایگاه‌داده را در File Manager بررسی کنید.');
    } catch (err) {
      return next(err);
    }
  });

  app.use(loadUser);

  app.use(require('./routes/auth')());
  app.use(require('./routes/admin')());
  app.use(require('./routes/center')(ctx));
  app.use(require('./routes/participant')());
  app.use(require('./routes/system')(ctx)); // شامل 404

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.too.large') {
      return renderErrorPage(req, res, 413, 'درخواست بیش‌ازحد بزرگ است', 'لطفاً اطلاعات را کوتاه‌تر وارد کنید.');
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).end();
    }
    console.error('[unhandled]', req.method, req.path, err && err.stack ? err.stack : err);
    return renderErrorPage(req, res, 500, 'خطای داخلی سامانه', 'این خطا ثبت شد. اگر تکرار شد، با پشتیبانی تماس بگیرید.');
  });

  return app;
}

module.exports = { createApp };
