'use strict';
const mysql = require('mysql2/promise');

let pool = null;

/**
 * ساخت استخر اتصال MySQL. زمان‌ها با UTC ذخیره و خوانده می‌شوند
 * (کد همیشه زمان JS را می‌فرستد و از NOW() استفاده نمی‌کند).
 */
function createPool(cfg, { connectionLimit = 10 } = {}) {
  return mysql.createPool({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    waitForConnections: true,
    connectionLimit,
    charset: 'utf8mb4',
    timezone: 'Z',
    namedPlaceholders: false,
  });
}

function setPool(p) {
  pool = p;
}

function getPool() {
  if (!pool) throw new Error('پایگاه‌داده هنوز متصل نشده است');
  return pool;
}

function hasPool() {
  return pool !== null;
}

async function query(sql, params = []) {
  const [rows] = await getPool().query(sql, params);
  return rows;
}

async function one(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

/**
 * اجرای چند عملیات در یک تراکنش. اگر fn خطا بدهد، همه برگشت داده می‌شوند.
 * fn یک «اتصال» دریافت می‌کند با متدهای query/one.
 */
async function withTransaction(fn) {
  const conn = await getPool().getConnection();
  const tx = {
    async query(sql, params = []) {
      const [rows] = await conn.query(sql, params);
      return rows;
    },
    async one(sql, params = []) {
      const rows = await tx.query(sql, params);
      return rows[0] || null;
    },
  };
  try {
    await conn.beginTransaction();
    const result = await fn(tx);
    await conn.commit();
    return result;
  } catch (err) {
    try { await conn.rollback(); } catch (_) { /* ignore */ }
    throw err;
  } finally {
    conn.release();
  }
}

async function closePool() {
  if (pool) {
    const p = pool;
    pool = null;
    await p.end();
  }
}

/** پیام فارسی و قابل فهم برای خطاهای رایج اتصال MySQL */
function describeDbError(err) {
  const code = err && err.code;
  const map = {
    ER_ACCESS_DENIED_ERROR: 'نام کاربری یا رمز پایگاه‌داده درست نیست.',
    ER_BAD_DB_ERROR: 'پایگاه‌داده‌ای با این نام وجود ندارد. ابتدا آن را در بخش MySQL Databases بسازید.',
    ECONNREFUSED: 'اتصال به سرور MySQL برقرار نشد. میزبان (معمولاً localhost) را بررسی کنید.',
    ENOTFOUND: 'نشانی میزبان پایگاه‌داده پیدا نشد.',
    ETIMEDOUT: 'اتصال به پایگاه‌داده زمان‌بر شد.',
    ER_NO_SUCH_TABLE: 'جدول مورد نیاز وجود ندارد؛ نصب را دوباره اجرا کنید.',
    ER_DBACCESS_DENIED_ERROR: 'کاربر پایگاه‌داده اجازه‌ی این عملیات را ندارد.',
    ER_TABLE_EXISTS_ERROR: 'جدول از قبل وجود دارد.',
  };
  return map[code] || 'خطای پایگاه‌داده رخ داد. جزئیات فنی در گزارش سرور ثبت شد.';
}

module.exports = {
  createPool,
  setPool,
  getPool,
  hasPool,
  query,
  one,
  withTransaction,
  closePool,
  describeDbError,
};
