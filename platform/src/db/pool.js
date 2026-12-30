/**
 * pool.js — Connection pool MySQL با prepared-style query helperها
 * تمام queryها از prepared statements استفاده می‌کنند (مقاومت در برابر SQL injection)
 */
'use strict';

const mysql = require('mysql2/promise');
const config = require('../config');

let pool = null;

async function getPool() {
  if (pool) return pool;
  pool = mysql.createPool({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.database,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    charset: 'utf8mb4',
    dateStrings: true,
    namedPlaceholders: false,
  });
  return pool;
}

/** اجراي query با prepared statement */
async function query(sql, params = []) {
  const p = await getPool();
  const [rows] = await p.execute(sql, params);
  return rows;
}

async function queryOne(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

async function queryScalar(sql, params = []) {
  const rows = await query(sql, params);
  if (!rows || !rows[0]) return null;
  return rows[0][Object.keys(rows[0])[0]];
}

/** چک اتصال دیتابیس */
async function checkConnection() {
  try {
    const p = await getPool();
    const conn = await p.getConnection();
    await conn.ping();
    await conn.release();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/** اجراي یک transaction با callback: cb(conn) => ... */
async function withTransaction(cb) {
  const p = await getPool();
  const conn = await p.getConnection();
  try {
    await conn.beginTransaction();
    const result = await cb(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn.release();
  }
}

/** سربوس pool (تست و recycle) */
async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

module.exports = { getPool, query, queryOne, queryScalar, checkConnection, withTransaction, closePool };
