'use strict';
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

let activeDriver = null; // 'mysql' | 'sqlite'
let mysqlPool = null;
let sqliteState = null; // { db, filePath, inTx, dirty, queue }
let initSqlJsPromise = null;

function getSqlJs() {
  if (!initSqlJsPromise) {
    const initSqlJs = require('sql.js');
    const wasmDir = path.join(path.dirname(require.resolve('sql.js')), '');
    initSqlJsPromise = initSqlJs({
      locateFile: (file) => path.join(wasmDir, file),
    });
  }
  return initSqlJsPromise;
}

function nowIso(withMs = false) {
  const s = new Date().toISOString();
  return withMs ? s : s.slice(0, 19) + 'Z';
}

function hoursFromNowIso(hours) {
  const ms = Math.max(1, Number(hours) || 72) * 3600 * 1000;
  return new Date(Date.now() + ms).toISOString().slice(0, 19) + 'Z';
}

function normalizeParam(v) {
  if (v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

// تبدیل کوئری‌های مشترک MySQL به SQLite در یک نقطه مرکزی
function toSqliteSql(sql) {
  let out = String(sql);
  // حذف FOR UPDATE (SQLite تک‌ریسمانی درون‌پروسه است)
  out = out.replace(/\s+FOR\s+UPDATE\b/gi, '');
  // تبدیل NOW(3) و NOW()
  out = out.replace(/\bNOW\(3\)/gi, "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')");
  out = out.replace(/\bNOW\(\)/gi, "strftime('%Y-%m-%dT%H:%M:%SZ', 'now')");
  // تبدیل UTC_TIMESTAMP()
  out = out.replace(/\bUTC_TIMESTAMP\(\)/gi, "strftime('%Y-%m-%dT%H:%M:%SZ', 'now')");
  // تبدیل DATE_ADD(NOW(), INTERVAL ? HOUR)
  out = out.replace(
    /DATE_ADD\(\s*(?:strftime\([^)]+\)|NOW\(\))\s*,\s*INTERVAL\s+\?\s+HOUR\s*\)/gi,
    "strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '+' || CAST(? AS INTEGER) || ' hours')"
  );
  // تبدیل IF(cond, a, b) به IIF(cond, a, b)
  out = out.replace(/\bIF\s*\(/gi, 'IIF(');
  // تبدیل SELECT VERSION() AS v
  out = out.replace(/SELECT\s+VERSION\(\)\s+AS\s+(\w+)/gi, "SELECT ('SQLite ' || sqlite_version()) AS $1");
  return out;
}

function isWriteSql(sql) {
  return /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER|PRAGMA\s+\w+\s*=)/i.test(sql);
}

function persistSqlite(state) {
  if (!state || !state.filePath) return;
  fs.mkdirSync(path.dirname(state.filePath), { recursive: true });
  const data = state.db.export();
  const buf = Buffer.from(data);
  const tmp = `${state.filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, buf, { mode: 0o600 });
  fs.renameSync(tmp, state.filePath);
  state.dirty = false;
}

function sqliteExecQuery(state, rawSql, params = []) {
  const sql = toSqliteSql(rawSql);
  const normParams = (params || []).map(normalizeParam);
  const trimmed = sql.trim();

  if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(trimmed)) {
    const stmt = state.db.prepare(sql);
    try {
      stmt.bind(normParams);
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      return rows;
    } finally {
      stmt.free();
    }
  }

  state.db.run(sql, normParams);
  const modifiedRes = state.db.exec('SELECT changes() AS c, last_insert_rowid() AS id');
  const row = modifiedRes[0] && modifiedRes[0].values[0] ? modifiedRes[0].values[0] : [0, 0];
  const affectedRows = Number(row[0]) || 0;
  const insertId = Number(row[1]) || 0;
  if (isWriteSql(trimmed)) {
    state.dirty = true;
    if (!state.inTx) persistSqlite(state);
  }
  return { affectedRows, insertId, changedRows: affectedRows };
}

function makeSqliteConn(state) {
  return {
    async query(sql, params = []) {
      const res = sqliteExecQuery(state, sql, params);
      return [res];
    },
    async execute(sql, params = []) {
      const res = sqliteExecQuery(state, sql, params);
      return [res];
    },
  };
}

// ---------- MySQL Pool ----------
function createMysqlPool(dbCfg) {
  const p = mysql.createPool({
    host: dbCfg.host || '127.0.0.1',
    port: Number(dbCfg.port) || 3306,
    user: dbCfg.user,
    password: dbCfg.password,
    database: dbCfg.database,
    charset: 'utf8mb4',
    timezone: 'Z',
    waitForConnections: true,
    connectionLimit: Number(dbCfg.connectionLimit) || 8,
    dateStrings: false,
  });
  // mysql2/promise emits raw callback-style connection here — do NOT call .catch()!
  p.pool.on('connection', (conn) => {
    conn.query("SET time_zone = '+00:00'", () => {});
  });
  return p;
}

// ---------- SQLite Init ----------
async function openSqlite(filePath) {
  const SQL = await getSqlJs();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  let db;
  if (fs.existsSync(filePath)) {
    const buf = fs.readFileSync(filePath);
    db = new SQL.Database(buf);
  } else {
    db = new SQL.Database();
  }
  db.run('PRAGMA foreign_keys = ON;');
  db.run('PRAGMA journal_mode = OFF;');
  return {
    db,
    filePath,
    inTx: false,
    dirty: false,
    txQueue: Promise.resolve(),
  };
}

function setPool(p) {
  mysqlPool = p;
  activeDriver = p ? 'mysql' : null;
  if (p) sqliteState = null;
}

function setSqlite(state) {
  sqliteState = state;
  activeDriver = state ? 'sqlite' : null;
  if (state) mysqlPool = null;
}

function getDriver() { return activeDriver; }
function isSqlite() { return activeDriver === 'sqlite'; }
function hasPool() { return (activeDriver === 'mysql' && mysqlPool !== null) || (activeDriver === 'sqlite' && sqliteState !== null); }
function getPool() {
  if (activeDriver === 'mysql' && mysqlPool) return mysqlPool;
  throw new Error('MySQL pool is not initialized');
}

async function query(sql, params = []) {
  if (activeDriver === 'sqlite' && sqliteState) {
    return sqliteExecQuery(sqliteState, sql, params);
  }
  if (activeDriver === 'mysql' && mysqlPool) {
    const [rows] = await mysqlPool.query(sql, params);
    return rows;
  }
  throw new Error('Database is not initialized');
}

async function one(sql, params = []) {
  const rows = await query(sql, params);
  return Array.isArray(rows) ? (rows[0] || null) : null;
}

async function tx(fn) {
  if (activeDriver === 'sqlite' && sqliteState) {
    const state = sqliteState;
    let release;
    const prev = state.txQueue;
    state.txQueue = new Promise((r) => { release = r; });
    await prev;
    state.inTx = true;
    state.db.run('BEGIN TRANSACTION;');
    try {
      const res = await fn(makeSqliteConn(state));
      state.db.run('COMMIT;');
      state.inTx = false;
      if (state.dirty) persistSqlite(state);
      return res;
    } catch (err) {
      try { state.db.run('ROLLBACK;'); } catch (_) {}
      state.inTx = false;
      state.dirty = false;
      throw err;
    } finally {
      release();
    }
  }
  if (activeDriver === 'mysql' && mysqlPool) {
    const conn = await mysqlPool.getConnection();
    try {
      await conn.query("SET time_zone = '+00:00'");
      await conn.beginTransaction();
      const res = await fn(conn);
      await conn.commit();
      return res;
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }
  }
  throw new Error('Database is not initialized');
}

function splitSql(sqlText) {
  const clean = String(sqlText)
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  return clean
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

async function applySchema(target = null, driverOverride = null) {
  const drv = driverOverride || activeDriver || 'mysql';
  if (drv === 'sqlite') {
    const st = target || sqliteState;
    const sql = fs.readFileSync(path.join(__dirname, 'schema.sqlite.sql'), 'utf8');
    for (const stmt of splitSql(sql)) {
      st.db.run(stmt);
    }
    // مهاجرت بدون تخریب برای فایل‌های SQLite نسخه‌های قبلی
    try {
      const cols = sqliteExecQuery(st, 'PRAGMA table_info(assessments)');
      if (!cols.some((c) => c.name === 'revision_count')) {
        st.db.run('ALTER TABLE assessments ADD COLUMN revision_count INTEGER NOT NULL DEFAULT 0');
      }
    } catch (_) {}
    st.dirty = true;
    persistSqlite(st);
    return;
  }
  const pool = target || mysqlPool;
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  for (const stmt of splitSql(sql)) {
    await pool.query(stmt);
  }
  // مهاجرت بدون تخریب برای دیتابیس‌های MySQL نسخه‌های قبلی
  try {
    const [cols] = await pool.query(
      "SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'assessments' AND COLUMN_NAME = 'revision_count'"
    );
    if (!Number(cols[0].n)) {
      await pool.query('ALTER TABLE assessments ADD COLUMN revision_count INT NOT NULL DEFAULT 0 AFTER answered_count');
    }
  } catch (_) {}
}

async function upsertSetting(key, value) {
  const k = String(key).slice(0, 80);
  const v = value === null || value === undefined ? '' : String(value);
  if (isSqlite()) {
    await query(
      "INSERT INTO settings (skey, svalue, updated_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%SZ','now')) " +
      "ON CONFLICT(skey) DO UPDATE SET svalue = excluded.svalue, updated_at = excluded.updated_at",
      [k, v]
    );
    return;
  }
  await query(
    'INSERT INTO settings (skey, svalue) VALUES (?, ?) ON DUPLICATE KEY UPDATE svalue = VALUES(svalue)',
    [k, v]
  );
}

async function upsertSession(sid, data, expires) {
  if (isSqlite()) {
    await query(
      'INSERT INTO sessions (sid, data, expires) VALUES (?, ?, ?) ' +
      'ON CONFLICT(sid) DO UPDATE SET data = excluded.data, expires = excluded.expires',
      [sid, data, expires]
    );
    return;
  }
  await query(
    'INSERT INTO sessions (sid, data, expires) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data), expires = VALUES(expires)',
    [sid, data, expires]
  );
}

async function testConnection(dbCfg) {
  if (dbCfg && dbCfg.driver === 'sqlite') {
    const filePath = dbCfg.sqlitePath;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.accessSync(path.dirname(filePath), fs.constants.W_OK);
    const st = await openSqlite(filePath);
    try {
      const verRows = sqliteExecQuery(st, "SELECT 'SQLite ' || sqlite_version() AS v");
      const probe = `_rc_probe_${Date.now()}`;
      st.db.run(`CREATE TABLE "${probe}" (id INTEGER PRIMARY KEY, txt TEXT)`);
      st.db.run(`INSERT INTO "${probe}" VALUES (1, ?)`, ['سلام']);
      const check = sqliteExecQuery(st, `SELECT txt FROM "${probe}" WHERE id = 1`);
      st.db.run(`DROP TABLE "${probe}"`);
      return {
        ok: check[0] && check[0].txt === 'سلام',
        version: verRows[0] ? String(verRows[0].v) : 'SQLite',
        filePath,
      };
    } finally {
      st.db.close();
    }
  }

  const p = createMysqlPool({ ...dbCfg, connectionLimit: 1 });
  try {
    const [[ver]] = await p.query('SELECT VERSION() AS v');
    const [[ok]] = await p.query('SELECT 1 AS ok');
    const probe = `_rc_probe_${Date.now()}`;
    await p.query(`CREATE TABLE \`${probe}\` (id INT PRIMARY KEY, txt VARCHAR(40)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    await p.query(`INSERT INTO \`${probe}\` VALUES (1, 'سلام')`);
    const [[row]] = await p.query(`SELECT txt FROM \`${probe}\` WHERE id = 1`);
    await p.query(`DROP TABLE \`${probe}\``);
    return { ok: ok.ok === 1 && row.txt === 'سلام', version: String(ver.v) };
  } finally {
    await p.end().catch(() => {});
  }
}

