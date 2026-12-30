'use strict';

/**
 * منبع واحد حقیقت برای لایسنس مرکز
 * =====================================================================
 * • هر مرکز در هر لحظه «یک» لایسنس جاری دارد: جدیدترین لایسنسی که جایگزین
 *   نشده (status ≠ superseded). صدور لایسنس جدید، لایسنس قبلی را جایگزین می‌کند.
 * • سهمیه هر کارت از همان لایسنسی کم می‌شود که کارت با آن ساخته شده
 *   (tokens.license_id)؛ بنابراین آزادسازی/لغو همیشه به لایسنس درست برمی‌گردد.
 * • دو قاعده برای مسدود شدن کارت/آزمون جدید: لایسنس revoked، یا منقضی‌شدن
 *   بر اساس تاریخ (expires_at). گزارش‌های قبلی همیشه قابل مشاهده‌اند.
 */

const db = require('../db');
const { ForbiddenError } = require('../lib/http');

/** جمع زدن ماه روی زمان UTC به فرمت MySQL */
function addMonths(utcStr, months) {
  const d = new Date(utcStr.replace(' ', 'T') + 'Z');
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/** جدیدترین لایسنس جاری مرکز (هر وضعیتی جز جایگزین‌شده) */
async function currentLicense(centerId, conn = db.get()) {
  if (!centerId) return null;
  return conn.get(
    "SELECT * FROM licenses WHERE center_id = ? AND status <> 'superseded' ORDER BY id DESC LIMIT 1",
    [centerId]
  );
}

/** پیام مسدودیت لایسنس برای کارت/آزمون جدید؛ اگر مشکلی نیست null برمی‌گرداند */
function licenseProblem(license, now = db.nowUtc()) {
  if (!license) return 'لایسنس فعالی برای این مرکز وجود ندارد.';
  if (license.status === 'revoked') return 'لایسنس این مرکز لغو شده است.';
  if (license.status !== 'active') return 'لایسنس این مرکز فعال نیست.';
  if (license.expires_at && license.expires_at < now) return 'لایسنس این مرکز منقضی شده است.';
  return null;
}

/** آیا لایسنس سقف سهمیه دارد؟ (client_limit = 0 یعنی نامحدود) */
function hasQuotaLimit(license) {
  return Number(license.client_limit) > 0;
}

/**
 * رزرو یک واحد سهمیه به‌صورت اتمیک.
 * شرط «هنوز سهمیه و اعتبار باقی است» داخل همان UPDATE بررسی می‌شود تا دو
 * درخواست هم‌زمان نتوانند از سقف عبور کنند. باید داخل تراکنش فراخوانی شود.
 * @returns {boolean} true اگر رزرو موفق بود
 */
async function reserveQuota(tx, license, now) {
  const r = hasQuotaLimit(license)
    ? await tx.run(
        `UPDATE licenses SET clients_used = clients_used + 1, updated_at = ?
         WHERE id = ? AND status = 'active' AND clients_used < client_limit
           AND (expires_at IS NULL OR expires_at >= ?)`,
        [now, license.id, now]
      )
    : await tx.run(
        `UPDATE licenses SET clients_used = clients_used + 1, updated_at = ?
         WHERE id = ? AND status = 'active' AND (expires_at IS NULL OR expires_at >= ?)`,
        [now, license.id, now]
      );
  return r.affectedRows > 0;
}

/** آزادسازی یک واحد سهمیه روی لایسنسی که کارت با آن ساخته شده */
async function releaseQuota(conn, licenseId, now = db.nowUtc()) {
  if (!licenseId) return;
  await conn.run(
    'UPDATE licenses SET clients_used = GREATEST(0, clients_used - 1), updated_at = ? WHERE id = ?',
    [now, licenseId]
  );
}

/**
 * صدور لایسنس جدید برای یک مرکز (داخل تراکنش).
 * لایسنس‌های قبلی همان مرکز جایگزین می‌شوند تا «یک لایسنس جاری» حفظ شود.
 * @returns {number} id لایسنس جدید
 */
async function issueLicense(tx, { centerId, pkg, code, months, issuedBy, now }) {
  await tx.run(
    "UPDATE licenses SET status = 'superseded', updated_at = ? WHERE center_id = ? AND status <> 'superseded'",
    [now, centerId]
  );
  const r = await tx.run(
    `INSERT INTO licenses (center_id, code, package_code, package_name, exam_codes, client_limit, clients_used, status, issued_by, activated_at, expires_at, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [centerId, code, pkg.code, pkg.name, pkg.exam_codes, pkg.client_limit, 0, 'active', issuedBy, now, addMonths(now, months), now, now]
  );
  return r.insertId;
}

/** بررسی سریع (خارج از تراکنش) برای پیام خطای واضح؛ تضمین اتمیک با reserveQuota است */
function assertCanIssueCard(license, now = db.nowUtc()) {
  const problem = licenseProblem(license, now);
  if (problem) throw new ForbiddenError(problem);
  if (hasQuotaLimit(license) && Number(license.clients_used) >= Number(license.client_limit)) {
    throw new ForbiddenError('سهمیه مراجعین این بسته تکمیل شده است. برای ارتقای بسته با پشتیبانی تماس بگیرید.');
  }
}

module.exports = {
  addMonths,
  currentLicense,
  licenseProblem,
  hasQuotaLimit,
  reserveQuota,
  releaseQuota,
  issueLicense,
  assertCanIssueCard,
};
