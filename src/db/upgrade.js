'use strict';

/**
 * ارتقای اسکیمای نصب‌های قبلی (idempotent)
 * ---------------------------------------------------------------
 * نسخه‌های قبلی لایسنس را دو جا نگه می‌داشتند: ستون‌های accounts.license_*
 * و جدول licenses. نسخه فعلی فقط جدول licenses را معتبر می‌داند و هر کارت
 * به لایسنس صادرکننده‌اش (tokens.license_id) وصل است.
 *
 * این تابع هنگام راه‌اندازی اجرا می‌شود و:
 *   ۱) لایسنس‌های قدیمی هر مرکز را به جدول licenses منتقل می‌کند (اگر نباشند)،
 *   ۲) در هر مرکز فقط جدیدترین لایسنس را جاری نگه می‌دارد،
 *   ۳) ستون tokens.license_id را می‌سازد و کارت‌های باز را به لایسنس جاری وصل می‌کند،
 *   ۴) ستون‌های قدیمی accounts را حذف می‌کند.
 * اگر وسط کار قطع شود، اجرای دوباره همان نتیجه را می‌دهد.
 */

const LEGACY_ACCOUNT_COLUMNS = ['license_code', 'license_status', 'license_expires_at', 'invoice_limit', 'invoice_used'];
const UPGRADE_VERSION = '1.1.0';

async function columnExists(db, table, column) {
  const n = await db.scalar(
    'SELECT COUNT(*) AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    [table, column]
  );
  return Number(n) > 0;
}

async function indexExists(db, table, index) {
  const n = await db.scalar(
    'SELECT COUNT(*) AS c FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?',
    [table, index]
  );
  return Number(n) > 0;
}

