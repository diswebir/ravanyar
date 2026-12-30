'use strict';
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { config } = require('./config');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');
let pool = null;
let poolKey = '';

function getPool() {
  const c = config().db;
  const key = JSON.stringify(c);
  if (!pool || poolKey !== key) {
    if (pool) pool.end().catch(() => {});
    pool = mysql.createPool({
      host: c.host, port: c.port, user: c.user, password: c.password, database: c.name,
      waitForConnections: true, connectionLimit: 8, charset: 'utf8mb4', timezone: 'Z',
    });
    // NOW() must be UTC so it agrees with the UTC Date values written from JavaScript.
    pool.on('connection', (conn) => { conn.query("SET time_zone = '+00:00'").catch(() => {}); });
    poolKey = key;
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

/** Runs fn inside a transaction. fn receives { query, one } bound to one connection. */
async function tx(fn) {
  const conn = await getPool().getConnection();
  try {
    await conn.query("SET time_zone = '+00:00'");
    await conn.beginTransaction();
    const t = {
      query: async (sql, p = []) => (await conn.query(sql, p))[0],
      one: async (sql, p = []) => ((await conn.query(sql, p))[0] || [])[0] || null,
    };
    const res = await fn(t);
    await conn.commit();
    return res;
  } catch (e) {
    await conn.rollback().catch(() => {});
    throw e;
  } finally {
    conn.release();
  }
}

/** Splits a migration file into statements. Comments are removed first. */
function splitSql(text) {
  const clean = text.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  return clean.split(/;\s*(?:\r?\n|$)/).map((s) => s.trim()).filter(Boolean);
}

function migrationFiles() {
  return fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
}

/** Applies pending migrations in filename order. Returns the names applied in this call. */
async function migrate() {
  await query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name VARCHAR(190) PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  const done = new Set((await query('SELECT name FROM schema_migrations')).map((r) => r.name));
  const applied = [];
  for (const f of migrationFiles()) {
    if (done.has(f)) continue;
    for (const s of splitSql(fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8'))) await query(s);
    await query('INSERT INTO schema_migrations (name) VALUES (?)', [f]);
    applied.push(f);
  }
  return applied;
}

async function close() {
  if (pool) await pool.end().catch(() => {});
  pool = null;
  poolKey = '';
}

module.exports = { getPool, query, one, tx, migrate, splitSql, migrationFiles, close };
