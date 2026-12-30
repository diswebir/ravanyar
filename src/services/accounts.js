'use strict';
/**
 * بسته‌ها، مراکز و کاربران.
 * هر تابعی که داده‌ی یک مرکز را لمس می‌کند، centerId را صریح می‌گیرد.
 */
const bcrypt = require('bcryptjs');
const db = require('../db');
const security = require('../security');
const { parseCodes, CATALOG } = require('./assessments');

const STAFF_ROLES = ['manager', 'secretary', 'specialist'];
const ROLE_LABEL = { admin: 'مدیر سامانه', manager: 'مدیر مرکز', secretary: 'منشی', specialist: 'متخصص' };

class DomainError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
    this.expose = true;
  }
}

/* ---------- بسته‌ها ---------- */

function normalizePackageInput(input) {
  const name = security.clean(input.name, 120);
  const max = Math.floor(Number(security.normalizeDigits(input.maxParticipants)));
  const codes = (Array.isArray(input.assessments) ? input.assessments : [input.assessments])
    .filter(Boolean)
    .map(String)
    .filter((c) => CATALOG[c]);
  if (!name) throw new DomainError('نام بسته الزامی است.');
  if (!Number.isInteger(max) || max < 1 || max > 1000000) throw new DomainError('سقف مراجعین باید عددی بین ۱ و ۱٬۰۰۰٬۰۰۰ باشد.');
  if (!codes.length) throw new DomainError('حداقل یک آزمون باید به بسته اضافه شود.');
  return { name, max, assessments: [...new Set(codes)].join(',') };
}

async function listPackages() {
  const rows = await db.query(
    `SELECT p.*, (SELECT COUNT(*) FROM centers c WHERE c.package_id = p.id) AS centers_count
     FROM packages p ORDER BY p.id`,
  );
  return rows.map((r) => ({ ...r, assessmentList: parseCodes(r.assessments) }));
}

async function getPackage(id) {
  const row = await db.one('SELECT * FROM packages WHERE id = ?', [id]);
  return row ? { ...row, assessmentList: parseCodes(row.assessments) } : null;
}

async function createPackage(input) {
  const data = normalizePackageInput(input);
  const result = await db.query(
    'INSERT INTO packages (name, max_participants, assessments, is_active, created_at) VALUES (?, ?, ?, 1, ?)',
    [data.name, data.max, data.assessments, new Date()],
  );
  return result.insertId;
}

async function updatePackage(id, input) {
  const data = normalizePackageInput(input);
  const active = input.isActive ? 1 : 0;
  await db.query(
    'UPDATE packages SET name = ?, max_participants = ?, assessments = ?, is_active = ? WHERE id = ?',
    [data.name, data.max, data.assessments, active, id],
  );
}

/* ---------- مراکز ---------- */

async function listCenters() {
  return db.query(
    `SELECT c.id, c.name, c.status, c.created_at, p.name AS package_name, p.max_participants,
       (SELECT COUNT(*) FROM participants x WHERE x.center_id = c.id) AS participants,
       (SELECT COUNT(*) FROM invites i WHERE i.center_id = c.id AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > ?) AS open_invites
     FROM centers c JOIN packages p ON p.id = c.package_id
     ORDER BY c.id DESC`,
    [new Date()],
  );
}

async function getCenter(centerId) {
  return db.one(
    `SELECT c.*, p.name AS package_name, p.max_participants, p.assessments
     FROM centers c JOIN packages p ON p.id = c.package_id WHERE c.id = ?`,
    [centerId],
  );
}

/** میزان استفاده‌ی مرکز از سقف بسته؛ دعوت‌های باز هم جای خالی رزرو می‌کنند */
async function centerUsage(centerId) {
  const row = await db.one(
    `SELECT
       (SELECT COUNT(*) FROM participants WHERE center_id = ?) AS participants,
       (SELECT COUNT(*) FROM invites WHERE center_id = ? AND used_at IS NULL AND revoked_at IS NULL AND expires_at > ?) AS open_invites`,
    [centerId, centerId, new Date()],
  );
  return { participants: Number(row.participants), openInvites: Number(row.open_invites) };
}

