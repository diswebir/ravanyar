'use strict';
const db = require('../db');
const { hashIp } = require('../security');

async function audit(req, action, { actorId = undefined, target = null, meta = null } = {}) {
  try {
    const uid = actorId !== undefined ? actorId : (req && req.user ? req.user.id : null);
    const ip = req ? (req.ip || '') : '';
    await db.query(
      'INSERT INTO audit_logs (actor_id, action, target, meta, ip_hash) VALUES (?, ?, ?, ?, ?)',
      [uid, String(action).slice(0, 64), target ? String(target).slice(0, 120) : null, meta ? JSON.stringify(meta).slice(0, 1000) : null, hashIp(ip)]
    );
  } catch (_) {
    // ثبت لاگ ممیزی نباید باعث شکست درخواست اصلی شود
  }
}

module.exports = { audit };
