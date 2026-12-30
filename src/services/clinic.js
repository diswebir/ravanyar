'use strict';
const db = require('../db');
const { randomToken, sha256, encrypt, decrypt } = require('../crypto');
const billing = require('./billing');
const { config } = require('../config');
const { appErr } = billing;
const { audit } = require('../security');

const TOKEN_HOURS = 72;
const STATUS_FA = { pending: 'منتظر اسکن QR', in_progress: 'در حال انجام', completed: 'تکمیل شده', expired: 'منقضی شده', cancelled: 'لغو شده' };

/** Creates a test assignment (QR) and consumes one patient from the subscription quota, atomically. */
async function createAssignment({ user, testKey, ip }) {
  const sub = await billing.activeSubscription(user.center_id);
  if (!sub) throw appErr('این مرکز بسته‌ی فعال ندارد. با پشتیبانی تماس بگیرید.');
  if (!sub.tests.includes(testKey)) throw appErr('این آزمون در بسته‌ی مرکز شما نیست.');
  if (sub.remaining <= 0) throw appErr('سقف تعداد مراجعین بسته‌ی شما تمام شده است.');

  const token = randomToken(32);
  const expires = new Date(Date.now() + TOKEN_HOURS * 3600e3);
  const id = await db.tx(async (t) => {
    const up = await t.query('UPDATE subscriptions SET patients_used = patients_used + 1 WHERE id = ? AND patients_used < patients_quota', [sub.id]);
    if (!up.affectedRows) throw appErr('سقف تعداد مراجعین بسته‌ی شما تمام شده است.');
    const r = await t.query(`INSERT INTO assignments (center_id, subscription_id, test_key, token_hash, token_enc, created_by, expires_at)
      VALUES (?,?,?,?,?,?,?)`, [user.center_id, sub.id, testKey, sha256(token), encrypt(token, config().encKey), user.id, expires]);
    return r.insertId;
  });
  await audit(user.center_id, user.id, 'assignment.create', `assignment:${id}`, ip);
  return { id, token };
}

/** Cancels a QR that has not been scanned yet and gives the quota back. */
async function cancelAssignment({ user, assignmentId, ip }) {
  const ok = await db.tx(async (t) => {
    const a = await t.one('SELECT * FROM assignments WHERE id = ? AND center_id = ? FOR UPDATE', [assignmentId, user.center_id]);
    if (!a || a.status !== 'pending') return false;
    await t.query("UPDATE assignments SET status='cancelled' WHERE id = ?", [a.id]);
    await t.query('UPDATE subscriptions SET patients_used = GREATEST(patients_used - 1, 0) WHERE id = ?', [a.subscription_id]);
    return true;
  });
  if (ok) await audit(user.center_id, user.id, 'assignment.cancel', `assignment:${assignmentId}`, ip);
  return ok;
}

function assignmentToken(row) {
  return row.token_enc ? decrypt(row.token_enc, config().encKey) : null;
}

/** Lists assignments of one center, optionally filtered by status. */
async function listAssignments(centerId, { status = null, limit = 200 } = {}) {
  const params = [centerId];
  let where = 'a.center_id = ?';
  if (status && STATUS_FA[status]) { where += ' AND a.status = ?'; params.push(status); }
  params.push(Number(limit));
  return db.query(`SELECT a.id, a.test_key, a.status, a.created_at, a.expires_at, a.completed_at,
      p.first_name, p.last_name, (r.id IS NOT NULL) AS has_report, (r.locked_at IS NOT NULL) AS locked
    FROM assignments a LEFT JOIN patients p ON p.id = a.patient_id AND p.center_id = a.center_id
    LEFT JOIN reports r ON r.assignment_id = a.id AND r.center_id = a.center_id
    WHERE ${where} ORDER BY a.id DESC LIMIT ?`, params);
}

