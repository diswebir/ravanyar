'use strict';

const { hashPassword } = require('../auth');
const { audit } = require('./audit');
const { DomainError } = require('./errors');
const { withTransaction } = require('../db');
const { utcDateString } = require('../../lib/format');

const DEFAULT_PLAN_NAME = 'بستهٔ پایلوت';
const DEFAULT_PLAN_LIMIT = 30;

/** Center list for the platform owner: plan usage and counts only, never client records. */
async function listCenters(pool) {
  const [rows] = await pool.execute(
    `SELECT t.id, t.name, t.active, t.created_at,
            p.name AS plan_name, p.completed_tests, p.completed_test_limit,
            DATE_FORMAT(p.expires_on, '%Y-%m-%d') AS plan_expires_on,
            (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id AND u.active = 1) AS user_count,
            (SELECT COUNT(*) FROM clients c WHERE c.tenant_id = t.id) AS client_count
     FROM tenants t
     LEFT JOIN plans p ON p.id = (
       SELECT p2.id FROM plans p2 WHERE p2.tenant_id = t.id AND p2.active = 1 ORDER BY p2.id DESC LIMIT 1
     )
     ORDER BY t.id DESC`
  );
  return rows;
}

async function getCenter(pool, tenantId) {
  const [rows] = await pool.execute('SELECT id, name, active, created_at FROM tenants WHERE id = ? LIMIT 1', [tenantId]);
  return rows[0] || null;
}

/** The current plan period of a center, with derived expiry and remaining quota. */
async function getActivePlan(db, tenantId, { lock = false, now = new Date() } = {}) {
  const [rows] = await db.execute(
    `SELECT id, tenant_id, name, completed_test_limit, completed_tests,
            DATE_FORMAT(expires_on, '%Y-%m-%d') AS expires_on, active
     FROM plans WHERE tenant_id = ? AND active = 1 ORDER BY id DESC LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
    [tenantId]
  );
  const plan = rows[0] || null;
  if (!plan) return null;
  plan.expired = Boolean(plan.expires_on) && plan.expires_on < utcDateString(now);
  plan.remaining = Math.max(0, plan.completed_test_limit - plan.completed_tests);
  return plan;
}

/** Creates a center, its first admin and its first plan in one transaction. */
async function createCenter(pool, { name, adminName, adminEmail, adminPassword, planName, planLimit, actorId }) {
  const passwordHash = await hashPassword(adminPassword);
  try {
    return await withTransaction(pool, async conn => {
      const [tenant] = await conn.execute('INSERT INTO tenants (name) VALUES (?)', [name]);
      const tenantId = tenant.insertId;
      await conn.execute(
        'INSERT INTO users (tenant_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)',
        [tenantId, adminName, adminEmail, passwordHash, 'admin']
      );
      await conn.execute(
        'INSERT INTO plans (tenant_id, name, completed_test_limit) VALUES (?, ?, ?)',
        [tenantId, planName || DEFAULT_PLAN_NAME, planLimit || DEFAULT_PLAN_LIMIT]
      );
      await audit(conn, { tenantId, userId: actorId, action: 'center.created', entityType: 'tenant', entityId: tenantId });
      return tenantId;
    });
  } catch (err) {
    if (err && err.code === 'ER_DUP_ENTRY') throw new DomainError('این ایمیل قبلاً ثبت شده است.');
    throw err;
  }
}

/** Starts a new plan period. The previous period is kept for history with its final usage. */
async function assignPlan(pool, { tenantId, name, limit, expiresOn, actorId }) {
  return withTransaction(pool, async conn => {
    const [t] = await conn.execute('SELECT id FROM tenants WHERE id = ? FOR UPDATE', [tenantId]);
    if (!t.length) throw new DomainError('مرکز پیدا نشد.');
    await conn.execute('UPDATE plans SET active = 0 WHERE tenant_id = ? AND active = 1', [tenantId]);
    const [result] = await conn.execute(
      'INSERT INTO plans (tenant_id, name, completed_test_limit, expires_on) VALUES (?, ?, ?, ?)',
      [tenantId, name, limit, expiresOn || null]
    );
    await audit(conn, { tenantId, userId: actorId, action: 'plan.assigned', entityType: 'plan', entityId: result.insertId });
    return result.insertId;
  });
}

module.exports = {
  listCenters,
  getCenter,
  getActivePlan,
  createCenter,
  assignPlan,
  DEFAULT_PLAN_NAME,
  DEFAULT_PLAN_LIMIT,
};
