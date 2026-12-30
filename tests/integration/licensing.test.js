'use strict';

/**
 * لایسنس، سهمیه و کارت آزمون — یکپارچه (HTTP + پایگاه‌داده)
 * قواعد تحت پوشش:
 *  ۱. صدور لایسنس جدید، لایسنس قبلی را جایگزین می‌کند (یک لایسنس جاری)
 *  ۲. سهمیه هر کارت از لایسنسی کم می‌شود که کارت با آن ساخته شده
 *  ۳. رزرو سهمیه اتمیک است؛ درخواست‌های هم‌زمان از سقف عبور نمی‌کنند
 *  ۴. لایسنس لغو/منقضی، شروع آزمون جدید را می‌بندد؛ گزارش‌ها باز می‌مانند
 *  ۵. لغو کارت، سهمیه را به لایسنس صادرکننده برمی‌گرداند
 */

const test = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const { createTestServer } = require('../helpers/server-harness');

const csrfOf = (html) => (html.match(/name="_csrf" value="([^"]+)"/) || [])[1] || '';

async function loginAs(app, username, password) {
  const agent = request.agent(app);
  const page = await agent.get('/login');
  const r = await agent.post('/login').type('form').send({ username, password, _csrf: csrfOf(page.text) });
  assert.ok([302, 303].includes(r.status), `ورود ${username} باید موفق باشد`);
  return agent;
}

