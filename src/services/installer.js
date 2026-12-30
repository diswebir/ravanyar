'use strict';
/**
 * نصب خودکار: اتصال به MySQL، ساخت جدول‌ها، بسته‌های پیش‌فرض و مدیر اصلی.
 * فایل config.json فقط در پایان و به‌صورت اتمیک نوشته می‌شود؛ اگر وسط کار خطایی
 * رخ دهد، نصب ناقص «نصب‌شده» تلقی نمی‌شود و می‌توان دوباره تلاش کرد.
 */
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const db = require('../db');
const security = require('../security');
const { runMigrations } = require('../migrations');
const { writeDbConfig } = require('../config');
const { DomainError } = require('./accounts');

const DB_NAME_RE = /^[A-Za-z0-9_]{1,64}$/;

const DEFAULT_PACKAGES = [
  { name: 'بسته‌ی پایه', max: 60, assessments: 'neo-long' },
  { name: 'بسته‌ی حرفه‌ای', max: 300, assessments: 'neo-long' },
  { name: 'بسته‌ی سازمانی', max: 1000, assessments: 'neo-long' },
];

function validateInput(input) {
  const cfg = {
    host: security.clean(input.host, 190) || 'localhost',
    port: Number(security.normalizeDigits(input.port || '3306')) || 3306,
    user: security.clean(input.user, 120),
    password: String(input.password || ''),
    database: security.clean(input.database, 200),
  };
  const adminEmail = security.clean(input.adminEmail, 190).toLowerCase();
  const adminName = security.clean(input.adminName, 160);
  const adminPassword = String(input.adminPassword || '');
  const publicUrl = security.clean(input.publicUrl, 300).replace(/\/+$/, '');
  if (!cfg.user) throw new DomainError('نام کاربر پایگاه‌داده را وارد کنید.');
  if (!cfg.database) throw new DomainError('نام پایگاه‌داده را وارد کنید.');
  if (!DB_NAME_RE.test(cfg.database)) throw new DomainError('نام پایگاه‌داده فقط می‌تواند شامل حروف لاتین، عدد و _ (حداکثر ۶۴ نویسه) باشد.');
  if (!adminName) throw new DomainError('نام مدیر سامانه را وارد کنید.');
  if (!security.isEmail(adminEmail)) throw new DomainError('ایمیل مدیر معتبر نیست.');
  const pwProblem = security.passwordProblem(adminPassword, adminEmail);
  if (pwProblem) throw new DomainError(pwProblem);
  if (publicUrl && !/^https?:\/\/[^\s/]+/.test(publicUrl)) throw new DomainError('آدرس عمومی سایت باید با http:// یا https:// شروع شود.');
  return { cfg, adminEmail, adminName, adminPassword, publicUrl };
}

/** اتصال اولیه؛ اگر پایگاه‌داده وجود نداشته باشد، تلاش می‌کند آن را بسازد (در cPanel معمولاً دسترسی لازم نیست) */
async function connectAndPrepare(cfg) {
  const base = { host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, connectTimeout: 8000 };
  try {
    const conn = await mysql.createConnection({ ...base, database: cfg.database });
    await conn.query('SELECT 1');
    await conn.end();
    return;
  } catch (err) {
    if (err.code !== 'ER_BAD_DB_ERROR') throw err;
  }
  const conn = await mysql.createConnection(base);
  try {
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${cfg.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  } finally {
    await conn.end();
  }
}

async function seedPackages() {
  const row = await db.one('SELECT COUNT(*) AS n FROM packages');
  if (Number(row.n) > 0) return;
  const now = new Date();
  for (const p of DEFAULT_PACKAGES) {
    await db.query(
      'INSERT INTO packages (name, max_participants, assessments, is_active, created_at) VALUES (?, ?, ?, 1, ?)',
      [p.name, p.max, p.assessments, now],
    );
  }
}

/** مدیر اصلی: اگر ایمیل وجود داشته و مدیر سامانه باشد، رمز به‌روز می‌شود (بازیابی با دسترسی File Manager) */
async function upsertAdmin({ email, name, password }) {
  const hash = await bcrypt.hash(password, 12);
  const existing = await db.one('SELECT id, role FROM users WHERE email = ?', [email]);
  if (existing && existing.role !== 'admin') {
    throw new DomainError('این ایمیل برای یک کاربر مرکز ثبت شده است. ایمیل دیگری وارد کنید.');
  }
  if (existing) {
    await db.query('UPDATE users SET password_hash = ?, full_name = ?, is_active = 1 WHERE id = ?', [hash, name, existing.id]);
  } else {
    await db.query(
      "INSERT INTO users (center_id, email, full_name, password_hash, role, is_active, created_at) VALUES (NULL, ?, ?, ?, 'admin', 1, ?)",
      [email, name, hash, new Date()],
    );
  }
}

/**
 * اجرای کامل نصب. خروجی: استخر اتصال آماده برای استفاده‌ی برنامه.
 */
async function install(rawInput, { configFile }) {
  const input = validateInput(rawInput);
  await connectAndPrepare(input.cfg);
  const pool = db.createPool(input.cfg, { connectionLimit: 5 });
  db.setPool(pool);
  try {
    await runMigrations(pool);
    await seedPackages();
    await upsertAdmin({ email: input.adminEmail, name: input.adminName, password: input.adminPassword });
    writeDbConfig(configFile, { ...input.cfg, publicUrl: input.publicUrl });
  } catch (err) {
    await db.closePool();
    throw err;
  }
  return { pool, publicUrl: input.publicUrl };
}

module.exports = { install, validateInput, DEFAULT_PACKAGES };
