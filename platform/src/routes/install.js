/**
 * install.js — جادوگر نصب (Install Wizard)
 *
 * ۱) فرم اتصال MySQL → تست اتصال
 * 2) اجرای schema.sql + بذر داده (ابرمدیر، بسته‌ها، آزمون NEO-FFI با ۲۵۰ سوال)
 * 3) نوشتن فلگ نصب و غیرفعال‌سازی /install
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const mysql = require('mysql2/promise');

const config = require('../config');
const { isInstalled, markInstalled } = require('../config');
const neoFFI = require('../services/neoFFI');

const router = express.Router();
const SCHEMA_PATH = path.join(__dirname, '..', 'db', 'schema.sql');

function render(res, view, data) {
  res.render(view, Object.assign({ layout: false, installed: isInstalled() }, data));
}

/** اگر قبلاً نصب شده، ریدایرکت به خانه */
function guardNotInstalled(req, res, next) {
  if (isInstalled()) return res.redirect('/');
  next();
}

router.get('/', guardNotInstalled, (req, res) => {
  render(res, 'install/step1', { error: null, values: {} });
});

/** تست اتصال دیتابیس (بدون ذخیره) */
router.post('/test', guardNotInstalled, async (req, res) => {
  const { DB_HOST, DB_PORT, DB_USER, DB_PASS, DB_NAME } = req.body;
  try {
    const conn = await mysql.createConnection({
      host: DB_HOST || 'localhost',
      port: Number(DB_PORT) || 3306,
      user: DB_USER || 'root',
      password: DB_PASS || '',
      connectTimeout: 8000,
    });
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${(DB_NAME || 'neosaas').replace(/[^\w]/g, '')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await conn.end();
    res.json({ ok: true, message: 'اتصال برقرار شد و دیتابیس آماده است.' });
  } catch (e) {
    res.status(400).json({ ok: false, message: 'اتصال ناموفق: ' + e.message });
  }
});

/** اجرای نصب کامل */
router.post('/run', guardNotInstalled, async (req, res) => {
  const body = req.body || {};
  const db = {
    host: (body.DB_HOST || 'localhost').trim(),
    port: Number(body.DB_PORT) || 3306,
    user: (body.DB_USER || '').trim(),
    password: body.DB_PASS || '',
    name: (body.DB_NAME || 'neosaas').replace(/[^\w]/g, '') || 'neosaas',
  };
  const admin = {
    email: (body.ADMIN_EMAIL || '').trim().toLowerCase(),
    password: body.ADMIN_PASSWORD || '',
    name: (body.ADMIN_NAME || 'مدیر سیستم').trim(),
  };
  const siteName = (body.SITE_NAME || 'سامانه روان‌سنجی NEOSAAS').trim();

  if (!db.user || !admin.email || admin.password.length < 6) {
    return render(res, 'install/step1', {
      error: 'کاربر دیتابیس و ایمیل/رمز عبور مدیر (حداقل ۶ کاراکتر) الزامی است.',
      values: body,
    });
  }

  let conn;
  try {
    // ۱) اتصال و ساخت دیتابیس
    conn = await mysql.createConnection({
      host: db.host, port: db.port, user: db.user, password: db.password,
      multipleStatements: true, connectTimeout: 8000,
    });
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${db.name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await conn.query(`USE \`${db.name}\``);

    // ۲) اجرای اسکیما
    const schema = fs.readFileSync(SCHEMA_PATH, 'utf8');
    await conn.query(schema);

    // ۳) بذر: ابرمدیر
    const bcrypt = require('bcryptjs');
    const hash = await bcrypt.hash(admin.password, 10);
    await conn.query(
      `INSERT INTO users (name, email, password_hash, role, center_id, is_active, created_at)
       VALUES (?, ?, ?, 'super_admin', NULL, 1, NOW())
       ON DUPLICATE KEY UPDATE name = VALUES(name), password_hash = VALUES(password_hash)`,
      [admin.name, admin.email, hash]
    );

    // ۴) بذر: تنظیمات سایت
    await conn.query(
      `INSERT INTO settings (skey, svalue) VALUES ('site_name', ?), ('site_lang', 'fa'), ('installed_at', NOW())
       ON DUPLICATE KEY UPDATE svalue = VALUES(svalue)`,
      [siteName]
    );

    // ۵) بذر: آزمون NEO-FFI + عوامل + سوالات
    await seedNeoFFI(conn);

    // ۶) بذر: بسته‌های نمونه
    await seedPackages(conn);

    await conn.end();
    conn = null;

    // ۷) نوشتن .env و فلگ نصب
    writeEnvFile(db, siteName);
    markInstalled();

    // ۸) اعمال تنظیمات روی همین پروسه (بدون نیاز به ری‌استارت فوری)
    const config = require('../config');
    config.db.host = db.host;
    config.db.port = db.port;
    config.db.user = db.user;
    config.db.password = db.password;
    config.db.database = db.name;
    config.siteName = siteName;
    if (!config.appSecret) {
      config.appSecret = require('crypto').randomBytes(32).toString('hex');
    }
    // ریست pool تا با اطلاعات جدید ساخته شود
    const { closePool } = require('../db/pool');
    await closePool();

    // لاگین خودکار ابرمدیر نیست — کاربر به صفحه ورود هدایت می‌شود
    return res.redirect('/auth/login?installed=1');
  } catch (e) {
    console.error('install error:', e);
    if (conn) { try { await conn.end(); } catch (_) {} }
    return render(res, 'install/step1', {
      error: 'خطا در نصب: ' + e.message,
      values: body,
    });
  }
});

/** بذر آزمون NEO-FFI با عوامل و سوالات */
async function seedNeoFFI(conn) {
  // آزمون
  const [testRes] = await conn.query(
    `INSERT INTO tests (code, title, description, language, min_per_factor, max_per_factor, reserve_additional, total_max, confidence_threshold, is_active, created_at)
     VALUES ('NEO_FFI', ?, ?, 'fa', 20, 50, 10, 150, 0.75, 1, NOW())
     ON DUPLICATE KEY UPDATE title = VALUES(title)`,
    ['NEO فرم بلند (NEO-FFI) — پنج عامل بزرگ شخصیت',
      'آزمون استاندارد پنج عامل بزرگ شخصیت با موتور انطباق‌پذیر، سوالات اعتبارسنجی و گزارش حرفه‌ای.']
  );
  let testId;
  if (testRes.insertId) {
    testId = testRes.insertId;
  } else {
    const [rows] = await conn.query(`SELECT id FROM tests WHERE code = 'NEO_FFI'`);
    testId = rows[0].id;
  }

  // عوامل
  for (const f of neoFFI.FACTORS) {
    const [r] = await conn.query(
      `INSERT INTO factors (test_id, code, name, description, position, created_at)
       VALUES (?, ?, ?, ?, ?, NOW())
       ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description)`,
      [testId, f.slug, f.name, f.description, neoFFI.FACTORS.indexOf(f)]
    );
    let factorId;
    if (r.insertId) factorId = r.insertId;
    else {
      const [rows] = await conn.query(`SELECT id FROM factors WHERE test_id = ? AND code = ?`, [testId, f.slug]);
      factorId = rows[0].id;
    }

    // سوالات استاندارد
    const reverseSet = new Set(neoFFI.REVERSE_INDICES[f.slug] || []);
    const items = neoFFI.ITEMS[f.slug] || [];
    for (let i = 0; i < items.length; i++) {
      await conn.query(
        `INSERT INTO items (test_id, factor_id, kind, text, position, keying, check_flag, is_active, created_at)
         VALUES (?, ?, 'standard', ?, ?, ?, 0, 1, NOW())
         ON DUPLICATE KEY UPDATE text = VALUES(text)`,
        [testId, factorId, items[i], i, reverseSet.has(i) ? 'reverse' : 'normal']
      );
    }
  }

  // سوالات اعتبارسنجی
  for (let i = 0; i < neoFFI.VALIDATION_ITEMS.length; i++) {
    const v = neoFFI.VALIDATION_ITEMS[i];
    await conn.query(
      `INSERT INTO items (test_id, factor_id, kind, text, position, keying, check_flag, check_type, expected_value, related_factor, is_active, created_at)
       VALUES (?, NULL, 'validation', ?, ?, 'normal', 1, ?, ?, ?, 1, NOW())
       ON DUPLICATE KEY UPDATE text = VALUES(text)`,
      [testId, v.text, 1000 + i, v.check, v.expected, v.relatedFactor || null]
    );
  }
}

/** بذر بسته‌های نمونه */
async function seedPackages(conn) {
  const [tests] = await conn.query(`SELECT id FROM tests WHERE code = 'NEO_FFI'`);
  const testIds = JSON.stringify(tests.map((t) => t.id));
  const packages = [
    ['پایه', 'دسترسی به آزمون NEO-FFI برای ۳۰ بیمار در ماه', 30],
    ['حرفه‌ای', 'دسترسی کامل با سقف ۱۰۰ بیمار در ماه', 100],
    ['نامحدود', 'سقف ۵۰۰ بیمار در ماه برای مراکز بزرگ', 500],
  ];
  for (const [name, desc, quota] of packages) {
    await conn.query(
      `INSERT INTO packages (name, description, test_ids, max_patients, duration_days, price, is_active, created_at)
       VALUES (?, ?, ?, ?, 365, 0, 1, NOW())
       ON DUPLICATE KEY UPDATE description = VALUES(description)`,
      [name, desc, testIds, quota]
    );
  }
}

/** نوشتن فایل .env با اطلاعات دیتابیس */
function writeEnvFile(db, siteName) {
  const envPath = path.join(__dirname, '..', '..', '.env');
  const secret = crypto.randomBytes(32).toString('hex');
  const content = [
    `PORT=7000`,
    `NODE_ENV=production`,
    `APP_SECRET=${secret}`,
    `DB_HOST=${db.host}`,
    `DB_PORT=${db.port}`,
    `DB_USER=${db.user}`,
    `DB_PASS=${db.password}`,
    `DB_NAME=${db.name}`,
    `SITE_NAME=${siteName}`,
    `SITE_LANG=fa`,
    `SESSION_TTL=86400000`,
    ``,
  ].join('\n');
  fs.writeFileSync(envPath, content, { mode: 0o600 });
}

module.exports = router;
