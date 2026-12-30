'use strict';
/**
 * نقطه‌ی ورود. قبل از نصب: فقط ویزارد /install فعال است.
 * بعد از نصب (وجود storage/installed.lock): اپ اصلی بدون نیاز به ری‌استارت ساخته می‌شود.
 *
 * نکته‌ی مهم: اپ اصلی باید خارج از چرخه‌ی درخواست ساخته شود، چون express-rate-limit
 * ساخت محدودکننده را داخل هندلر درخواست خطا می‌داند (ERR_ERL_CREATED_IN_REQUEST_HANDLER).
 * جدول سشن هم قبل از mount شدن store ساخته می‌شود تا درخواست اول با خطای "table doesn't exist" مواجه نشود.
 */
const path = require('path');
const express = require('express');
const { loadEnv, isInstalled } = require('./src/config');

loadEnv();

const SESSIONS_DDL = `CREATE TABLE IF NOT EXISTS sessions (
  session_id varchar(128) COLLATE utf8mb4_bin NOT NULL,
  expires int(11) unsigned NOT NULL,
  data mediumtext COLLATE utf8mb4_bin,
  PRIMARY KEY (session_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;

let installerApp = null;
let mainReady = null;
let sessionStore = null;

function buildInstallerApp() {
  const helmet = require('helmet');
  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'], objectSrc: ["'none'"], frameAncestors: ["'none'"], formAction: ["'self'"],
      },
    },
  }));
  app.use(express.static(path.join(__dirname, 'public')));
  const { installerRouter } = require('./src/routes/installer');
  app.use('/install', installerRouter());
  app.get('/', (req, res) => res.redirect('/install'));
  app.use((req, res) => res.redirect('/install'));
  return app;
}

async function ensureSessionTable() {
  const db = require('./src/db');
  await db.query(SESSIONS_DDL);
}

async function buildMainApp() {
  await ensureSessionTable();
  const session = require('express-session');
  const helmet = require('helmet');
  const MySQLStore = require('express-mysql-session')(session);
  const { config } = require('./src/config');
  const { loadUser, csrfLocal, csrfProtect, flashLocal } = require('./src/middleware/auth');
  const c = config();

  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  app.locals.f = require('./src/utils/format');
  app.disable('x-powered-by');
  if (c.trustProxy) app.set('trust proxy', 1);

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        baseUri: ["'self'"],
      },
    },
  }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(express.json({ limit: '10kb' }));
  app.use(express.static(path.join(__dirname, 'public'), { maxAge: c.isProduction ? '7d' : 0 }));

  sessionStore = new MySQLStore({
    host: c.db.host,
    port: c.db.port,
    user: c.db.user,
    password: c.db.password,
    database: c.db.database,
    createDatabaseTable: false, // جدول را بالاتر ensureSessionTable ساخته است
    clearExpired: true,
    checkExpirationInterval: 15 * 60 * 1000,
    expiration: 8 * 60 * 60 * 1000,
  });
  app.use(session({
    name: 'xses.sid',
    secret: c.sessionSecret,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: c.isProduction && (c.appUrl.startsWith('https') || c.trustProxy),
      maxAge: 8 * 60 * 60 * 1000,
    },
  }));

  app.use(csrfLocal);
  app.use(flashLocal);
  app.use(loadUser);
  app.use(csrfProtect);

  app.use(require('./src/routes/auth').authRouter());
  app.use('/admin', require('./src/routes/admin').adminRouter());
  app.use('/center', require('./src/routes/center').centerRouter());
  app.use('/t', require('./src/routes/client').clientRouter());

  app.use((req, res) => res.status(404).render('error', { title: 'صفحه پیدا نشد', message: 'نشانی واردشده معتبر نیست.' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error('[error]', err && err.stack ? err.stack : err);
    // اگر پاسخ قبلاً شروع شده (مثلاً وسط یک استریم)، فقط اتصال را می‌بندیم تا ERR_HTTP_HEADERS_SENT رخ ندهد.
    if (res.headersSent) return next(err);
    if (err && err.type === 'entity.too.large') {
      return res.status(413).render('error', { title: 'درخواست بزرگ', message: 'حجم درخواست بیش از حد است.' });
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).render('error', { title: 'درخواست نامعتبر', message: 'بدنه‌ی درخواست خوانده نشد.' });
    }
    const status = err && err.status && err.status < 600 ? err.status : 500;
    return res.status(status).render('error', {
      title: status === 500 ? 'خطای داخلی' : 'خطا',
      message: err && err.expose ? err.message : 'مشکلی پیش آمد. لطفاً دوباره تلاش کنید.',
    });
  });
  return app;
}

/**
 * اپ اصلی را یک‌بار و خارج از درخواست می‌سازد. اگر ساخت ناموفق شد، دفعه‌ی بعد دوباره تلاش می‌شود.
 * setImmediate باعث می‌شود پشته‌ی ساخت، فریم هندلر Express نداشته باشد.
 */
function getMainApp() {
  if (!mainReady) {
    mainReady = new Promise((resolve, reject) => {
      setImmediate(() => {
        buildMainApp().then(resolve, (err) => {
          mainReady = null;
          reject(err);
        });
      });
    });
  }
  return mainReady;
}

const root = express();
root.use((req, res, next) => {
  if (!isInstalled()) {
    if (!installerApp) installerApp = buildInstallerApp();
    return installerApp(req, res, next);
  }
  getMainApp().then(
    (app) => app(req, res, next),
    (err) => {
      console.error('[startup]', err && err.stack ? err.stack : err);
      if (res.headersSent) return undefined;
      return res.status(500).send('<!doctype html><meta charset="utf-8"><p style="font-family:sans-serif;direction:rtl">اتصال به پایگاه داده برقرار نیست. تنظیمات storage/config.json و سرویس MySQL را بررسی کنید.</p>');
    }
  );
});

// Passenger (cPanel «Setup Node.js App») مقدار PORT را تعیین می‌کند؛ در تست‌ها NO_LISTEN=1.
if (!process.env.NO_LISTEN) {
  const target = process.env.PORT || 3000;
  root.listen(target, () => {
    console.log(`xses listening on ${target}`);
  });
}

/** بستن منابع (برای تست‌ها و خاموش کردن تمیز): استخر سشن و استخر اصلی دیتابیس. */
async function shutdown() {
  if (sessionStore) {
    const s = sessionStore;
    sessionStore = null;
    await new Promise((resolve) => s.close(() => resolve()));
  }
  mainReady = null;
  await require('./src/db').closePool();
}

module.exports = { root, buildMainApp, buildInstallerApp, getMainApp, ensureSessionTable, shutdown };
