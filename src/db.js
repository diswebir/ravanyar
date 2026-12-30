'use strict';
const mysql = require('mysql2/promise');
const { config } = require('./config');

let pool = null;

/**
 * استخر اتصال. زمان سشن روی UTC تنظیم می‌شود تا DEFAULT CURRENT_TIMESTAMP و UTC_TIMESTAMP()
 * همیشه با هم سازگار باشند (هاست‌های cPanel معمولاً منطقه‌ی زمانی متفاوتی دارند).
 */
function getPool() {
  if (!pool) {
    const c = config().db;
    pool = mysql.createPool({
      host: c.host,
      port: c.port,
      user: c.user,
      password: c.password,
      database: c.database,
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      charset: 'utf8mb4',
      timezone: 'Z',
      dateStrings: ['DATE'],
      enableKeepAlive: true,
    });
    pool.pool.on('connection', (conn) => {
      conn.query("SET time_zone = '+00:00'", (err) => {
        if (err) console.error('[db] SET time_zone failed:', err.message);
      });
    });
  }
  return pool;
}

async function query(sql, params = []) {
  const [rows] = await getPool().query(sql, params);
  return rows;
}

async function one(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

async function tx(fn) {
  const conn = await getPool().getConnection();
  try {
    await conn.query("SET time_zone = '+00:00'");
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try { await conn.rollback(); } catch (e) { /* ignore */ }
    throw err;
  } finally {
    conn.release();
  }
}

/** اجرای کوئری روی یک conn (برای تراکنش‌ها) که فقط ردیف‌ها را برمی‌گرداند. */
function rowsOf(conn) {
  return async (sql, params = []) => {
    const [rows] = await conn.query(sql, params);
    return rows;
  };
}

async function closePool() {
  if (pool) {
    const p = pool;
    pool = null;
    await p.end();
  }
}

/** تست اتصال برای ویزارد نصب (بدون pool). */
async function testConnection(opts) {
  const conn = await mysql.createConnection({
    host: opts.host,
    port: Number(opts.port),
    user: opts.user,
    password: opts.password,
    database: opts.database,
    connectTimeout: 8000,
    charset: 'utf8mb4',
    timezone: 'Z',
  });
  try {
    await conn.query("SET time_zone = '+00:00'");
    const [[row]] = await conn.query('SELECT VERSION() AS v');
    const version = String(row.v);
    return { version, isMariaDB: /mariadb/i.test(version) };
  } finally {
    await conn.end();
  }
}

module.exports = { getPool, query, one, tx, rowsOf, closePool, testConnection };