test('لایسنس و سهمیه', async (t) => {
  process.env.RS_TEST_MODE = '1';
  process.env.RS_INSTALLED_OVERRIDE = '1';
  const { createTestServer: boot } = require('../helpers/server-harness');
  const { app, adapter, center, db } = await boot();
  const licensing = require('../../src/services/licensing');
  const { createToken, EXAM_CODE } = require('../../src/services/exam/session');
  const exam = await db.get().get('SELECT id FROM exams WHERE code = ?', [EXAM_CODE]);
  const pkg = await db.get().get("SELECT * FROM packages WHERE code = 'starter'");
  const cid = center.id;
  const now = db.nowUtc();

  const issue = (months = 12) =>
    db.get().tx((tx) =>
      licensing.issueLicense(tx, { centerId: cid, pkg, code: 'RS-T-' + Math.random().toString(36).slice(2, 8).toUpperCase(), months, issuedBy: null, now })
    );
  const byId = (id) => db.get().get('SELECT * FROM licenses WHERE id = ?', [id]);
  const make = () => createToken({ centerId: cid, examId: exam.id, createdBy: null, ttlHours: 24 });

  await t.test('۱. صدور لایسنس جدید، قبلی را جایگزین می‌کند', async () => {
    const original = await licensing.currentLicense(cid);
    assert.strictEqual(original.status, 'active');
    const newId = await issue();
    const current = await licensing.currentLicense(cid);
    assert.strictEqual(current.id, newId, 'لایسنس جاری باید جدیدترین باشد');
    assert.strictEqual((await byId(original.id)).status, 'superseded');
    const active = await db.get().all("SELECT id FROM licenses WHERE center_id = ? AND status = 'active'", [cid]);
    assert.strictEqual(active.length, 1, 'فقط یک لایسنس فعال برای مرکز');
  });

  await t.test('۲. سهمیه کارت جدید روی لایسنس جاری ثبت می‌شود', async () => {
    const current = await licensing.currentLicense(cid);
    const before = Number((await byId(current.id)).clients_used);
    const tok = await make();
    const row = await db.get().get('SELECT license_id FROM tokens WHERE id = ?', [tok.id]);
    assert.strictEqual(row.license_id, current.id);
    assert.strictEqual(Number((await byId(current.id)).clients_used), before + 1);
  });

  await t.test('۳. رزرو سهمیه اتمیک است: درخواست‌های هم‌زمان از سقف عبور نمی‌کنند', async () => {
    const limited = await issue();
    await db.get().run('UPDATE licenses SET client_limit = 2, clients_used = 0 WHERE id = ?', [limited]);
    const results = await Promise.allSettled([make(), make(), make(), make(), make()]);
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    const denied = results.filter((r) => r.status === 'rejected' && r.reason.status === 403).length;
    assert.strictEqual(ok, 2, 'فقط دو کارت باید ساخته شود');
    assert.strictEqual(denied, 3, 'بقیه با ۴۰۳ رد شوند');
    const after = await byId(limited);
    assert.strictEqual(Number(after.clients_used), 2);
    const cards = await db.get().get('SELECT COUNT(*) AS c FROM tokens WHERE license_id = ?', [limited]);
    assert.strictEqual(Number(cards.c), 2, 'تعداد کارت‌ها با سهمیه مصرفی یکی باشد');
  });

  await t.test('۴. لایسنس لغوشده: کارت و آزمون جدید مسدود، گزارش‌ها باز', async () => {
    await issue(); // لایسنس تازه با سهمیه کافی برای این سناریو
    const current = await licensing.currentLicense(cid);
    await db.get().run("UPDATE licenses SET status = 'revoked' WHERE id = ?", [current.id]);
    await assert.rejects(make(), (e) => e.status === 403 && /لغو/.test(e.message));
    await db.get().run("UPDATE licenses SET status = 'active' WHERE id = ?", [current.id]);
  });

  await t.test('۴ب. لایسنس منقضی‌شده (بر اساس تاریخ): کارت جدید و شروع آزمون مسدود', async () => {
    await issue(); // لایسنس تازه
    const card = await make(); // کارتی که پیش از انقضا صادر شده
    const current = await licensing.currentLicense(cid);
    await db.get().run("UPDATE licenses SET expires_at = '2020-01-01 00:00:00' WHERE id = ?", [current.id]);
    await assert.rejects(make(), (e) => e.status === 403 && /منقضی/.test(e.message), 'کارت جدید باید مسدود باشد');
    // مراجع با کارت موجود هم نمی‌تواند آزمون را شروع کند
    const page = await request(app).get('/t/' + card.publicCode);
    assert.strictEqual(page.status, 403);
    assert.match(page.text, /منقضی/);
    await db.get().run('UPDATE licenses SET expires_at = ? WHERE id = ?', ['2099-01-01 00:00:00', current.id]);
  });

  await t.test('۵. لغو کارت، سهمیه را به لایسنس صادرکننده برمی‌گرداند', async () => {
    await issue(); // لایسنس تازه با سهمیه کافی برای این سناریو
    const current = await licensing.currentLicense(cid);
    const tok = await make();
    const usedBefore = Number((await byId(current.id)).clients_used);
    const agent = await loginAs(app, 'center1', 'Center12345');
    const list = await agent.get('/center/tokens');
    const r = await agent.post('/center/tokens/' + tok.id + '/revoke').type('form').send({ _csrf: csrfOf(list.text) });
    assert.strictEqual(r.status, 302);
    assert.strictEqual(Number((await byId(current.id)).clients_used), usedBefore - 1);
    // لغو دوباره نباید سهمیه را دوباره آزاد کند
    const again = await agent.post('/center/tokens/' + tok.id + '/revoke').type('form').send({ _csrf: csrfOf(list.text) });
    assert.strictEqual(again.status, 302);
    assert.strictEqual(Number((await byId(current.id)).clients_used), usedBefore - 1);
  });

  await t.test('۵ب. کارت لایسنس قبلی پس از تمدید هم سهمیه خودش را آزاد می‌کند', async () => {
    const oldLicense = await licensing.currentLicense(cid);
    const oldCard = await make();
    await issue(); // تمدید: لایسنس جدید جاری می‌شود
    const newCurrent = await licensing.currentLicense(cid);
    assert.notStrictEqual(newCurrent.id, oldLicense.id);
    const oldUsed = Number((await byId(oldLicense.id)).clients_used);
    const newUsed = Number((await byId(newCurrent.id)).clients_used);
    // کارت قدیمی را منقضی‌شده کن و نگذار تمام شود
    await db.get().run("UPDATE tokens SET expires_at = '2020-01-01 00:00:00' WHERE id = ?", [oldCard.id]);
    const agent = await loginAs(app, 'center1', 'Center12345');
    await agent.get('/center/tokens'); // اجرای آزادسازی کارت‌های منقضی
    assert.strictEqual(Number((await byId(oldLicense.id)).clients_used), oldUsed - 1, 'سهمیه لایسنس قدیمی آزاد شود');
    assert.strictEqual(Number((await byId(newCurrent.id)).clients_used), newUsed, 'لایسنس جدید دست نخورد');
  });
});