async function closePool() {
  if (activeDriver === 'sqlite' && sqliteState) {
    try {
      if (sqliteState.dirty) persistSqlite(sqliteState);
      sqliteState.db.close();
    } catch (_) {}
    sqliteState = null;
    activeDriver = null;
    return;
  }
  if (mysqlPool) {
    const p = mysqlPool;
    mysqlPool = null;
    activeDriver = null;
    await p.end().catch(() => {});
  }
}

function describeDbError(err) {
  if (!err) return 'خطای نامشخص پایگاه‌داده.';
  switch (err.code) {
    case 'ER_ACCESS_DENIED_ERROR': return 'نام کاربری یا رمز عبور MySQL اشتباه است.';
    case 'ER_BAD_DB_ERROR': return 'دیتابیس واردشده وجود ندارد. ابتدا آن را در cPanel → MySQL Databases بسازید.';
    case 'ER_DBACCESS_DENIED_ERROR': return 'کاربر MySQL مجوز دسترسی به این دیتابیس را ندارد (ALL PRIVILEGES را بدهید).';
    case 'ECONNREFUSED': return 'اتصال به سرور MySQL برقرار نشد (ECONNREFUSED). هاست و پورت را بررسی کنید.';
    case 'ENOTFOUND': return 'آدرس هاست MySQL پیدا نشد (معمولاً localhost یا 127.0.0.1 است).';
    case 'ETIMEDOUT': return 'زمان اتصال به MySQL به پایان رسید.';
    case 'EACCES': return 'دسترسی نوشتن به مسیر فایل SQLite وجود ندارد. مجوز پوشه storage را بررسی کنید.';
    default: return `خطای پایگاه‌داده (${err.code || 'خطا'}): ${err.sqlMessage || err.message}`;
  }
}

module.exports = {
  createPool: createMysqlPool,
  createMysqlPool,
  openSqlite,
  setPool,
  setSqlite,
  getDriver,
  isSqlite,
  hasPool,
  getPool,
  query,
  one,
  tx,
  splitSql,
  applySchema,
  upsertSetting,
  upsertSession,
  testConnection,
  closePool,
  describeDbError,
  toSqliteSql,
  nowIso,
  hoursFromNowIso,
};
