'use strict';

const { hashPassword, verifyPassword } = require('../auth');
const { audit } = require('./audit');
const { DomainError } = require('./errors');
const { withTransaction } = require('../db');

const CENTER_ROLES = ['admin', 'psychologist', 'secretary'];

async function createCenterUser(pool, { tenantId, name, email, password, role, actorId }) {
  if (!CENTER_ROLES.includes(role)) throw new DomainError('نقش کاربری انتخاب‌شده معتبر نیست.');
  const passwordHash = await hashPassword(password);
  try {
    return await withTransaction(pool, async conn => {
      const [result] = await conn.execute(
        'INSERT INTO users (tenant_id, name, email, password_hash, role) VALUES (?, ?, ?, ?, ?)',
        [tenantId, name, email, passwordHash, role]
      );
      await audit(conn, { tenantId, userId: actorId, action: 'user.created', entityType: 'user', entityId: result.insertId });
      return result.insertId;
    });
  } catch (err) {
    if (err && err.code === 'ER_DUP_ENTRY') throw new DomainError('این ایمیل قبلاً ثبت شده است.');
    throw err;
  }
}

/** Lists the users of one center. Password hashes are never selected. */
async function listCenterUsers(pool, tenantId) {
  const [rows] = await pool.execute(
    `SELECT id, name, email, role, active, last_login_at, created_at
     FROM users WHERE tenant_id = ? AND role IN ('admin','psychologist','secretary')
     ORDER BY active DESC, name ASC`,
    [tenantId]
  );
  return rows;
}

async function setUserActive(pool, { tenantId, userId, active, actorId }) {
  if (Number(userId) === Number(actorId)) throw new DomainError('نمی‌توانید حساب خودتان را غیرفعال کنید.');
  await withTransaction(pool, async conn => {
    const [rows] = await conn.execute('SELECT id FROM users WHERE id = ? AND tenant_id = ? FOR UPDATE', [userId, tenantId]);
    if (!rows.length) throw new DomainError('کاربر پیدا نشد.');
    await conn.execute('UPDATE users SET active = ? WHERE id = ? AND tenant_id = ?', [active ? 1 : 0, userId, tenantId]);
    await audit(conn, {
      tenantId,
      userId: actorId,
      action: active ? 'user.activated' : 'user.deactivated',
      entityType: 'user',
      entityId: userId,
    });
  });
}

async function resetUserPassword(pool, { tenantId, userId, password, actorId }) {
  const hash = await hashPassword(password);
  await withTransaction(pool, async conn => {
    const [result] = await conn.execute('UPDATE users SET password_hash = ? WHERE id = ? AND tenant_id = ?', [hash, userId, tenantId]);
    if (!result.affectedRows) throw new DomainError('کاربر پیدا نشد.');
    await audit(conn, { tenantId, userId: actorId, action: 'user.password_reset', entityType: 'user', entityId: userId });
  });
}

async function changeOwnPassword(pool, { userId, currentPassword, newPassword }) {
  const [rows] = await pool.execute('SELECT password_hash FROM users WHERE id = ? LIMIT 1', [userId]);
  if (!rows.length) throw new DomainError('کاربر پیدا نشد.');
  if (!(await verifyPassword(currentPassword, rows[0].password_hash))) {
    throw new DomainError('رمز فعلی درست نیست.');
  }
  const hash = await hashPassword(newPassword);
  await pool.execute('UPDATE users SET password_hash = ? WHERE id = ?', [hash, userId]);
  await audit(pool, { userId, action: 'user.password_changed', entityType: 'user', entityId: userId });
}

module.exports = {
  CENTER_ROLES,
  createCenterUser,
  listCenterUsers,
  setUserActive,
  resetUserPassword,
  changeOwnPassword,
};
