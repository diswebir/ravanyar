/**
 * install.js — جادوگر نصب (بدون SSH)
 *  ۱) فرم اتصال MySQL و مشخصات مدیر
 *  ۲) تست اتصال (ساخت دیتابیس در صورت نبودن)
 *  ۳) اجرای schema + بذر: مدیر، تنظیمات، آزمون NEO-FFI (۲۵۰ سوال + ۵ اعتبارسنجی)، بسته‌ها
 *  ۴) نوشتن .env امن و قفل نصب
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

const config = require('../config');
const { isInstalled, markInstalled, writeEnv } = require('../config');
const neoFFI = require('../services/neoFFI');

const router = express.Router();
const SCHEMA_PATH = path.join(__dirname, '..', 'db', 'schema.sql');
const MIN_ADMIN_PASSWORD = 8;

function cleanDbName(v) {
  return String(v || 'neosaas').replace(/[^A-Za-z0-9_]/g, '').slice(0, 60) || 'neosaas';
}

function parseDb(body) {
  return {
    host: String(body.DB_HOST || 'localhost').trim() || 'localhost',
    port: Number(body.DB_PORT) || 3306,
    user: String(body.DB_USER || '').trim(),
    password: String(body.DB_PASS || ''),
    name: cleanDbName(body.DB_NAME),
  };
}

function renderStep(res, status, data) {
  res.status(status).render('install/step1', Object.assign({
    title: 'نصب سامانه', error: null, notice: null, values: {}, installed: isInstalled(),
  }, data));
}

function guardNotInstalled(req, res, next) {
  if (isInstalled()) return res.redirect('/');
  return next();
}

router.get('/', guardNotInstalled, (req, res) => renderStep(res, 200, {}));

/** تست اتصال (و ساخت دیتابیس در صورت امکان) */
router.post('/test', guardNotInstalled, async (req, res) => {
  const db = parseDb(req.body);
  let conn;
  try {
    conn = await mysql.createConnection({
      host: db.host, port: db.port, user: db.user, password: db.password, connectTimeout: 8000,
    });
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${db.name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    const [ver] = await conn.query('SELECT VERSION() AS v');
    res.json({ ok: true, message: `اتصال برقرار شد (${ver[0].v}). دیتابیس «${db.name}» آماده است.` });
  } catch (e) {
    res.status(400).json({ ok: false, message: 'اتصال ناموفق: ' + humanDbError(e) });
  } finally {
    if (conn) await conn.end().catch(() => {});
  }
});

/** نصب کامل */
router.post('/run', guardNotInstalled, async (req, res) => {
  const body = req.body || {};
  const db = parseDb(body);
  const admin = {
    name: String(body.ADMIN_NAME || 'مدیر سیستم').trim().slice(0, 100) || 'مدیر سیستم',
    email: String(body.ADMIN_EMAIL || '').trim().toLowerCase(),
    password: String(body.ADMIN_PASSWORD || ''),
  };
  const siteName = (String(body.SITE_NAME || '').trim() || 'سامانه روان‌سنجی NEOSAAS').slice(0, 120);
  const values = Object.assign({}, body, { DB_NAME: db.name });

  if (!db.user) return renderStep(res, 400, { error: 'نام کاربر دیتابیس را وارد کنید.', values });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(admin.email)) return renderStep(res, 400, { error: 'ایمیل مدیر معتبر نیست.', values });
  if (admin.password.length < MIN_ADMIN_PASSWORD) {
    return renderStep(res, 400, { error: `رمز عبور مدیر حداقل ${MIN_ADMIN_PASSWORD} کاراکتر باشد.`, values });
  }

  let conn;
  try {
    conn = await mysql.createConnection({
      host: db.host, port: db.port, user: db.user, password: db.password,
      multipleStatements: true, connectTimeout: 8000,
    });
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${db.name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await conn.query(`USE \`${db.name}\``);

    // جلوگیری از بازنویسی مدیر موجود (اگر نصب قبلی ناتمام مانده باشد، مدیر قبلی دست‌نخورده می‌ماند)
    const [existingAdmins] = await conn.query(`SELECT COUNT(*) AS c FROM users WHERE role = 'super_admin'`).catch(() => [[{ c: 0 }]]);
    if (Number(existingAdmins[0].c) > 0) {
      await conn.end();
      return renderStep(res, 409, {
        error: 'این دیتابیس قبلاً دارای مدیر سیستم است. از دیتابیس خالی استفاده کنید یا با پشتیبانی تماس بگیرید.',
        values,
      });
    }

    await conn.query(fs.readFileSync(SCHEMA_PATH, 'utf8'));

    const hash = await bcrypt.hash(admin.password, 10);
    await conn.query(
      `INSERT INTO users (name, email, password_hash, role, center_id, is_active, created_at)
       VALUES (?, ?, ?, 'super_admin', NULL, 1, NOW())`,
      [admin.name, admin.email, hash]
    );
    await conn.query(
      `INSERT INTO settings (skey, svalue) VALUES ('site_name', ?), ('site_lang', 'fa'), ('installed_at', NOW())
       ON DUPLICATE KEY UPDATE svalue = VALUES(svalue)`,
      [siteName]
    );
    await seedNeoFFI(conn);
    await seedPackages(conn);
    await conn.end();
    conn = null;

    const appSecret = crypto.randomBytes(32).toString('hex');
    writeEnv({
      NODE_ENV: 'production',
      APP_SECRET: appSecret,
      DB_HOST: db.host,
      DB_PORT: db.port,
      DB_USER: db.user,
      DB_PASS: db.password,
      DB_NAME: db.name,
      SITE_NAME: siteName,
      SESSION_TTL: 12 * 3600 * 1000,
    });
    markInstalled();

    // اعمال روی همین پروسه بدون نیاز به ری‌استارت
    config.db.host = db.host;
    config.db.port = db.port;
    config.db.user = db.user;
    config.db.password = db.password;
    config.db.database = db.name;
    config.siteName = siteName;
    config.appSecret = appSecret;
    const { closePool } = require('../db/pool');
    await closePool();

    return res.redirect('/auth/login?installed=1');
  } catch (e) {
    console.error('install error:', e);
    if (conn) await conn.end().catch(() => {});
    return renderStep(res, 500, { error: 'خطا در نصب: ' + humanDbError(e), values });
  }
});

/** پیام خطای دیتابیس به زبان قابل‌فهم */
function humanDbError(e) {
  const code = e && e.code;
  if (code === 'ER_ACCESS_DENIED_ERROR') return 'نام کاربر یا رمز دیتابیس اشتباه است.';
  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'ETIMEDOUT') return 'سرور دیتابیس در دسترس نیست. هاست را بررسی کنید (معمولاً localhost).';
  if (code === 'ER_DBACCESS_DENIED_ERROR') return 'کاربر دیتابیس دسترسی لازم را ندارد (ALL PRIVILEGES را بدهید).';
  return e && e.message ? e.message : 'خطای نامشخص';
}

