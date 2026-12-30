'use strict';
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const config = require('../config');
const db = require('../db');
const { hashPassword, passwordError, checkCsrf } = require('../security');

const router = express.Router();

function envChecks() {
  const checks = [];
  const major = Number(process.versions.node.split('.')[0]);
  checks.push({ label: 'نسخه Node.js (حداقل ۱۸)', ok: major >= 18, value: process.versions.node });
  let writable = true;
  try {
    fs.mkdirSync(config.CONFIG_DIR, { recursive: true });
    fs.accessSync(config.CONFIG_DIR, fs.constants.W_OK);
  } catch (e) {
    writable = false;
  }
  checks.push({ label: 'دسترسی نوشتن در پوشه config', ok: writable, value: writable ? 'آماده' : 'مجوز پوشه را ۷۵۵ یا ۷۷۷ کنید' });
  return checks;
}

function dbFromBody(b) {
  return {
    host: String(b.dbHost || '').trim() || 'localhost',
    port: Number(b.dbPort) || 3306,
    database: String(b.dbName || '').trim(),
    user: String(b.dbUser || '').trim(),
    password: String(b.dbPass || ''),
  };
}

function validTz(tz) {
  try { new Intl.DateTimeFormat('fa-IR', { timeZone: tz }); return true; } catch (e) { return false; }
}

router.use((req, res, next) => {
  if (config.isInstalled() && req.path !== '/done') return res.status(404).render('error', { title: 'یافت نشد', message: 'صفحه مورد نظر پیدا نشد.' });
  next();
});

const defaults = { dbHost: 'localhost', dbPort: '3306', siteName: 'پلتفرم آزمون‌های روان‌شناسی', timezone: 'Asia/Tehran', baseUrl: '', adminName: '', adminEmail: '', dbName: '', dbUser: '' };

router.get('/', (req, res) => {
  res.render('install', { title: 'نصب پلتفرم', error: null, checks: envChecks(), values: defaults, ok: null });
});

// تست اتصال زنده بدون ذخیره تنظیمات
router.post('/test', checkCsrf, async (req, res) => {
  try {
    const info = await db.testConnection(dbFromBody(req.body));
    res.json({ ok: true, version: info.version });
  } catch (e) {
    res.json({ ok: false, message: `اتصال برقرار نشد (${e.code || 'خطا'}). نام کاربری، رمز، نام دیتابیس و host را بررسی کنید.` });
  }
});

router.post('/', checkCsrf, async (req, res) => {
  const b = req.body;
  const values = { ...defaults, ...b };
  const fail = (msg) => res.status(400).render('install', { title: 'نصب پلتفرم', error: msg, checks: envChecks(), values, ok: null });

  if (!String(b.dbName || '').trim() || !String(b.dbUser || '').trim()) return fail('نام دیتابیس و نام کاربری MySQL الزامی است.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(b.adminEmail || ''))) return fail('ایمیل مدیر معتبر نیست.');
  if (!String(b.adminName || '').trim()) return fail('نام مدیر کل را وارد کنید.');
  const pwErr = passwordError(b.adminPass);
  if (pwErr) return fail(pwErr);
  if (b.baseUrl && !/^https?:\/\/[^\s]+$/.test(b.baseUrl)) return fail('آدرس عمومی سایت باید با http:// یا https:// شروع شود.');
  const tz = String(b.timezone || 'Asia/Tehran').trim();
  if (!validTz(tz)) return fail('منطقه زمانی معتبر نیست (مثال: Asia/Tehran).');

  const dbCfg = dbFromBody(b);
  let pool = null;
  try {
    await db.testConnection(dbCfg);
    pool = db.createPool(dbCfg);
    await db.applySchema(pool);
    db.setPool(pool);
    const existing = await db.one("SELECT id FROM users WHERE role = 'superadmin' LIMIT 1");
    if (!existing) {
      await db.query("INSERT INTO users (center_id, role, name, email, password_hash) VALUES (NULL, 'superadmin', ?, ?, ?)",
        [String(b.adminName).trim(), String(b.adminEmail).trim().toLowerCase(), hashPassword(b.adminPass)]);
    }
    config.saveConfig({
      siteName: String(b.siteName || '').trim() || defaults.siteName,
      baseUrl: String(b.baseUrl || '').trim().replace(/\/$/, ''),
      timezone: tz,
      sessionSecret: crypto.randomBytes(32).toString('hex'),
      tokenTtlHours: 72,
      db: dbCfg,
    });
    config.markInstalled();
    res.redirect('/install/done');
  } catch (e) {
    if (pool) pool.end().catch(() => {});
    db.setPool(null);
    const msg = e.code && e.sqlMessage ? `خطای MySQL (${e.code}): ${e.sqlMessage}` : `خطا در نصب: ${e.message}`;
    fail(msg);
  }
});

router.get('/done', (req, res) => {
  if (!config.isInstalled()) return res.redirect('/install');
  res.render('install-done', { title: 'نصب انجام شد', ok: true });
});

module.exports = router;
