'use strict';
const config = require('../config');
const db = require('../db');
const { randomToken, sha256, encryptText, decryptText } = require('../security');
const { getSettings } = require('./settings');

// سازگار با هم MySQL و هم SQLite (toSqliteSql خودکار IF را به IIF تبدیل می‌کند)
const EFF_STATUS = "IF(a.status = 'pending' AND a.expires_at < NOW(), 'expired', a.status)";

function baseUrlOf(req) {
  return config.loadConfig().baseUrl || `${req.protocol}://${req.get('host')}`;
}

async function createAssessmentTx(conn, {
  clientId,
  coupleId = null,
  partnerSlot = null,
  createdBy = null,
  orderMode = 'interleaved',
  proctorMode = 'standard',
  ttlHours = 72,
}) {
  const token = randomToken(24);
  const seed = randomToken(16);
  const expiresAt = db.isSqlite()
    ? db.hoursFromNowIso(ttlHours)
    : new Date(Date.now() + Math.max(1, Math.min(720, Number(ttlHours) || 72)) * 3600 * 1000);
  const [r] = await conn.query(
    `INSERT INTO assessments
      (client_id, couple_id, partner_slot, created_by, token_hash, token_enc, seed, order_mode, proctor_mode, status, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    [
      clientId,
      coupleId,
      partnerSlot,
      createdBy,
      sha256(token),
      encryptText(token),
      seed,
      orderMode === 'sequential' ? 'sequential' : 'interleaved',
      proctorMode === 'strict' ? 'strict' : 'standard',
      expiresAt,
    ]
  );
  return { id: r.insertId, token };
}

async function createAssessmentForClient({ clientId, createdBy, orderMode, proctorMode }) {
  const settings = await getSettings();
  const ttlHours = Number(settings.token_ttl_hours) || 72;
  const pMode = proctorMode || settings.default_proctor_mode || 'standard';
  return db.tx((conn) => createAssessmentTx(conn, {
    clientId,
    createdBy,
    orderMode,
    proctorMode: pMode,
    ttlHours,
  }));
}

function getAssessmentLink(req, a) {
  if (!a || !a.token_enc) return null;
  const tok = decryptText(a.token_enc);
  if (!tok) return null;
  return `${baseUrlOf(req)}/t/${tok}`;
}

async function syncCoupleCompletion(conn, coupleId) {
  if (!coupleId) return;
  const [rows] = await conn.query(
    "SELECT COUNT(*) AS n FROM assessments WHERE couple_id = ? AND status = 'completed'",
    [coupleId]
  );
  if (Number(rows[0].n) >= 2) {
    await conn.query("UPDATE couples SET status = 'completed' WHERE id = ? AND status = 'active'", [coupleId]);
  }
}

module.exports = {
  EFF_STATUS,
  baseUrlOf,
  createAssessmentTx,
  createAssessmentForClient,
  getAssessmentLink,
  syncCoupleCompletion,
};
