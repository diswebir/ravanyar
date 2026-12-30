'use strict';
const db = require('../db');

/** ثبت رویداد امنیتی/عملیاتی. هیچ‌وقت نباید جریان اصلی را متوقف کند. */
async function audit({ centerId = null, userId = null, action, detail = '', ip = '' }) {
  try {
    await db.query(
      'INSERT INTO audit_logs (center_id, user_id, action, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [centerId, userId, action, String(detail).slice(0, 500), String(ip).slice(0, 64), new Date()],
    );
  } catch (err) {
    console.error('audit failed:', err.code || err.message);
  }
}

async function listCenterAudit(centerId, limit = 100) {
  return db.query(
    `SELECT a.action, a.detail, a.created_at, u.full_name AS actor
     FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.center_id = ? ORDER BY a.id DESC LIMIT ?`,
    [centerId, Number(limit)],
  );
}

async function listGlobalAudit(limit = 100) {
  return db.query(
    `SELECT a.action, a.detail, a.created_at, a.center_id, u.full_name AS actor
     FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
     ORDER BY a.id DESC LIMIT ?`,
    [Number(limit)],
  );
}

module.exports = { audit, listCenterAudit, listGlobalAudit };