async function getAssignment(centerId, id) {
  return db.one(`SELECT a.*, p.first_name, p.last_name, p.birth_year, p.gender, p.education
    FROM assignments a LEFT JOIN patients p ON p.id = a.patient_id AND p.center_id = a.center_id
    WHERE a.id = ? AND a.center_id = ?`, [id, centerId]);
}

async function getReport(centerId, assignmentId) {
  const r = await db.one('SELECT * FROM reports WHERE assignment_id = ? AND center_id = ?', [assignmentId, centerId]);
  if (!r) return null;
  return { ...r, data: JSON.parse(r.data_json) };
}

async function lockReport({ user, assignmentId, ip }) {
  const r = await db.query(`UPDATE reports SET locked_by = ?, locked_at = NOW()
    WHERE assignment_id = ? AND center_id = ? AND locked_at IS NULL`, [user.id, assignmentId, user.center_id]);
  if (r.affectedRows) await audit(user.center_id, user.id, 'report.lock', `assignment:${assignmentId}`, ip);
  return r.affectedRows > 0;
}

async function listPatients(centerId, limit = 300) {
  return db.query(`SELECT p.id, p.first_name, p.last_name, p.birth_year, p.gender, p.created_at,
      (SELECT a.id FROM assignments a WHERE a.patient_id = p.id ORDER BY a.id DESC LIMIT 1) AS last_assignment_id,
      (SELECT MAX(a.completed_at) FROM assignments a WHERE a.patient_id = p.id) AS last_completed_at
    FROM patients p WHERE p.center_id = ? ORDER BY p.id DESC LIMIT ?`, [centerId, Number(limit)]);
}

async function createCenterWithOwner({ name, phone, address, ownerName, ownerEmail, ownerPasswordHash }) {
  return db.tx(async (t) => {
    const c = await t.query('INSERT INTO centers (name, phone, address) VALUES (?,?,?)', [name, phone || null, address || null]);
    await t.query(`INSERT INTO users (center_id, role, email, password_hash, full_name) VALUES (?, 'center_owner', ?, ?, ?)`,
      [c.insertId, ownerEmail, ownerPasswordHash, ownerName]);
    return c.insertId;
  });
}

const CENTER_ROLES = ['center_owner', 'secretary', 'clinician'];

async function createUser({ centerId, role, email, passwordHash, fullName }) {
  if (!CENTER_ROLES.includes(role)) throw appErr('نقش نامعتبر است.');
  const exists = await db.one('SELECT id FROM users WHERE email = ?', [email]);
  if (exists) throw appErr('این ایمیل قبلاً ثبت شده است.');
  const r = await db.query('INSERT INTO users (center_id, role, email, password_hash, full_name) VALUES (?,?,?,?,?)',
    [centerId, role, email, passwordHash, fullName]);
  return r.insertId;
}

async function listUsers(centerId) {
  return db.query('SELECT id, role, email, full_name, active, last_login_at FROM users WHERE center_id = ? ORDER BY id', [centerId]);
}

/** Activates or deactivates a center user. An owner cannot deactivate themselves. */
async function setUserActive({ actor, targetId, active }) {
  if (Number(targetId) === actor.id) throw appErr('نمی‌توانید حساب خودتان را غیرفعال کنید.');
  const target = await db.one('SELECT id, role FROM users WHERE id = ? AND center_id = ?', [targetId, actor.center_id]);
  if (!target) throw appErr('کاربر پیدا نشد.', 404);
  await db.query('UPDATE users SET active = ? WHERE id = ?', [active ? 1 : 0, target.id]);
  if (!active) await db.query('DELETE FROM sessions WHERE user_id = ?', [target.id]);
  return target.id;
}

module.exports = {
  appErr, createAssignment, cancelAssignment, assignmentToken, listAssignments, getAssignment, getReport, lockReport,
  listPatients, createCenterWithOwner, createUser, listUsers, setUserActive, STATUS_FA, TOKEN_HOURS, CENTER_ROLES,
};
