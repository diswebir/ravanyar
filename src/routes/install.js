'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const config = require('../config');
const db = require('../db');
const { hashPassword, passwordError, safeEqual, checkCsrf } = require('../security');
const { setSetting } = require('../services/settings');
const { seedDemoData } = require('../services/demoSeed');

const router = express.Router();

function preflightChecks() {
  const checks = [];
  const [maj, min] = process.versions.node.split('.').map(Number);
  const nodeOk = maj > 18 || (maj === 18 && min >= 18);
  checks.push({
    label: 'نسخه Node.js (حداقل ۱۸.۱۸)',
    ok: nodeOk,
    value: process.versions.node,
  });
  let writable = true;
  try {
    config.ensureStorage();
    fs.accessSync(config.PATHS.storage, fs.constants.W_OK);
  } catch (_) {
    writable = false;
  }
  checks.push({
    label: 'دسترسی نوشتن در پوشه storage/',
    ok: writable,
    value: writable ? 'آماده' : 'مجوز پوشه storage را روی ۷۵۵ یا ۷۷۵ بگذارید',
  });
  let depsOk = true;
  let sqliteOk = true;
  try {
    ['express', 'mysql2/promise', 'ejs', 'bcryptjs', 'qrcode', 'helmet', 'express-session'].forEach((m) => require(m));
  } catch (_) {
    depsOk = false;
  }
  try {
    require.resolve('sql.js');
  } catch (_) {
    sqliteOk = false;
  }
  checks.push({
    label: 'کتابخانه‌های هسته و درایور MySQL',
    ok: depsOk,
    value: depsOk ? 'تکمیل' : 'Run NPM Install را بزنید',
  });
  checks.push({
    label: 'درایور داخلی SQLite (بدون نیاز به کامپایل / SSH)',
    ok: sqliteOk,
    value: sqliteOk ? 'آماده (sql.js)' : 'پکیج sql.js نصب نیست',
  });
  return checks;
}

function safeSqlitePath(raw) {
  const name = String(raw || '').trim() || 'ravan-clinic.sqlite';
  // فقط نام فایل ساده داخل storage/ تا امکان path traversal وجود نداشته باشد
  const cleanName = path.basename(name).replace(/[^A-Za-z0-9._-]/g, '_');
  const finalName = cleanName.endsWith('.sqlite') || cleanName.endsWith('.db') ? cleanName : `${cleanName}.sqlite`;
  return {
    relative: path.posix.join('storage', finalName),
    absolute: path.join(config.PATHS.storage, finalName),
  };
}

function dbFromBody(b) {
  const driver = String(b.dbDriver || 'sqlite').toLowerCase() === 'mysql' ? 'mysql' : 'sqlite';
  if (driver === 'sqlite') {
    const sp = safeSqlitePath(b.sqliteFile);
    return {
      driver: 'sqlite',
      sqliteFile: path.basename(sp.relative),
      sqliteRelative: sp.relative,
      sqlitePath: sp.absolute,
    };
  }
  return {
    driver: 'mysql',
    host: String(b.dbHost || 'localhost').trim() || 'localhost',
    port: Number(b.dbPort) || 3306,
    database: String(b.dbName || '').trim(),
    user: String(b.dbUser || '').trim(),
    password: String(b.dbPass || ''),
  };
}

router.use((req, res, next) => {
  if (config.isInstalled() && req.path !== '/done') {
    return res.redirect('/login');
  }
  next();
});

const DEFAULT_VALUES = {
  dbDriver: 'sqlite',
  sqliteFile: 'ravan-clinic.sqlite',
  dbHost: 'localhost',
  dbPort: '3306',
  dbName: '',
  dbUser: '',
  clinicName: config.DEFAULT_CLINIC.name,
  clinicPhone: '',
  baseUrl: '',
  timezone: 'Asia/Tehran',
  adminName: '',
  adminEmail: '',
  installMode: 'clean',
};

router.get('/', (req, res) => {
  config.ensureInstallKey();
  res.render('install/index', {
    title: 'نصب روان‌کلینیک',
    checks: preflightChecks(),
    values: { ...DEFAULT_VALUES, baseUrl: `${req.protocol}://${req.get('host')}` },
    error: null,
    keyPath: 'storage/install-key.txt',
    installPage: true,
  });
});

router.post('/test-db', checkCsrf, async (req, res) => {
  const dbCfg = dbFromBody(req.body || {});
  if (dbCfg.driver === 'mysql' && (!dbCfg.database || !dbCfg.user)) {
    return res.status(400).json({ ok: false, message: 'نام دیتابیس و نام کاربری MySQL الزامی است.' });
  }
  try {
    const info = await db.testConnection(dbCfg);
    const label = dbCfg.driver === 'sqlite'
      ? `اتصال موفق! ${info.version} — فایل ذخیره: ${dbCfg.sqliteRelative} (تست فارسی utf8 تأیید شد)`
      : `اتصال موفق! MySQL ${info.version} (تست فارسی utf8mb4 تأیید شد)`;
    return res.json({ ok: true, version: info.version, message: label });
  } catch (err) {
    return res.status(400).json({ ok: false, message: db.describeDbError(err) });
  }
});

