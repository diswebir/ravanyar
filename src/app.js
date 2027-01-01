'use strict';
const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const config = require('./config');
const db = require('./db');
const { DynamicDbStore } = require('./sessionStore');
const { ensureCsrf } = require('./security');
const { makeFmt, ROLE_LABEL, STATUS_LABEL, GENDER_LABEL, VALIDITY_LABEL, BAND_LABEL, PROCTOR_EVENT_LABEL, AUDIT_LABEL, normalizeIranPhone } = require('./utils/format');
const { getSettings } = require('./services/settings');
const { loadUser, canViewReports } = require('./middleware/auth');
const pkg = require('../package.json');

const ROOT = path.join(__dirname, '..');
const BARE_PATH = /^\/(t|install|login|healthz)(\/|$)/;
const NO_CSRF_PATH = /^\/(t|healthz)(\/|$)/;

function createApp() {
  config.ensureStorage();
  const app = express();
  const cfg0 = config.loadConfig();

  app.set('view engine', 'ejs');
  app.set('views', path.join(ROOT, 'views'));
  app.disable('x-powered-by');
  if (cfg0.trustProxy) app.set('trust proxy', 1);

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        styleSrcAttr: ["'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: null,
      },
    },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  }));

  // Bug #22: جلوگیری از ایندکس شدن صفحات خصوصی کلینیک و لینک‌های QR در موتورهای جستجو
  app.use((req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    next();
  });

  app.use(express.static(path.join(ROOT, 'public'), { maxAge: '7d', index: false }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(express.json({ limit: '64kb' }));

  app.get('/healthz', async (req, res) => {
    let dbOk = false;
    if (db.hasPool()) {
      try {
        await db.one('SELECT 1 AS ok');
        dbOk = true;
      } catch (_) {}
    }
    res.set('Cache-Control', 'no-store').json({
      ok: !config.isInstalled() || dbOk,
      installed: config.isInstalled(),
      driver: db.getDriver() || (config.isInstalled() ? config.loadConfig().db.driver : 'unconfigured'),
      database: dbOk ? 'connected' : 'unavailable',
      version: pkg.version,
    });
  });

  app.use(session({
    name: 'rc.sid',
    secret: cfg0.sessionSecret,
    resave: false,
    saveUninitialized: false,
    store: new DynamicDbStore(),
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: 'auto',
      maxAge: 10 * 3600 * 1000,
    },
  }));

  // Bug #26: خطای داخل middleware غیرهمزمان در Express 4 با try/catch به error handler هدایت می‌شود
  app.use(async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store');
      const cfg = config.loadConfig();
      const settings = config.isInstalled() ? await getSettings() : {};
      res.locals.clinicName = settings.clinic_name || cfg.clinicName;
      res.locals.settings = settings;
      res.locals.fmt = makeFmt(cfg.timezone);
      res.locals.normalizePhone = normalizeIranPhone;
      res.locals.appVersion = pkg.version;
      res.locals.labels = {
        role: ROLE_LABEL,
        status: STATUS_LABEL,
        gender: GENDER_LABEL,
        validity: VALIDITY_LABEL,
        band: BAND_LABEL,
        proctor: PROCTOR_EVENT_LABEL,
        audit: AUDIT_LABEL,
      };
      res.locals.user = null;
      res.locals.shell = !BARE_PATH.test(req.path);
      res.locals.nav = req.path;
      res.locals.canViewReports = false;
      res.locals.csrf = NO_CSRF_PATH.test(req.path) ? '' : ensureCsrf(req);
      res.locals.flash = req.session && req.session.flash ? req.session.flash : null;
      if (req.session) delete req.session.flash;
      res.locals.printMode = false;
      res.locals.examMode = false;
      res.locals.installPage = false;
      next();
    } catch (err) {
      next(err);
    }
  });

  app.use('/install', require('./routes/install'));
  app.use((req, res, next) => {
    if (!config.isInstalled()) return res.redirect('/install');
    next();
  });

  app.use(loadUser);
  app.use((req, res, next) => {
    res.locals.canViewReports = canViewReports(req.user);
    next();
  });

  const patientLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 240,
    skip: () => process.env.NODE_ENV === 'test',
    standardHeaders: 'draft-7',
    legacyHeaders: false,
  });

  app.use('/t', patientLimiter, require('./routes/take'));
  app.use(require('./routes/auth'));
  app.use('/couples', require('./routes/couples'));
  app.use(require('./routes/clinic'));

  app.use((req, res) => {
    res.status(404).render('error', { title: 'صفحه یافت نشد', message: 'نشانی واردشده وجود ندارد.' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (res.headersSent) return;
    if (err && err.type === 'entity.too.large') {
      return res.status(413).render('error', { title: 'درخواست بیش‌ازحد بزرگ است', message: 'حجم اطلاعات ارسالی بیشتر از حد مجاز است.' });
    }
    console.error('[ravan-clinic] Error:', err && err.stack ? err.stack : err);
    res.status(500).render('error', {
      title: 'خطای داخلی سامانه',
      message: 'مشکلی رخ داد. دوباره تلاش کنید یا بخش عیب‌یابی مدیر را بررسی کنید.',
    });
  });

  return app;
}

async function bootDb() {
  if (!config.isInstalled()) return;
  const cfg = config.loadConfig();
  if (cfg.db.driver === 'sqlite') {
    const state = await db.openSqlite(cfg.db.sqlitePath);
    await db.applySchema(state, 'sqlite');
    db.setSqlite(state);
    return;
  }
  const pool = db.createMysqlPool(cfg.db);
  db.setPool(pool);
  await db.applySchema(pool, 'mysql');
}

module.exports = { createApp, bootDb };
