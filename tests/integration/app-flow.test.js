'use strict';
/**
 * تست یکپارچه: ویزارد نصب → ورود مدیر → مرکز → مراجع → QR → ثبت‌نام و رضایت → آزمون کامل → گزارش → جداسازی مراکز.
 * نیازمند MySQL/MariaDB واقعی: TEST_DB_NAME (شامل «test»)، TEST_DB_USER، TEST_DB_PASSWORD، TEST_DB_HOST، TEST_DB_PORT.
 * بدون این متغیرها تست‌ها به‌صورت skip اجرا می‌شوند.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const { testDbConfig } = require('../helpers/env');
const { Client } = require('../helpers/http');

const db = testDbConfig();
const SKIP = db ? false : 'TEST_DB_NAME تنظیم نشده است (تست یکپارچه با MySQL اجرا نمی‌شود)';

let server;
let base;
let shutdown;

async function dropAllTables(cfg) {
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password, database: cfg.database, multipleStatements: false });
  try {
    const [rows] = await conn.query('SHOW TABLES');
    if (rows.length) {
      await conn.query('SET FOREIGN_KEY_CHECKS = 0');
      for (const r of rows) await conn.query(`DROP TABLE IF EXISTS \`${Object.values(r)[0]}\``);
      await conn.query('SET FOREIGN_KEY_CHECKS = 1');
    }
  } finally {
    await conn.end();
  }
}

test.before(async () => {
  if (SKIP) return;
  // تنظیمات باید قبل از require برنامه تعیین شوند: storage موقت و بدون .env.
  process.env.XSES_STORAGE = fs.mkdtempSync(path.join(os.tmpdir(), 'xses-it-'));
  process.env.NO_LISTEN = '1';
  process.env.NODE_ENV = 'test';
  delete process.env.DB_HOST;
  delete process.env.DB_USER;
  delete process.env.DB_PASSWORD;
  delete process.env.DB_NAME;
  delete process.env.DB_PORT;
  await dropAllTables(db);
  const { root } = require('../../app');
  server = http.createServer(root);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  shutdown = require('../../app').shutdown;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (shutdown) await shutdown();
});

test('ویزارد نصب: قبل از نصب هدایت به /install و سپس تنظیمات، جداول و مدیر ساخته می‌شود', { skip: SKIP }, async () => {
  const c = new Client(base);
  const page = await c.get('/');
  assert.equal(page.status, 302);
  assert.equal(page.location, '/install');

  // نخستین GET /install توکن نصب را می‌سازد.
  const ins = await c.get('/install');
  assert.equal(ins.status, 200);
  const token = fs.readFileSync(path.join(process.env.XSES_STORAGE, 'install-token.txt'), 'utf8').trim();

  const dbStep = await c.post('/install/db', {
    form: { token, host: db.host, port: String(db.port), database: db.database, user: db.user, password: db.password, app_url: base },
  });
  assert.equal(dbStep.status, 302);
  assert.equal(dbStep.location, '/install', 'مرحله‌ی دیتابیس باید بدون خطا برگردد');

  const cfg = JSON.parse(fs.readFileSync(path.join(process.env.XSES_STORAGE, 'config.json'), 'utf8'));
  assert.equal(cfg.db.database, db.database);
  assert.ok(cfg.sessionSecret.length >= 32);
  assert.ok(!fs.existsSync(path.join(__dirname, '..', '..', '.env')), 'نصب نباید .env بنویسد');

  const adm = await c.post('/install/admin', {
    form: { token, name: 'مدیر کل', email: 'admin@example.com', password: 'StrongPass123', password_confirm: 'StrongPass123', site_name: 'تست' },
  });
  assert.equal(adm.status, 200, 'صفحه‌ی پایان نصب رندر می‌شود');
  assert.ok(fs.existsSync(path.join(process.env.XSES_STORAGE, 'installed.lock')));
  assert.ok(!fs.existsSync(path.join(process.env.XSES_STORAGE, 'install-token.txt')), 'توکن نصب پس از نصب حذف شود');

  const after = await c.get('/');
  assert.equal(after.status, 302);
  assert.equal(after.location, '/login', 'پس از نصب اپ اصلی فعال است');
});

test('گردش کامل آزمون و جداسازی مراکز', { skip: SKIP }, async () => {
  const admin = new Client(base);
  let tok = await admin.csrf('/login');
  let r = await admin.post('/login', { form: { _csrf: tok, email: 'admin@example.com', password: 'StrongPass123' } });
  assert.equal(r.location, '/');

  tok = await admin.csrf('/admin/centers');
  r = await admin.post('/admin/centers', {
    form: { _csrf: tok, name: 'مرکز یک', phone: '021', address: 'تهران', package_id: '1', owner_name: 'مدیر یک', owner_email: 'owner1@example.com', owner_password: 'OwnerPass123' },
  });
  assert.match(r.location, /^\/admin\/centers\/\d+$/);

  const owner = new Client(base);
  tok = await owner.csrf('/login');
  r = await owner.post('/login', { form: { _csrf: tok, email: 'owner1@example.com', password: 'OwnerPass123' } });
  assert.equal(r.location, '/');

  tok = await owner.csrf('/center/clients');
  r = await owner.post('/center/clients', { form: { _csrf: tok, first_name: 'علی', last_name: 'رضایی' } });
  const clientId = r.location.match(/clients\/(\d+)/)[1];

  tok = await owner.csrf(`/center/clients/${clientId}`);
  r = await owner.post(`/center/clients/${clientId}/assignments`, { form: { _csrf: tok, test_code: 'neo-300' } });
  const assignmentId = r.location.match(/assignments\/(\d+)\/qr/)[1];

  const qr = await owner.get(`/center/assignments/${assignmentId}/qr`);
  assert.equal(qr.status, 200);
  assert.match(qr.text, /data:image\/png;base64/);
  const token = qr.text.match(/\/t\/([A-Za-z0-9_-]{20,100})/)[1];

  const person = new Client(base);
  r = await person.get(`/t/${token}`);
  assert.equal(r.location, `/t/${token}/register`);
  tok = await person.csrf(`/t/${token}/register`);
  r = await person.post(`/t/${token}/register`, {
    form: { _csrf: tok, first_name: 'علی', last_name: 'رضایی', phone: '0912', email: '', birth_date: '1990-05-01', gender: 'male', consent: 'yes' },
  });
  assert.equal(r.location, `/t/${token}/instructions`);

  tok = await person.csrf(`/t/${token}/instructions`);
  r = await person.post(`/t/${token}/start`, { form: { _csrf: tok, q0: '5', q1: '1' } });
  assert.equal(r.location, `/t/${token}/test`);

  const page = await person.get(`/t/${token}/test`);
  const nonce = page.text.match(/data-nonce="([^"]+)"/)[1];
  const hdr = { 'x-nonce': nonce };

  // پاسخ‌های بدون nonce یا آیتم خارج از ترتیب رد می‌شوند.
  const noNonce = await person.post(`/t/${token}/api/answer`, { json: { itemId: 'N1-01', value: 3 } });
  assert.equal(noNonce.status, 409);

  let answered = 0;
  let done = false;
  while (answered < 400 && !done) {
    const next = await person.get(`/t/${token}/api/next`, { headers: hdr });
    assert.equal(next.status, 200, next.text);
    const body = next.json();
    if (body.done) { done = true; break; }
    assert.ok(body.item && body.item.id && body.item.text, 'آیتم فارسی باید ارسال شود');
    const ans = await person.post(`/t/${token}/api/answer`, { json: { itemId: body.item.id, value: 1 + ((answered * 7) % 5) }, headers: hdr });
    assert.equal(ans.status, 200, ans.text);
    answered++;
    if (ans.json().done) done = true;
  }
  assert.ok(done, 'آزمون باید کامل شود');
  assert.ok(answered >= 100 && answered <= 300, `تعداد پاسخ‌ها: ${answered}`);

  // آزمون تکمیل‌شده دیگر قابل ادامه نیست.
  const again = await person.get(`/t/${token}/api/next`, { headers: hdr });
  assert.equal(again.status, 409);

  const detail = await owner.get(`/center/clients/${clientId}`);
  const sid = detail.text.match(/center\/results\/(\d+)/)[1];
  const report = await owner.get(`/center/results/${sid}`);
  assert.equal(report.status, 200);
  assert.ok(!/undefined|NaN/.test(report.text), 'گزارش نباید undefined/NaN داشته باشد');
  assert.ok(report.text.includes('IPIP') || report.text.includes('NEO'));
  assert.ok(!/onclick=|javascript:/i.test(report.text), 'بدون handler درون‌خطی (CSP)');

  // جداسازی مراکز
  tok = await admin.csrf('/admin/centers');
  r = await admin.post('/admin/centers', {
    form: { _csrf: tok, name: 'مرکز دو', phone: '031', address: 'اصفهان', package_id: '1', owner_name: 'مدیر دو', owner_email: 'owner2@example.com', owner_password: 'OwnerPass123' },
  });
  assert.match(r.location, /^\/admin\/centers\/\d+$/);
  const other = new Client(base);
  tok = await other.csrf('/login');
  await other.post('/login', { form: { _csrf: tok, email: 'owner2@example.com', password: 'OwnerPass123' } });
  assert.equal((await other.get(`/center/clients/${clientId}`)).status, 404, 'مراجع مرکز دیگر نباید دیده شود');
  assert.equal((await other.get(`/center/assignments/${assignmentId}/qr`)).status, 404);
  assert.equal((await other.get(`/center/results/${sid}`)).status, 404);
  assert.ok(!(await other.get('/center/clients')).text.includes('علی'), 'فهرست مراجعین جداسازی شود');
});

test('امنیت: بدون ورود به /center هدایت می‌شود؛ CSRF نامعتبر رد می‌شود؛ مسیر ناشناس 404', { skip: SKIP }, async () => {
  const anon = new Client(base);
  assert.equal((await anon.get('/center')).location, '/login');
  const bad = await anon.post('/login', { form: { _csrf: 'nope', email: 'x@example.com', password: 'x' } });
  assert.equal(bad.status, 403);
  assert.equal((await anon.get('/no-such-page')).status, 404);
  const wrong = await anon.csrf('/login').then((t) => anon.post('/login', { form: { _csrf: t, email: 'admin@example.com', password: 'wrong-password' } }));
  assert.equal(wrong.status, 401);
});
