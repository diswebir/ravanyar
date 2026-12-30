'use strict';
// ثبت رویدادهای حساس. خطای ثبت هرگز نباید جریان اصلی را خراب کند.
// داده‌ی شخصی (نام، تلفن) در این جدول ذخیره نمی‌شود؛ فقط شناسه‌ها.
const db = require('./db');

async function audit(req, action, opts = {}) {
  try {
    const actorId = opts.actorId !== undefined ? opts.actorId : (req && req.user ? req.user.id : null);
    const centerId = opts.centerId !== undefined ? opts.centerId : (req && req.user ? req.user.center_id : null);
    const ip = req && req.ip ? String(req.ip).slice(0, 64) : null;
    await db.query(
      'INSERT INTO audit_logs (center_id, actor_id, action, target, meta, ip) VALUES (?, ?, ?, ?, ?, ?)',
      [centerId || null, actorId || null, String(action).slice(0, 60),
        opts.target != null ? String(opts.target).slice(0, 120) : null,
        opts.meta ? JSON.stringify(opts.meta).slice(0, 2000) : null,
        ip]);
  } catch (e) {
    console.error('audit write failed:', e.message);
  }
}

module.exports = { audit };