/** بذر یکجای آزمون NEO-FFI با درج دسته‌ای */
async function seedNeoFFI(conn) {
  // حد سقف: بانک کامل ۵۰ سوال هر عامل؛ حداقل ۲۰ برای پایه؛ آستانه دقت ۰٫۸۰
  await conn.query(
    `INSERT INTO tests (code, title, description, language, min_per_factor, max_per_factor, reserve_additional, total_max, confidence_threshold, is_active, created_at)
     VALUES ('NEO_FFI', ?, ?, 'fa', 20, 50, 30, 260, 0.80, 1, NOW())
     ON DUPLICATE KEY UPDATE title = VALUES(title), description = VALUES(description)`,
    [
      'آزمون شخصیت پنج عامل بزرگ (NEO فرم بلند)',
      'آزمون ۵ عامل شخصیت با موتور انطباق‌پذیر، سوالات اعتبارسنجی و گزارش تفصیلی.',
    ]
  );
  const [[test]] = await conn.query(`SELECT id FROM tests WHERE code = 'NEO_FFI'`);
  const testId = test.id;

  // عوامل (درج دسته‌ای)
  await conn.query(
    `INSERT INTO factors (test_id, code, name, description, position, created_at) VALUES ?
     ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description), position = VALUES(position)`,
    [neoFFI.FACTORS.map((f, i) => [testId, f.slug, f.name, f.description, i, new Date()])]
  );
  const [factorRows] = await conn.query(`SELECT id, code FROM factors WHERE test_id = ?`, [testId]);
  const factorId = new Map(factorRows.map((r) => [r.code, r.id]));

  // سوالات استاندارد (۲۵۰ ردیف، یک INSERT)
  const now = new Date();
  const rows = [];
  for (const f of neoFFI.FACTORS) {
    const reverse = new Set(neoFFI.REVERSE_INDICES[f.slug]);
    neoFFI.ITEMS[f.slug].forEach((text, i) => {
      rows.push([testId, factorId.get(f.slug), 'standard', text, i, reverse.has(i) ? 'reverse' : 'normal', 0, null, null, null, 1, now]);
    });
  }
  await conn.query(
    `INSERT INTO items (test_id, factor_id, kind, text, position, keying, check_flag, check_type, expected_value, related_factor, is_active, created_at) VALUES ?
     ON DUPLICATE KEY UPDATE text = VALUES(text), keying = VALUES(keying)`,
    [rows]
  );

  // سوالات اعتبارسنجی (factor_id = NULL)
  await conn.query(`DELETE FROM items WHERE test_id = ? AND kind = 'validation'`, [testId]);
  const vrows = neoFFI.VALIDATION_ITEMS.map((v, i) => [
    testId, null, 'validation', v.text, 1000 + i, 'normal', 1, v.check, v.expected, v.relatedFactor, 1, now,
  ]);
  await conn.query(
    `INSERT INTO items (test_id, factor_id, kind, text, position, keying, check_flag, check_type, expected_value, related_factor, is_active, created_at) VALUES ?`,
    [vrows]
  );
}

/** بسته‌های نمونه (قیمت صفر: مدیریت دستی توسط ابرمدیر) */
async function seedPackages(conn) {
  const [[test]] = await conn.query(`SELECT id FROM tests WHERE code = 'NEO_FFI'`);
  const testIds = JSON.stringify([test.id]);
  const packages = [
    ['بسته پایه', 'دسترسی به آزمون NEO-FFI — سقف ۳۰ بیمار', 30],
    ['بسته حرفه‌ای', 'دسترسی به آزمون NEO-FFI — سقف ۱۰۰ بیمار', 100],
    ['بسته سازمانی', 'دسترسی به آزمون NEO-FFI — سقف ۵۰۰ بیمار', 500],
  ];
  for (const [name, desc, quota] of packages) {
    await conn.query(
      `INSERT INTO packages (name, description, test_ids, max_patients, duration_days, price, is_active, created_at)
       VALUES (?, ?, ?, ?, 365, 0, 1, NOW())
       ON DUPLICATE KEY UPDATE description = VALUES(description), test_ids = VALUES(test_ids)`,
      [name, desc, testIds, quota]
    );
  }
}

module.exports = router;
