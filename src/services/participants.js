'use strict';
/**
 * مراجعان: ثبت‌نام از طریق دعوت، فهرست و حذف (فقط در همان مرکز).
 */
const crypto = require('crypto');
const db = require('../db');
const security = require('../security');
const { DomainError } = require('./accounts');
const { parseCodes } = require('./assessments');

/**
 * ثبت‌نام مراجع و ایجاد آزمون. همه‌ی بررسی‌ها (دعوت، وضعیت مرکز، ظرفیت، آزمون مجاز)
 * داخل یک تراکنش با قفل ردیف انجام می‌شود تا دو ثبت‌نام هم‌زمان نتوانند از سقف بگذرند.
 */
async function registerThroughInvite(rawToken, data) {
  const tokenHash = security.hashToken(rawToken);
  return db.withTransaction(async (tx) => {
    const now = new Date();
    const invite = await tx.one('SELECT * FROM invites WHERE token_hash = ? FOR UPDATE', [tokenHash]);
    if (!invite || invite.used_at || invite.revoked_at || new Date(invite.expires_at) <= now) {
      throw new DomainError('این دعوت دیگر معتبر نیست. از منشی مرکز لینک یا QR تازه بگیرید.', 410);
    }
    const center = await tx.one(
      `SELECT c.id, c.status, p.max_participants, p.assessments
       FROM centers c JOIN packages p ON p.id = c.package_id WHERE c.id = ? FOR UPDATE`,
      [invite.center_id],
    );
    if (!center || center.status !== 'active') throw new DomainError('امکان ثبت‌نام در این مرکز فعلاً وجود ندارد.', 403);
    if (!parseCodes(center.assessments).includes(invite.assessment_code)) {
      throw new DomainError('این آزمون در بسته‌ی مرکز نیست.', 403);
    }
    const count = await tx.one('SELECT COUNT(*) AS n FROM participants WHERE center_id = ?', [center.id]);
    if (Number(count.n) >= Number(center.max_participants)) {
      throw new DomainError('ظرفیت مراجعین این مرکز تکمیل است.', 409);
    }

    const participant = await tx.query(
      `INSERT INTO participants (center_id, full_name, phone, email, age, consent_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [center.id, data.fullName, data.phone || null, data.email || null, data.age, now, now],
    );
    const seed = crypto.randomBytes(16).toString('hex');
    const attempt = await tx.query(
      `INSERT INTO attempts (center_id, participant_id, invite_id, assessment_code, seed, status, started_at, last_activity_at)
       VALUES (?, ?, ?, ?, ?, 'in_progress', ?, ?)`,
      [center.id, participant.insertId, invite.id, invite.assessment_code, seed, now, now],
    );
    await tx.query(
      'UPDATE invites SET used_at = ?, participant_id = ?, token_enc = NULL WHERE id = ?',
      [now, participant.insertId, invite.id],
    );
    return { centerId: center.id, participantId: participant.insertId, attemptId: attempt.insertId };
  });
}

async function listParticipants(centerId, { q = '', limit = 50, offset = 0 } = {}) {
  const term = `%${String(q).replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const rows = await db.query(
    `SELECT p.id, p.full_name, p.age, p.created_at,
       (SELECT a.status FROM attempts a WHERE a.participant_id = p.id ORDER BY a.id DESC LIMIT 1) AS last_status
     FROM participants p
     WHERE p.center_id = ? AND (? = '' OR p.full_name LIKE ?)
     ORDER BY p.id DESC LIMIT ? OFFSET ?`,
    [centerId, q, term, Number(limit), Number(offset)],
  );
  return rows;
}

async function countParticipants(centerId, q = '') {
  const term = `%${String(q).replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const row = await db.one(
    "SELECT COUNT(*) AS n FROM participants WHERE center_id = ? AND (? = '' OR full_name LIKE ?)",
    [centerId, q, term],
  );
  return Number(row.n);
}

async function getParticipant(centerId, participantId) {
  return db.one('SELECT * FROM participants WHERE id = ? AND center_id = ?', [participantId, centerId]);
}

async function participantAttempts(centerId, participantId) {
  return db.query(
    `SELECT a.id, a.assessment_code, a.status, a.started_at, a.finished_at, a.integrity_events
     FROM attempts a WHERE a.participant_id = ? AND a.center_id = ? ORDER BY a.id DESC`,
    [participantId, centerId],
  );
}

/** حذف کامل داده‌های یک مراجع (حق فراموش‌شدن). آزمون‌ها و پاسخ‌ها با ON DELETE CASCADE حذف می‌شوند. */
async function deleteParticipant(centerId, participantId) {
  return db.withTransaction(async (tx) => {
    const p = await tx.one('SELECT id FROM participants WHERE id = ? AND center_id = ? FOR UPDATE', [participantId, centerId]);
    if (!p) return false;
    await tx.query('UPDATE invites SET participant_id = NULL WHERE participant_id = ? AND center_id = ?', [participantId, centerId]);
    await tx.query('DELETE FROM participants WHERE id = ? AND center_id = ?', [participantId, centerId]);
    return true;
  });
}

module.exports = {
  registerThroughInvite,
  listParticipants,
  countParticipants,
  getParticipant,
  participantAttempts,
  deleteParticipant,
};
