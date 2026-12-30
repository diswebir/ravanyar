'use strict';

/*
 * Invitation lifecycle:
 *   pending --(client starts)--> started --(300 answers saved + submit)--> completed
 *   pending|started --(staff revokes)--> revoked
 *   pending|started --(expires_at passes)--> expired
 *
 * Quota: a pending or started invitation reserves one unit of the active plan, so the
 * center cannot create more invitations than it can complete. The unit is consumed
 * only when the test is completed, inside a transaction with row locks.
 */

const { createOpaqueToken, hashOpaqueToken, isWellFormedToken } = require('../../lib/security');
const { ITEM_COUNT, TEST_CODE, isValidAnswer } = require('../../lib/ipip');
const { isAdultByBirthYear } = require('../../lib/validation');
const { withTransaction } = require('../db');
const { audit } = require('./audit');
const { DomainError } = require('./errors');
const { getActivePlan } = require('./centers');

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function createInvitation(pool, { tenantId, clientId, actorId, now = new Date() }) {
  return withTransaction(pool, async conn => {
    const [clients] = await conn.execute(
      'SELECT id, consent_at, birth_year FROM clients WHERE id = ? AND tenant_id = ? LIMIT 1',
      [clientId, tenantId]
    );
    const client = clients[0];
    if (!client) throw new DomainError('پرونده مراجع پیدا نشد یا دسترسی ندارید.');
    if (!client.consent_at) throw new DomainError('ابتدا رضایت مراجع را در پروندهٔ او ثبت کنید.');
    if (isAdultByBirthYear(client.birth_year, now) === false) {
      throw new DomainError('IPIP-NEO-300 برای بزرگسالان (۱۸ سال و بالاتر) است.');
    }

    const plan = await getActivePlan(conn, tenantId, { lock: true, now });
    if (!plan) throw new DomainError('بستهٔ فعالی برای این مرکز ثبت نشده است.');
    if (plan.expired) throw new DomainError('اعتبار بستهٔ مرکز به پایان رسیده است.');

    const [reservedRows] = await conn.execute(
      `SELECT COUNT(*) AS n FROM invitations
       WHERE plan_id = ? AND status IN ('pending','started') AND expires_at > UTC_TIMESTAMP()`,
      [plan.id]
    );
    const reserved = Number(reservedRows[0].n);
    if (plan.completed_tests + reserved >= plan.completed_test_limit) {
      throw new DomainError('سهمیهٔ باقی‌مانده برای ایجاد دعوت جدید کافی نیست.');
    }

    const token = createOpaqueToken();
    const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
    const [result] = await conn.execute(
      `INSERT INTO invitations (tenant_id, client_id, plan_id, test_code, token_hash, expires_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [tenantId, clientId, plan.id, TEST_CODE, hashOpaqueToken(token), expiresAt, actorId]
    );
    await audit(conn, { tenantId, userId: actorId, action: 'invitation.created', entityType: 'invitation', entityId: result.insertId });
    return { id: result.insertId, token, expiresAt };
  });
}

/** Resolves a raw token to its invitation. Returns null for malformed or unknown tokens. */
async function findInvitationByToken(pool, token, now = new Date()) {
  if (!isWellFormedToken(token)) return null;
  const [rows] = await pool.execute(
    `SELECT i.id, i.tenant_id, i.status, i.expires_at, i.started_at, i.completed_at, i.test_code,
            t.name AS center_name, t.active AS tenant_active
     FROM invitations i JOIN tenants t ON t.id = i.tenant_id
     WHERE i.token_hash = ? LIMIT 1`,
    [hashOpaqueToken(token)]
  );
  const inv = rows[0];
  if (!inv) return null;
  if (['pending', 'started'].includes(inv.status) && new Date(inv.expires_at) <= now) {
    await pool.execute(
      "UPDATE invitations SET status = 'expired' WHERE id = ? AND status IN ('pending','started')",
      [inv.id]
    );
    inv.status = 'expired';
  }
  return inv;
}

async function markStarted(pool, invitationId) {
  await pool.execute(
    `UPDATE invitations SET status = 'started', started_at = COALESCE(started_at, UTC_TIMESTAMP())
     WHERE id = ? AND status IN ('pending','started') AND expires_at > UTC_TIMESTAMP()`,
    [invitationId]
  );
}

/**
 * Saves answers for one page. entries: [{ itemNo, value }]. Rejects invalid values and
 * anything that is not an open (started, unexpired) invitation.
 */
async function saveAnswers(pool, { invitationId, entries }) {
  for (const e of entries) {
    if (!Number.isInteger(e.itemNo) || e.itemNo < 1 || e.itemNo > ITEM_COUNT) throw new DomainError('شمارهٔ سؤال نامعتبر است.');
    if (!isValidAnswer(e.value)) throw new DomainError('پاسخ نامعتبر است.');
  }
  if (!entries.length) return;
  await withTransaction(pool, async conn => {
    const [rows] = await conn.execute(
      'SELECT status, expires_at FROM invitations WHERE id = ? FOR UPDATE',
      [invitationId]
    );
    const inv = rows[0];
    if (!inv || inv.status !== 'started' || new Date(inv.expires_at) <= new Date()) {
      throw new DomainError('این آزمون دیگر در وضعیت پاسخ‌گویی نیست.');
    }
    await conn.query(
      'INSERT INTO answers (invitation_id, item_no, answer_value) VALUES ? ON DUPLICATE KEY UPDATE answer_value = VALUES(answer_value)',
      [entries.map(e => [invitationId, e.itemNo, e.value])]
    );
  });
}

async function answeredItems(pool, invitationId) {
  const [rows] = await pool.execute(
    'SELECT item_no, answer_value FROM answers WHERE invitation_id = ? ORDER BY item_no',
    [invitationId]
  );
  return rows;
}

/**
 * Completes the test when all 300 answers are present, the invitation is open, and the
 * center still has quota. Runs in one transaction with row locks on invitation and plan.
 */
async function completeInvitation(pool, { invitationId, actorId = null, now = new Date() }) {
  return withTransaction(pool, async conn => {
    const [invRows] = await conn.execute(
      'SELECT id, tenant_id, status, expires_at FROM invitations WHERE id = ? FOR UPDATE',
      [invitationId]
    );
    const inv = invRows[0];
    if (!inv) throw new DomainError('دعوت پیدا نشد.');
    if (inv.status !== 'started') throw new DomainError('این آزمون در وضعیت پاسخ‌گویی نیست.');
    if (new Date(inv.expires_at) <= now) {
      await conn.execute("UPDATE invitations SET status = 'expired' WHERE id = ?", [invitationId]);
      throw new DomainError('مهلت این آزمون به پایان رسیده است.');
    }

    const [countRows] = await conn.execute(
      'SELECT COUNT(*) AS n FROM answers WHERE invitation_id = ?',
      [invitationId]
    );
    if (Number(countRows[0].n) !== ITEM_COUNT) {
      throw new DomainError(`هنوز ${ITEM_COUNT - Number(countRows[0].n)} پاسخ باقی مانده است.`);
    }

    const plan = await getActivePlan(conn, inv.tenant_id, { lock: true, now });
    if (!plan) throw new DomainError('بستهٔ فعالی برای این مرکز وجود ندارد.');
    if (plan.expired) throw new DomainError('اعتبار بستهٔ مرکز به پایان رسیده است.');
    if (plan.completed_tests >= plan.completed_test_limit) {
      throw new DomainError('سهمیهٔ آزمون‌های تکمیل‌شدهٔ مرکز به پایان رسیده است.');
    }

    await conn.execute(
      "UPDATE invitations SET status = 'completed', completed_at = UTC_TIMESTAMP(), plan_id = ? WHERE id = ?",
      [plan.id, invitationId]
    );
    await conn.execute('UPDATE plans SET completed_tests = completed_tests + 1 WHERE id = ?', [plan.id]);
    await audit(conn, { tenantId: inv.tenant_id, userId: actorId, action: 'test.completed', entityType: 'invitation', entityId: invitationId });
    return { tenantId: inv.tenant_id };
  });
}

async function revokeInvitation(pool, { tenantId, invitationId, actorId }) {
  await withTransaction(pool, async conn => {
    const [rows] = await conn.execute(
      'SELECT status FROM invitations WHERE id = ? AND tenant_id = ? FOR UPDATE',
      [invitationId, tenantId]
    );
    if (!rows.length) throw new DomainError('دعوت پیدا نشد.');
    if (!['pending', 'started'].includes(rows[0].status)) throw new DomainError('فقط دعوت‌های باز قابل لغو هستند.');
    await conn.execute(
      "UPDATE invitations SET status = 'revoked', revoked_at = UTC_TIMESTAMP() WHERE id = ? AND tenant_id = ?",
      [invitationId, tenantId]
    );
    await audit(conn, { tenantId, userId: actorId, action: 'invitation.revoked', entityType: 'invitation', entityId: invitationId });
  });
}

/** Marks overdue open invitations as expired for one center. */
async function expireOverdue(pool, tenantId) {
  await pool.execute(
    "UPDATE invitations SET status = 'expired' WHERE tenant_id = ? AND status IN ('pending','started') AND expires_at <= UTC_TIMESTAMP()",
    [tenantId]
  );
}

async function listInvitations(pool, tenantId, { status = '', limit = 200 } = {}) {
  await expireOverdue(pool, tenantId);
  const params = [tenantId];
  let where = 'WHERE i.tenant_id = ?';
  if (status) {
    where += ' AND i.status = ?';
    params.push(status);
  }
  const [rows] = await pool.execute(
    `SELECT i.id, i.status, i.expires_at, i.started_at, i.completed_at, i.created_at,
            c.id AS client_id, c.full_name,
            (SELECT COUNT(*) FROM answers a WHERE a.invitation_id = i.id) AS answered
     FROM invitations i JOIN clients c ON c.id = i.client_id
     ${where} ORDER BY i.id DESC LIMIT ${Number(limit)}`,
    params
  );
  return rows;
}

async function getInvitation(pool, tenantId, invitationId) {
  await expireOverdue(pool, tenantId);
  const [rows] = await pool.execute(
    `SELECT i.id, i.status, i.expires_at, i.started_at, i.completed_at, i.created_at, i.test_code,
            c.id AS client_id, c.full_name,
            (SELECT COUNT(*) FROM answers a WHERE a.invitation_id = i.id) AS answered
     FROM invitations i JOIN clients c ON c.id = i.client_id
     WHERE i.id = ? AND i.tenant_id = ? LIMIT 1`,
    [invitationId, tenantId]
  );
  return rows[0] || null;
}

module.exports = {
  INVITE_TTL_MS,
  createInvitation,
  findInvitationByToken,
  markStarted,
  saveAnswers,
  answeredItems,
  completeInvitation,
  revokeInvitation,
  expireOverdue,
  listInvitations,
  getInvitation,
};
