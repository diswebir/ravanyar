'use strict';

const { audit } = require('./audit');
const { DomainError } = require('./errors');

function likePattern(q) {
  return `%${String(q).replace(/[\\%_]/g, c => `\\${c}`)}%`;
}

async function createClient(pool, { tenantId, actorId, fullName, mobile, birthYear, consentConfirmed }) {
  if (!consentConfirmed) throw new DomainError('تأیید رضایت مراجع الزامی است.');
  const now = new Date();
  const [result] = await pool.execute(
    'INSERT INTO clients (tenant_id, full_name, mobile, birth_year, consent_at, consent_by, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [tenantId, fullName, mobile, birthYear, now, actorId, actorId]
  );
  await audit(pool, { tenantId, userId: actorId, action: 'client.created', entityType: 'client', entityId: result.insertId });
  await audit(pool, { tenantId, userId: actorId, action: 'client.consent_recorded', entityType: 'client', entityId: result.insertId });
  return result.insertId;
}

async function listClients(pool, tenantId, q = '') {
  const params = [tenantId];
  let where = 'WHERE c.tenant_id = ?';
  if (q) {
    where += ' AND c.full_name LIKE ?';
    params.push(likePattern(q));
  }
  const [rows] = await pool.execute(
    `SELECT c.id, c.full_name, c.mobile, c.birth_year, c.consent_at, c.created_at,
            (SELECT COUNT(*) FROM invitations i WHERE i.client_id = c.id AND i.status = 'completed') AS completed_count
     FROM clients c ${where} ORDER BY c.created_at DESC LIMIT 200`,
    params
  );
  return rows;
}

async function getClient(pool, tenantId, clientId) {
  const [rows] = await pool.execute(
    'SELECT id, full_name, mobile, birth_year, consent_at, created_at FROM clients WHERE id = ? AND tenant_id = ? LIMIT 1',
    [clientId, tenantId]
  );
  return rows[0] || null;
}

async function listClientInvitations(pool, tenantId, clientId) {
  const [rows] = await pool.execute(
    `SELECT id, status, expires_at, started_at, completed_at, created_at
     FROM invitations WHERE client_id = ? AND tenant_id = ? ORDER BY id DESC LIMIT 50`,
    [clientId, tenantId]
  );
  return rows;
}

async function recordConsent(pool, { tenantId, clientId, actorId }) {
  const [result] = await pool.execute(
    'UPDATE clients SET consent_at = ?, consent_by = ? WHERE id = ? AND tenant_id = ? AND consent_at IS NULL',
    [new Date(), actorId, clientId, tenantId]
  );
  if (!result.affectedRows) throw new DomainError('پرونده پیدا نشد یا رضایت از قبل ثبت شده است.');
  await audit(pool, { tenantId, userId: actorId, action: 'client.consent_recorded', entityType: 'client', entityId: clientId });
}

module.exports = { createClient, listClients, getClient, listClientInvitations, recordConsent };