async function createCenter(input) {
  const name = security.clean(input.name, 190);
  const managerName = security.clean(input.managerName, 160);
  const email = security.clean(input.managerEmail, 190).toLowerCase();
  const password = String(input.managerPassword || '');
  const packageId = Number(input.packageId);
  if (!name) throw new DomainError('نام مرکز الزامی است.');
  if (!managerName) throw new DomainError('نام مدیر مرکز الزامی است.');
  if (!security.isEmail(email)) throw new DomainError('ایمیل مدیر معتبر نیست.');
  const pwProblem = security.passwordProblem(password, email);
  if (pwProblem) throw new DomainError(pwProblem);
  const pkg = await getPackage(packageId);
  if (!pkg || !pkg.is_active) throw new DomainError('بسته‌ی انتخابی معتبر یا فعال نیست.');
  if (await db.one('SELECT id FROM users WHERE email = ?', [email])) {
    throw new DomainError('این ایمیل قبلاً ثبت شده است.');
  }
  const hash = await bcrypt.hash(password, 12);
  return db.withTransaction(async (tx) => {
    const now = new Date();
    const center = await tx.query('INSERT INTO centers (name, package_id, status, created_at) VALUES (?, ?, ?, ?)', [name, packageId, 'active', now]);
    const centerId = center.insertId;
    const user = await tx.query(
      'INSERT INTO users (center_id, email, full_name, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
      [centerId, email, managerName, hash, 'manager', now],
    );
    return { centerId, userId: user.insertId };
  });
}

async function updateCenter(centerId, { packageId, status }) {
  const pkg = await getPackage(Number(packageId));
  if (!pkg) throw new DomainError('بسته‌ی انتخابی معتبر نیست.');
  const safeStatus = status === 'suspended' ? 'suspended' : 'active';
  await db.query('UPDATE centers SET package_id = ?, status = ? WHERE id = ?', [pkg.id, safeStatus, centerId]);
}

/* ---------- کاربران ---------- */

async function findUserByEmail(email) {
  return db.one('SELECT * FROM users WHERE email = ?', [String(email || '').toLowerCase()]);
}

async function findUserById(id) {
  return db.one(
    `SELECT u.id, u.center_id, u.email, u.full_name, u.role, u.is_active, c.status AS center_status, c.name AS center_name
     FROM users u LEFT JOIN centers c ON c.id = u.center_id WHERE u.id = ?`,
    [id],
  );
}

async function listCenterUsers(centerId) {
  return db.query(
    'SELECT id, email, full_name, role, is_active, last_login_at, created_at FROM users WHERE center_id = ? ORDER BY id',
    [centerId],
  );
}

async function createStaff(centerId, input) {
  const role = STAFF_ROLES.includes(input.role) ? input.role : null;
  const fullName = security.clean(input.fullName, 160);
  const email = security.clean(input.email, 190).toLowerCase();
  if (!role) throw new DomainError('نقش انتخاب‌شده معتبر نیست.');
  if (!fullName) throw new DomainError('نام کاربر الزامی است.');
  if (!security.isEmail(email)) throw new DomainError('ایمیل معتبر نیست.');
  const pwProblem = security.passwordProblem(String(input.password || ''), email);
  if (pwProblem) throw new DomainError(pwProblem);
  if (await findUserByEmail(email)) throw new DomainError('این ایمیل قبلاً ثبت شده است.');
  const hash = await bcrypt.hash(String(input.password), 12);
  const result = await db.query(
    'INSERT INTO users (center_id, email, full_name, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
    [centerId, email, fullName, hash, role, new Date()],
  );
  return result.insertId;
}

async function setStaffActive(centerId, userId, active) {
  // شرط center_id مانع دستکاری کاربران مراکز دیگر است
  await db.query('UPDATE users SET is_active = ? WHERE id = ? AND center_id = ?', [active ? 1 : 0, userId, centerId]);
}

async function resetStaffPassword(centerId, userId, password) {
  const user = await db.one('SELECT email FROM users WHERE id = ? AND center_id = ?', [userId, centerId]);
  if (!user) throw new DomainError('کاربر پیدا نشد.', 404);
  const problem = security.passwordProblem(String(password || ''), user.email);
  if (problem) throw new DomainError(problem);
  const hash = await bcrypt.hash(String(password), 12);
  await db.query('UPDATE users SET password_hash = ? WHERE id = ? AND center_id = ?', [hash, userId, centerId]);
}

async function changeOwnPassword(userId, current, next) {
  const user = await db.one('SELECT * FROM users WHERE id = ?', [userId]);
  if (!user) throw new DomainError('کاربر پیدا نشد.', 404);
  const ok = await bcrypt.compare(String(current || ''), user.password_hash);
  if (!ok) throw new DomainError('رمز فعلی درست نیست.');
  const problem = security.passwordProblem(String(next || ''), user.email);
  if (problem) throw new DomainError(problem);
  const hash = await bcrypt.hash(String(next), 12);
  await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [hash, userId]);
}

module.exports = {
  DomainError,
  ROLE_LABEL,
  STAFF_ROLES,
  normalizePackageInput,
  listPackages,
  getPackage,
  createPackage,
  updatePackage,
  listCenters,
  getCenter,
  centerUsage,
  createCenter,
  updateCenter,
  findUserByEmail,
  findUserById,
  listCenterUsers,
  createStaff,
  setStaffActive,
  resetStaffPassword,
  changeOwnPassword,
};
