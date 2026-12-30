'use strict';

const path = require('path');
const fs = require('fs');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const state = require('./state');
const config = require('./config');
const { SwitchableStore } = require('./session-store');
const { csrfProtection, attachUser } = require('./auth');
const { sendError } = require('./render');
const { DomainError } = require('./services/errors');
const { SESSION_TTL_MS } = require('./bootstrap');

const PUBLIC_PREFIXES = ['/install', '/health', '/assets/', '/vendor/'];

function isPublicPath(p) {
  return PUBLIC_PREFIXES.some(prefix => (prefix.endsWith('/') ? p.startsWith(prefix) : p === prefix));
}

/**
 * Builds the Express application. `store` is the session store; when omitted a switchable
 * store is created and exposed as state.store so the installer can attach the MySQL store.
 */
function createApp({ store = null, sessionSecret = null } = {}) {
  const app = express();
  const sessionStore = store || new SwitchableStore();
  state.store = sessionStore;
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: null,
      },
    },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  }));

  app.use('/assets', express.static(config.paths.publicDir, { index: false, maxAge: '1h' }));
  app.use(
    '/vendor/vazirmatn',
    express.static(path.join(config.paths.root, 'node_modules', '@fontsource', 'vazirmatn', 'files'), { maxAge: '30d' })
  );

  app.use(express.urlencoded({ extended: false, limit: '16kb' }));

  app.use(session({
    name: 'ravansan.sid',
    secret: sessionSecret || config.sessionSecret(),
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    rolling: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: 'auto',
      maxAge: SESSION_TTL_MS,
    },
  }));

  app.use(csrfProtection);

  app.get('/health', asyncHealth);

  // Until the installer completes, only install and static assets are reachable.
  app.use((req, res, next) => {
    if (state.config) return next();
    if (isPublicPath(req.path)) return next();
    if (fs.existsSync(config.paths.config)) {
      return sendError(req, res, 503, 'سامانه به دیتابیس متصل نیست', 'فایل تنظیمات پیدا شد، اما اتصال به دیتابیس برقرار نشد. وضعیت MySQL را در cPanel بررسی کنید.');
    }
    return res.redirect('/install');
  });

  app.use(attachUser);

  app.use(require('./routes/install'));
  app.use(require('./routes/auth').router);
  app.use(require('./routes/take'));
  app.use(require('./routes/dashboard'));
  app.use(require('./routes/centers'));
  app.use(require('./routes/team'));
  app.use(require('./routes/clients'));
  app.use(require('./routes/invitations'));
  app.use(require('./routes/reports'));

  app.use((req, res) => sendError(req, res, 404, 'صفحه پیدا نشد', 'نشانی واردشده وجود ندارد یا جابه‌جا شده است.'));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof DomainError) return sendError(req, res, 400, 'درخواست نامعتبر', err.message);
    if (err && err.type === 'entity.too.large') return sendError(req, res, 413, 'داده بیش از حد بزرگ است', 'اطلاعات ارسالی بیش از حد مجاز است.');
    console.error('Unhandled error:', err && (err.code || err.message));
    return sendError(req, res, 500, 'خطای داخلی', 'مشکلی پیش آمد. چند لحظه بعد دوباره تلاش کنید.');
  });

  return app;
}

async function asyncHealth(req, res) {
  let database = state.pool ? 'unknown' : 'not-configured';
  if (state.pool) {
    try {
      await state.pool.query('SELECT 1');
      database = 'up';
    } catch {
      database = 'down';
    }
  }
  res.set('Cache-Control', 'no-store').json({ ok: database !== 'down', configured: Boolean(state.config), database });
}

module.exports = { createApp, isPublicPath };
