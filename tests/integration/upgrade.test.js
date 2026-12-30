'use strict';

/**
 * ارتقای اسکیمای نسخه قبل (1.0.0) به نسخه فعلی
 * پایگاه داده واقعی قدیمی ساخته می‌شود (از فایل اسکیمای 1.0.0) و داده‌های نمونه
 * درج می‌شود؛ سپس upgradeSchema اجرا و نتیجه بررسی می‌شود.
 */

const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const { makeTestDb } = require('../helpers/maria');
const { runMigrations } = require('../../tools/installer-lib');
const { upgradeSchema, LEGACY_ACCOUNT_COLUMNS } = require('../../src/db/upgrade');
const dbModule = require('../../src/db');
const licensing = require('../../src/services/licensing');

const LEGACY_SCHEMA = path.join(__dirname, '..', 'fixtures', 'legacy-1.0.0-schema.sql');
const NOW = '2026-12-01 10:00:00';
const FUTURE = '2099-01-01 00:00:00';

async function seedLegacy(db) {
  await runMigrations(db, LEGACY_SCHEMA);
  // مرکز ۱: لایسنس جاری در accounts (OLD-A) و یک لایسنس قدیمی‌تر که باید superseded شود
  await db.run("INSERT INTO centers (id, name, slug, status, created_at, updated_at) VALUES (1,'مرکز الف','alef','active',?,?)", [NOW, NOW]);
  await db.run("INSERT INTO centers (id, name, slug, status, created_at, updated_at) VALUES (2,'مرکز ب','bet','active',?,?)", [NOW, NOW]);
  await db.run(
    `INSERT INTO accounts (id, role, status, name, username, password_hash, center_id, license_code, license_status,
                           license_expires_at, invoice_limit, invoice_used, created_at, updated_at)
     VALUES (2,'center','active','الف','alef','h',1,'OLD-A','active',?,10,3,?,?)`,
    [FUTURE, NOW, NOW]
  );
  await db.run(
    `INSERT INTO accounts (id, role, status, name, username, password_hash, center_id, license_code, license_status,
                           license_expires_at, invoice_limit, invoice_used, created_at, updated_at)
     VALUES (3,'center','active','ب','bet','h',2,'OLD-B','revoked',?,5,1,?,?)`,
    [FUTURE, NOW, NOW]
  );
  // لایسنس قبلی مرکز ۱ که در accounts نیست (باید superseded شود)
  await db.run(
    `INSERT INTO licenses (id, center_id, code, package_code, package_name, client_limit, clients_used, status, issued_at, created_at, updated_at)
     VALUES (1,1,'OLD-C','starter','بسته شروع',50,5,'active',?,?,?)`,
    [NOW, NOW, NOW]
  );
  const tok = (id, status) =>
    db.run(
      `INSERT INTO tokens (id, center_id, exam_id, public_code, secret_hash, status, expires_at, created_at, updated_at)
       VALUES (?,1,1,?,?,?,?,?,?)`,
      [id, 'PUB' + id, 'a'.repeat(64), status, FUTURE, NOW, NOW]
    );
  await db.run("INSERT INTO exams (id, code, name, status, created_at, updated_at) VALUES (1,'NEO-PIR','NEO-PI-R','active',?,?)", [NOW, NOW]);
  await tok(10, 'open');
  await tok(11, 'claimed');
  await tok(12, 'consumed');
  await tok(13, 'revoked');
}

test('ارتقای نسخه ۱٫۰٫۰ به فعلی: داده لایسنس منتقل و ستون‌های قدیمی حذف می‌شوند', async (t) => {
  const db = await makeTestDb();
  dbModule.setAdapter(db); // سرویس licensing از آداپتور سراسری استفاده می‌کند
  await seedLegacy(db);

  await t.test('قبل از ارتقا: ستون‌های قدیمی وجود دارند و tokens.license_id ندارد', async () => {
    for (const c of LEGACY_ACCOUNT_COLUMNS) {
      assert.strictEqual(Number(await db.scalar(
        'SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', ['accounts', c]
      )), 1, c);
    }
    assert.strictEqual(Number(await db.scalar(
      "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tokens' AND COLUMN_NAME = 'license_id'"
    )), 0);
  });

  const first = await upgradeSchema(db);

  await t.test('اجرای ارتقا تغییر ایجاد کرده و ستون‌های قدیمی حذف شده‌اند', async () => {
    assert.strictEqual(first.changed, true);
    for (const c of LEGACY_ACCOUNT_COLUMNS) {
      assert.strictEqual(Number(await db.scalar(
        'SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', ['accounts', c]
      )), 0, `${c} باید حذف شود`);
    }
  });

  await t.test('لایسنس‌های قدیمی به licenses منتقل شده‌اند و مرکز ۱ فقط یک لایسنس جاری دارد', async () => {
    const a = await db.get("SELECT * FROM licenses WHERE code = 'OLD-A'");
    assert.ok(a, 'OLD-A باید در licenses باشد');
    assert.strictEqual(a.center_id, 1);
    assert.strictEqual(a.status, 'active');
    assert.strictEqual(a.client_limit, 10);
    assert.strictEqual(a.clients_used, 3, 'شمارش از invoice_used منتقل می‌شود');
    const c = await db.get("SELECT status FROM licenses WHERE code = 'OLD-C'");
    assert.strictEqual(c.status, 'superseded', 'لایسنس قبلی باید جایگزین شود');
    const b = await db.get("SELECT status, center_id FROM licenses WHERE code = 'OLD-B'");
    assert.strictEqual(b.status, 'revoked', 'وضعیت لغو حفظ می‌شود');
    assert.strictEqual(b.center_id, 2);
    const cur = await licensing.currentLicense(1);
    assert.strictEqual(cur.code, 'OLD-A', 'لایسنس جاری همان لایسنس accounts است');
  });

  await t.test('کارت‌های سهمیه‌دار به لایسنس جاری وصل می‌شوند؛ کارت‌های آزادشده نه', async () => {
    const lic = await db.get("SELECT id FROM licenses WHERE code = 'OLD-A'");
    for (const id of [10, 11, 12]) {
      const row = await db.get('SELECT license_id FROM tokens WHERE id = ?', [id]);
      assert.strictEqual(Number(row.license_id), Number(lic.id), `کارت ${id}`);
    }
    const revoked = await db.get('SELECT license_id FROM tokens WHERE id = 13');
    assert.strictEqual(revoked.license_id, null);
  });

  await t.test('پس از ارتقا آزادسازی کارت، سهمیه لایسنس صادرکننده را کم می‌کند', async () => {
    const before = await db.get("SELECT clients_used FROM licenses WHERE code = 'OLD-A'");
    await licensing.releaseQuota(db, (await db.get('SELECT license_id FROM tokens WHERE id = 10')).license_id);
    const after = await db.get("SELECT clients_used FROM licenses WHERE code = 'OLD-A'");
    assert.strictEqual(after.clients_used, before.clients_used - 1);
  });

  await t.test('اجرای دوباره ارتقا بی‌اثر است (idempotent)', async () => {
    const again = await upgradeSchema(db);
    assert.strictEqual(again.changed, false);
    const cur = await licensing.currentLicense(1);
    assert.strictEqual(cur.code, 'OLD-A');
  });

  await db.close();
});