router.post('/', checkCsrf, async (req, res) => {
  const b = req.body || {};
  const values = { ...DEFAULT_VALUES, ...b };
  delete values.dbPass;
  delete values.adminPass;
  delete values.adminPassConfirm;
  const fail = (msg, status = 400) => res.status(status).render('install/index', {
    title: 'نصب روان‌کلینیک',
    checks: preflightChecks(),
    values,
    error: msg,
    keyPath: 'storage/install-key.txt',
    installPage: true,
  });

  const expectedKey = config.ensureInstallKey();
  if (!safeEqual(String(b.installKey || '').trim().toUpperCase(), expectedKey.toUpperCase())) {
    return fail('کلید یک‌بارمصرف نصب نامعتبر است. آن را از فایل storage/install-key.txt کپی کنید.', 403);
  }

  const dbCfg = dbFromBody(b);
  if (dbCfg.driver === 'mysql') {
    if (!dbCfg.database || !/^[A-Za-z0-9_]{1,64}$/.test(dbCfg.database)) {
      return fail('نام دیتابیس فقط باید شامل حروف لاتین، عدد و _ باشد.');
    }
    if (!dbCfg.user) return fail('نام کاربری MySQL الزامی است.');
  }

  const clinicName = String(b.clinicName || '').trim().slice(0, 160) || config.DEFAULT_CLINIC.name;
  const clinicPhone = String(b.clinicPhone || '').trim().slice(0, 40);
  const baseUrl = String(b.baseUrl || '').trim().replace(/\/+$/, '');
  if (baseUrl && !/^https?:\/\/[^\s/]+/.test(baseUrl)) {
    return fail('آدرس عمومی سایت باید با http:// یا https:// شروع شود.');
  }

  const adminName = String(b.adminName || '').trim().slice(0, 140);
  const adminEmail = String(b.adminEmail || '').trim().toLowerCase().slice(0, 190);
  const adminPass = String(b.adminPass || '');
  const installMode = String(b.installMode || 'clean').toLowerCase() === 'demo' ? 'demo' : 'clean';
  if (!adminName) return fail('نام مدیر کلینیک را وارد کنید.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) return fail('ایمیل مدیر معتبر نیست.');
  const pwErr = passwordError(adminPass);
  if (pwErr) return fail(pwErr);
  if (adminPass !== String(b.adminPassConfirm || '')) return fail('تکرار رمز عبور مطابقت ندارد.');

  let openedPool = null;
  let openedSqlite = null;
  let wroteConfig = false;
  try {
    await db.testConnection(dbCfg);
    if (dbCfg.driver === 'sqlite') {
      openedSqlite = await db.openSqlite(dbCfg.sqlitePath);
      await db.applySchema(openedSqlite, 'sqlite');
      db.setSqlite(openedSqlite);
    } else {
      openedPool = db.createMysqlPool(dbCfg);
      await db.applySchema(openedPool, 'mysql');
      db.setPool(openedPool);
    }

    const existing = await db.one("SELECT id FROM users WHERE role = 'admin' LIMIT 1");
    let adminId = existing ? existing.id : null;
    if (!existing) {
      const hash = await hashPassword(adminPass);
      const ins = await db.query(
        "INSERT INTO users (role, full_name, email, password_hash, status) VALUES ('admin', ?, ?, ?, 'active')",
        [adminName, adminEmail, hash]
      );
      adminId = ins.insertId;
    }

    await setSetting('clinic_name', clinicName);
    await setSetting('clinic_phone', clinicPhone);
    await setSetting('token_ttl_hours', '72');
    await setSetting('default_proctor_mode', 'standard');
    await setSetting('completion_message', config.DEFAULT_CLINIC.completionMessage);
    await db.query("INSERT INTO audit_logs (action, target) VALUES ('system.installed', ?)", [dbCfg.driver]);

    const savedDb = dbCfg.driver === 'sqlite'
      ? { driver: 'sqlite', sqlitePath: dbCfg.sqliteRelative }
      : { driver: 'mysql', host: dbCfg.host, port: dbCfg.port, database: dbCfg.database, user: dbCfg.user, password: dbCfg.password };

    const cfgPayload = {
      clinicName,
      baseUrl,
      timezone: String(b.timezone || 'Asia/Tehran').trim() || 'Asia/Tehran',
      sessionSecret: crypto.randomBytes(48).toString('hex'),
      tokenSecret: crypto.randomBytes(48).toString('hex'),
      db: savedDb,
      demoImported: installMode === 'demo',
      demoSummary: null,
      installedAt: new Date().toISOString(),
    };
    // نوشتن config.json پیش از seedDemoData تا رمزنگاری لینک‌های QR با tokenSecret واقعی انجام شود
    config.writeConfigFile(cfgPayload);
    wroteConfig = true;

    if (installMode === 'demo') {
      const demoSummary = await seedDemoData({ adminId });
      await db.query("INSERT INTO audit_logs (actor_id, action, target, meta) VALUES (?, 'system.demo_imported', 'demo', ?)", [
        adminId,
        JSON.stringify(demoSummary),
      ]);
      cfgPayload.demoSummary = demoSummary;
      config.writeConfigFile(cfgPayload);
    }

    config.markInstalled();
    config.removeInstallKey();

    // جلوگیری از ارسال کوکی قدیمی MemoryStore پس از سوییچ به نشست دیتابیسی (Bug #1)
    if (req.session) {
      await new Promise((resolve) => req.session.destroy(() => resolve()));
    }
    res.clearCookie('rc.sid');
    return res.redirect('/install/done');
  } catch (err) {
    if (wroteConfig && !config.isInstalled()) {
      try { fs.unlinkSync(config.PATHS.config); } catch (_) {}
    }
    if (openedPool) await openedPool.end().catch(() => {});
    if (openedSqlite) { try { openedSqlite.db.close(); } catch (_) {} }
    db.setPool(null);
    return fail(db.describeDbError(err), 500);
  }
});

router.get('/done', (req, res) => {
  if (!config.isInstalled()) return res.redirect('/install');
  const rawCfg = config.readConfigFile();
  const cfg = config.loadConfig();
  res.render('install/done', {
    title: 'نصب کامل شد',
    driver: cfg.db.driver,
    demoImported: Boolean(rawCfg.demoImported),
    demoSummary: rawCfg.demoSummary || null,
  });
});

module.exports = router;
