'use strict';
/**
 * server/index.js — مونتاژ اپلیکیشن Express.
 * ترتیب: پیکربندی → درایر داده → میدل‌ورها → مسیرها → صفحه‌ها → خطاها → listen
 */
const fs = require('fs');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');

const cfg = require('./config');
const db = require('./db');
const { store } = require('./store');
const M = require('./middleware/errors');
const logger = require('./lib/logger');

/**
 * boot(opts) → { app, server, port }
 * opts: { port, host, quiet } — quiet برای تست و اسکریپت‌های بررسی
 */
async function boot(opts = {}) {
  const c = cfg.get();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  cfg.ensureDataDir();
  await store().init().catch(async (e) => {
    logger.error('store init failed', { msg: e.message, driver: c.driver });
    if (c.driver === 'mysql') {
      // درایر MySQL بالا نیامد: پیام راهنما در حالت نصب‌نشده نمایش داده می‌شود
      c._dbError = e.message;
    }
    throw e;
  });

  app.use(M.securityHeaders);
  app.use(express.json({ limit: '96kb' }));
  app.use(express.urlencoded({ extended: false, limit: '96kb' }));
  app.use(cookieParser());

  // ---- سلامت ----
  app.get('/api/health', async (req, res) => {
    let ok = false;
    try { ok = await db.ping(); } catch (e) {}
    res.json({ ok: true, app: c.appName, driver: db.driver(), db: ok, installed: c.installed, time: new Date().toISOString(), version: pkgVersion() });
  });

  // ---- ویزارد نصب (همیشه در دسترس تا وقتی نصب نشده) ----
  app.use('/install', require('./routes/install'));

  const router = express.Router();
  router.use('/auth', require('./routes/auth'));
  router.use('/super', require('./routes/super'));
  router.use('/center', require('./routes/center'));
  router.use('/client', require('./routes/client'));
  router.use('/public', require('./routes/public'));
  app.use('/api', router);

  // ---- فایل‌های استاتیک و صفحه‌ها ----
  // ترتیب مهم است: فایل‌های real (css/js/svg) پیش از صفحه‌های گیت‌شده سرو می‌شوند
  // تا /super/super.js و /favicon.ico پشت redirect نصب گیر نیفتند.
  const PUB = path.join(c.root, 'public');
  const STA = { maxAge: c.env === 'dev' ? 0 : '1h', index: false };
  app.use(express.static(PUB, STA));
  app.get('/favicon.ico', (req, res) => res.sendFile(path.join(PUB, 'favicon.svg'), (err) => { if (err) res.status(204).end(); }));
  app.get(['/', '/index.html'], (req, res) => res.sendFile(path.join(PUB, 'landing.html')));
  app.get(['/super', '/super/'], gate(), (req, res) => res.sendFile(path.join(PUB, 'super/index.html')));
  app.get(['/center', '/center/'], gate(), (req, res) => res.sendFile(path.join(PUB, 'center/index.html')));
  app.get(['/exam', '/exam/', '/e/:token'], (req, res) => res.sendFile(path.join(PUB, 'exam/index.html')));

  app.use(M.notFound);
  app.use(M.handler);

  const port = opts.port != null ? opts.port : Number(process.env.PORT || c.port || 3000);
  const host = opts.host || '0.0.0.0';
  const server = await new Promise((resolve, reject) => {
    const sv = app.listen(port, host, () => {
      logger.info('server up', { port: sv.address().port, driver: db.driver(), installed: cfg.get().installed, env: c.env });
      if (!opts.quiet) {
        const base = baseNote(c, sv.address().port);
        /* eslint-disable no-console */
        console.log('\n  ┌──────────────────────────────────────────────────────────');
        console.log('  │  سامانه رازی روشن است  |  درایر داده: ' + db.driver());
        console.log('  │  http://localhost:' + sv.address().port + (base ? '   ← ' + base : ''));
        console.log('  │  نصب: /install   پنل: /super   مرکز: /center   آزمون: /e/<token>');
        console.log('  └──────────────────────────────────────────────────────────\n');
      }
      resolve(sv);
    });
    sv.on('error', (e) => { logger.error('listen error', { msg: e.message }); reject(e); });
  });
  return { app, server, port: server.address().port };
}

/** تا وقتی نصب کامل نشده، پنل‌ها به ویزارد هدایت می‌شوند (وضعیت را زنده می‌خواند تا پس از نصب وب، ری‌استارت لازم نباشد) */
function gate() {
  return (req, res, next) => {
    let installed = false;
    try { installed = !!cfg.get().installed; } catch (e) { installed = true; } // اگر خواندن کانفیگ نشد، مزاحم نشوید
    if (!installed) return res.redirect('/install');
    next();
  };
}
function pkgVersion() { try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version; } catch (e) { return '1.0.0'; } }
function baseNote(c, port) { return c.installed ? '' : 'هنوز نصب نشده — به /install بروید'; }

module.exports = { boot };
