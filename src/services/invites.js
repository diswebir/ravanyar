'use strict';
/**
 * دعوت‌نامه‌ها (QR). هر دعوت یک‌بارمصرف است، ۲۴ ساعت اعتبار دارد و
 * هم‌زمان یک جای خالی از سقف بسته‌ی مرکز رزرو می‌کند.
 */
const db = require('../db');
const security = require('../security');
const box = require('../crypto-box');
const { DomainError } = require('./accounts');
const { parseCodes } = require('./assessments');

const TTL_HOURS = 24;

function statusOf(invite, now = new Date()) {
  if (invite.revoked_at) return 'revoked';
  if (invite.used_at) return 'used';
  if (new Date(invite.expires_at) <= now) return 'expired';
  return 'active';
}

const STATUS_LABEL = { active: 'فعال', used: 'استفاده شده', expired: 'منقضی', revoked: 'لغو شده' };

/**
 * ساخت دعوت جدید. قفل روی ردیف مرکز، جلوی ساخت هم‌زمان بیش از ظرفیت را می‌گیرد.
 */
async function createInvite({ centerId, assessmentCode, createdBy, publicUrl }) {
  return db.withTransaction(async (tx) => {
    const center = await tx.one(
      `SELECT c.id, c.status, p.max_participants, p.assessments
       FROM centers c JOIN packages p ON p.id = c.package_id WHERE c.id = ? FOR UPDATE`,
      [centerId],
    );
    if (!center) throw new DomainError('مرکز پیدا نشد.', 404);
    if (center.status !== 'active') throw new DomainError('مرکز تعلیق شده است و امکان دعوت جدید ندارد.', 403);
    if (!parseCodes(center.assessments).includes(assessmentCode)) {
      throw new DomainError('این آزمون در بسته‌ی مرکز شما وجود ندارد.', 403);
    }
    const now = new Date();
    const usage = await tx.one(
      `SELECT
         (SELECT COUNT(*) FROM participants WHERE center_id = ?) AS participants,
         (SELECT COUNT(*) FROM invites WHERE center_id = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?) AS open_invites`,
      [centerId, centerId, now],
    );
    if (Number(usage.participants) + Number(usage.open_invites) >= Number(center.max_participants)) {
      throw new DomainError('ظرفیت بسته‌ی مرکز تکمیل است. ابتدا دعوت‌های باز را لغو کنید یا بسته را ارتقا دهید.', 409);
    }
    const raw = security.randomToken(32);
    const expiresAt = new Date(now.getTime() + TTL_HOURS * 60 * 60 * 1000);
    const result = await tx.query(
      `INSERT INTO invites (center_id, token_hash, token_enc, assessment_code, created_by, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [centerId, security.hashToken(raw), box.encrypt(raw), assessmentCode, createdBy, now, expiresAt],
    );
    return { id: result.insertId, url: `${publicUrl}/join/${raw}`, expiresAt };
  });
}

async function listInvites(centerId, limit = 100) {
  const rows = await db.query(
    `SELECT i.id, i.assessment_code, i.created_at, i.expires_at, i.used_at, i.revoked_at, i.participant_id,
            p.full_name AS participant_name
     FROM invites i LEFT JOIN participants p ON p.id = i.participant_id AND p.center_id = i.center_id
     WHERE i.center_id = ? ORDER BY i.id DESC LIMIT ?`,
    [centerId, Number(limit)],
  );
  const now = new Date();
  return rows.map((r) => ({ ...r, status: statusOf(r, now), statusLabel: STATUS_LABEL[statusOf(r, now)] }));
}

/** لینک دعوت فعال را برای نمایش مجدد QR برمی‌گرداند (فقط برای همان مرکز) */
async function getActiveInviteUrl(centerId, inviteId, publicUrl) {
  const row = await db.one('SELECT * FROM invites WHERE id = ? AND center_id = ?', [inviteId, centerId]);
  if (!row || statusOf(row) !== 'active' || !row.token_enc) return null;
  return { invite: row, url: `${publicUrl}/join/${box.decrypt(row.token_enc)}` };
}

async function revokeInvite(centerId, inviteId) {
  const result = await db.query(
    'UPDATE invites SET revoked_at = ?, token_enc = NULL WHERE id = ? AND center_id = ? AND used_at IS NULL AND revoked_at IS NULL',
    [new Date(), inviteId, centerId],
  );
  return result.affectedRows > 0;
}

/** اعتبارسنجی توکن دعوت برای صفحه‌ی ورود مراجع */
async function findUsableInvite(rawToken) {
  const row = await db.one(
    `SELECT i.id, i.center_id, i.assessment_code, i.expires_at, i.used_at, i.revoked_at, c.name AS center_name, c.status AS center_status
     FROM invites i JOIN centers c ON c.id = i.center_id WHERE i.token_hash = ?`,
    [security.hashToken(rawToken)],
  );
  if (!row) return null;
  return statusOf(row) === 'active' && row.center_status === 'active' ? row : null;
}

module.exports = {
  TTL_HOURS,
  STATUS_LABEL,
  statusOf,
  createInvite,
  listInvites,
  getActiveInviteUrl,
  revokeInvite,
  findUsableInvite,
};