/** مرحله ۱ و ۲: انتقال داده لایسنس قدیمی و یک‌لایسنسه کردن هر مرکز */
async function migrateLegacyLicenses(db, now) {
  const legacy = await db.all(
    `SELECT id, center_id, license_code, license_status, license_expires_at, invoice_limit, invoice_used
       FROM accounts WHERE license_code IS NOT NULL AND center_id IS NOT NULL`
  );
  for (const a of legacy) {
    const existing = await db.get('SELECT id FROM licenses WHERE code = ?', [a.license_code]);
    if (!existing) {
      const status = a.license_status === 'revoked' ? 'revoked' : 'active';
      await db.run(
        `INSERT INTO licenses (center_id, code, package_code, package_name, exam_codes, client_limit, clients_used,
                               status, issued_at, activated_at, expires_at, created_at, updated_at)
         VALUES (?, ?, 'legacy', 'لایسنس منتقل‌شده از نسخه قبل', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          a.center_id,
          a.license_code,
          JSON.stringify(['NEO-PIR']),
          Number(a.invoice_limit) || 0,
          Number(a.invoice_used) || 0,
          status,
          now,
          status === 'active' ? now : null,
          a.license_expires_at || null,
          now,
          now,
        ]
      );
    } else {
      // لایسنس‌های ثبت‌شده در جدول licenses مرجع شمارش هستند؛ فقط مالکیت مرکز را کامل می‌کنیم
      await db.run('UPDATE licenses SET center_id = COALESCE(center_id, ?) WHERE id = ?', [a.center_id, existing.id]);
    }
    // در نسخه قبل license_code همان لایسنس جاری مرکز بود؛ بقیهٔ لایسنس‌های فعال آن مرکز جایگزین می‌شوند
    const current = await db.get('SELECT id FROM licenses WHERE code = ?', [a.license_code]);
    await db.run(
      "UPDATE licenses SET status = 'superseded', updated_at = ? WHERE center_id = ? AND status <> 'superseded' AND id <> ?",
      [now, a.center_id, current.id]
    );
  }

  // وضعیت‌های قدیمی «unused» و «expired» در نسخه جدید معنی ندارند (انقضا بر اساس تاریخ است)
  await db.run("UPDATE licenses SET status = 'active' WHERE status IN ('unused', 'expired')");

  // در هر مرکز فقط جدیدترین لایسنس غیر-superseded جاری می‌ماند
  const multi = await db.all(
    `SELECT center_id FROM licenses WHERE status <> 'superseded' AND center_id IS NOT NULL
     GROUP BY center_id HAVING COUNT(*) > 1`
  );
  for (const { center_id } of multi) {
    const newest = await db.get(
      "SELECT MAX(id) AS id FROM licenses WHERE center_id = ? AND status <> 'superseded'",
      [center_id]
    );
    await db.run(
      "UPDATE licenses SET status = 'superseded', updated_at = ? WHERE center_id = ? AND status <> 'superseded' AND id <> ?",
      [now, center_id, newest.id]
    );
  }
}

/** مرحله ۳: ستون و نمایه tokens.license_id و اتصال کارت‌های باز به لایسنس جاری */
async function ensureTokenLicenseColumn(db) {
  if (!(await columnExists(db, 'tokens', 'license_id'))) {
    await db.exec('ALTER TABLE tokens ADD COLUMN license_id BIGINT UNSIGNED NULL AFTER center_id');
  }
  if (!(await indexExists(db, 'tokens', 'idx_tokens_license'))) {
    await db.exec('ALTER TABLE tokens ADD KEY idx_tokens_license (license_id)');
  }
  // کارت‌های open/claimed/consumed سهمیه نگه می‌دارند (فقط revoke/انقضا آزاد می‌کند).
  // آن‌ها به لایسنس جاری مرکز وصل می‌شوند تا آزادسازی بعدی به لایسنس درست برگردد.
  // کارت‌های expired/revoked قبلاً آزاد شده‌اند و بدون لایسنس می‌مانند.
  await db.run(
    `UPDATE tokens t SET t.license_id = (
       SELECT MAX(l.id) FROM licenses l WHERE l.center_id = t.center_id AND l.status <> 'superseded'
     )
     WHERE t.license_id IS NULL AND t.status IN ('open', 'claimed', 'consumed')`
  );
}

/** مرحله ۴: حذف ستون‌های قدیمی accounts (فقط پس از انتقال داده) */
async function dropLegacyAccountColumns(db) {
  const present = [];
  for (const c of LEGACY_ACCOUNT_COLUMNS) {
    if (await columnExists(db, 'accounts', c)) present.push(c);
  }
  if (!present.length) return false;
  const parts = [];
  if (await indexExists(db, 'accounts', 'uq_accounts_license')) parts.push('DROP INDEX uq_accounts_license');
  for (const c of present) parts.push(`DROP COLUMN ${c}`);
  await db.exec(`ALTER TABLE accounts ${parts.join(', ')}`);
  return true;
}

/**
 * @param {object} db آداپتور دیتابیس (get/exec/run/all/scalar)
 * @returns {Promise<{changed: boolean}>}
 */
async function upgradeSchema(db) {
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const hadLegacy = await columnExists(db, 'accounts', 'license_code');
  const hadTokenColumn = await columnExists(db, 'tokens', 'license_id');
  if (!hadLegacy && hadTokenColumn) return { changed: false };

  // داده‌ها اول منتقل می‌شوند؛ DDL در MySQL/MariaDB تراکنش را خودکار commit می‌کند
  if (hadLegacy) await migrateLegacyLicenses(db, now);
  await ensureTokenLicenseColumn(db);
  if (hadLegacy) await dropLegacyAccountColumns(db);

  try {
    await db.run(
      'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?) ON DUPLICATE KEY UPDATE applied_at = VALUES(applied_at)',
      [UPGRADE_VERSION, now]
    );
  } catch (e) {
    /* جدول نبود؛ ثبت نسخه اختیاری است */
  }
  return { changed: true };
}

module.exports = { upgradeSchema, UPGRADE_VERSION, LEGACY_ACCOUNT_COLUMNS };
