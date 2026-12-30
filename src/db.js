'use strict';
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

let pool = null;

// همه اتصال‌ها روی UTC تنظیم می‌شوند تا NOW() و زمان‌های JS با هم هم‌خوان باشند
function createPool(db) {
  const p = mysql.createPool({
    host: db.host || '127.0.0.1',
    port: Number(db.port) || 3306,
    user: db.user,
    password: db.password,
    database: db.database,
    charset: 'utf8mb4',
    timezone: 'Z',
    waitForConnections: true,
    connectionLimit: Number(db.connectionLimit) || 5,
    dateStrings: false,
  });
  p.pool.on('connection', (conn) => {
    conn.query("SET time_zone = '+00:00'", () => {});
  });
  return p;
}

function setPool(p) { pool = p; }
function hasPool() { return pool !== null; }
function getPool() {
  if (!pool) throw new Error('Database is not configured');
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

// اجرای schema.sql؛ دستورها idempotent هستند (IF NOT EXISTS)
async function applySchema(p, schemaPath = path.join(__dirname, '..', 'schema.sql')) {
  const sql = fs.readFileSync(schemaPath, 'utf8')
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n');
  const statements = sql.split(';').map((s) => s.trim()).filter(Boolean);
  for (const st of statements) await p.query(st);
}

async function testConnection(db) {
  const p = createPool({ ...db, connectionLimit: 1 });
  try {
    const [[ver]] = await p.query('SELECT VERSION() AS v');
    const [[ok]] = await p.query('SELECT 1 AS ok');
    return { ok: ok.ok === 1, version: ver.v };
  } finally {
    await p.end();
  }
}

module.exports = { createPool, setPool, hasPool, getPool, query, one, applySchema, testConnection };
