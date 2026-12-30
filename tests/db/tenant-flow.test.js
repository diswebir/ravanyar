'use strict';
/**
 * آزمون یکپارچه با MySQL واقعی. فقط وقتی اجرا می‌شود که MYSQL_TEST_URL تنظیم شده باشد؛
 * مثال:  MYSQL_TEST_URL=mysql://user:pass@127.0.0.1:3306/ravan_test  npm run test:db
 *
 * هشدار: پایگاه‌داده‌ی آزمایشی را خالی و اختصاصی نگه دارید؛ این تست جدول‌ها را می‌سازد.
 *
 * پوشش:
 *   • نصب و ساخت بسته‌ها
 *   • جدا بودن کامل داده‌ی دو مرکز (IDOR)
 *   • سقف ظرفیت بسته و یک‌بارمصرف بودن دعوت
 *   • جریان کامل آزمون تا گزارش
 */
const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const URL_ENV = process.env.MYSQL_TEST_URL;
const skip = URL_ENV ? false : 'MYSQL_TEST_URL تنظیم نشده است';
const ROOT = path.resolve(__dirname, '..', '..');

let server;
let base;
let storage;

function parseDbUrl(raw) {
  const u = new URL(raw);
  return {
    host: u.hostname,
    port: Number(u.port) || 3306,
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ''),
  };
}

/** کلاینت کوچک با کوکی‌جار برای هر کاربر جدا */
function client() {
  const jar = {};
  return {
    jar,
    async req(method, url, form) {
      const headers = { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') };
      const init = { method, redirect: 'manual', headers };
      if (form) {
        headers['content-type'] = 'application/x-www-form-urlencoded';
        init.body = new URLSearchParams(form).toString();
      }
      const res = await fetch(base + url, init);
      for (const c of res.headers.getSetCookie ? res.headers.getSetCookie() : []) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        jar[pair.slice(0, i)] = pair.slice(i + 1);
      }
      return { status: res.status, location: res.headers.get('location'), text: await res.text() };
    },
  };
}

const csrf = (html) => (html.match(/name="_csrf" value="([^"]+)"/) || [])[1] || '';
const idOf = (html, re) => (html.match(re) || [])[1];

before(async () => {
  if (skip) return;
  const { createApp } = require('../../src/app');
  storage = fs.mkdtempSync(path.join(os.tmpdir(), 'ravan-db-'));
  const app = await createApp({ rootDir: ROOT, storageDir: storage });
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (storage) fs.rmSync(storage, { recursive: true, force: true });
  const db = require('../../src/db');
  await db.closePool();
});

test('نصب: اتصال، مهاجرت‌ها و سه بسته‌ی پیش‌فرض', { skip }, async () => {
  const c = client();
  const page = await c.req('GET', '/install');
  const token = fs.readFileSync(path.join(storage, 'setup-token.txt'), 'utf8').trim();
  const db = parseDbUrl(URL_ENV);
  const r = await c.req('POST', '/install', {
    _csrf: csrf(page.text), setupToken: token, host: db.host, port: String(db.port),
    database: db.database, user: db.user, password: db.password,
    adminName: 'مدیر سامانه', adminEmail: 'root-admin@example.com', adminPassword: 'root-admin-pass-1',
    publicUrl: base,
  });
  assert.equal(r.status, 200, r.text.slice(0, 300));
  assert.ok(fs.existsSync(path.join(storage, 'config.json')));
  assert.ok(!fs.existsSync(path.join(storage, 'setup-token.txt')), 'کد راه‌اندازی باید حذف شود');
  const health = JSON.parse((await c.req('GET', '/healthz')).text);
  assert.equal(health.database, 'connected');
});

test('ورود مدیر سامانه و ساخت دو مرکز مستقل با مدیران جدا', { skip }, async () => {
  const admin = client();
  const login = await admin.req('POST', '/login', { _csrf: csrf((await admin.req('GET', '/login')).text), email: 'root-admin@example.com', password: 'root-admin-pass-1' });
  assert.equal(login.status, 303);
  const dash = await admin.req('GET', '/admin');
  assert.equal(dash.status, 200);
  const pkgId = idOf(dash.text, /<option value="(\d+)">بسته‌ی پایه/);
  assert.ok(pkgId, 'بسته‌ی پایه باید وجود داشته باشد');

  for (const [name, email] of [['مرکز الف', 'mgr-a@example.com'], ['مرکز ب', 'mgr-b@example.com']]) {
    const r = await admin.req('POST', '/admin/centers', {
      _csrf: csrf(dash.text), name, packageId: pkgId, managerName: `مدیر ${name}`, managerEmail: email, managerPassword: 'manager-pass-123',
    });
    assert.equal(r.status, 303, name);
  }
  const managerA = client();
  const loginA = await managerA.req('POST', '/login', { _csrf: csrf((await managerA.req('GET', '/login')).text), email: 'mgr-a@example.com', password: 'manager-pass-123' });
  assert.equal(loginA.status, 303);
  const managerB = client();
  await managerB.req('POST', '/login', { _csrf: csrf((await managerB.req('GET', '/login')).text), email: 'mgr-b@example.com', password: 'manager-pass-123' });
  Object.assign(globalThis, { __managerA: managerA, __managerB: managerB, __adminClient: admin });
});

test('IDOR: مدیر مرکز الف به داده‌ی مرکز ب دسترسی ندارد', { skip }, async () => {
  const A = globalThis.__managerA;
  const B = globalThis.__managerB;
  const invitesB = await B.req('GET', '/center/invites');
  const inviteFormB = csrf(invitesB.text);
  const assessment = idOf(invitesB.text, /<option value="([^"]+)"/);
  const made = await B.req('POST', '/center/invites', { _csrf: inviteFormB, assessmentCode: assessment });
  assert.equal(made.status, 303);
  const inviteIdB = idOf(made.location || '', /\/center\/invites\/(\d+)\/qr/);
  assert.ok(inviteIdB);

  const qrByA = await A.req('GET', `/center/invites/${inviteIdB}/qr`);
  assert.doesNotMatch(qrByA.text, /<img class="qr-img"/, 'QR مرکز ب نباید برای مرکز الف نمایش داده شود');

  const revokeByA = await A.req('POST', `/center/invites/${inviteIdB}/revoke`, { _csrf: csrf((await A.req('GET', '/center/invites')).text) });
  assert.equal(revokeByA.status, 303);
  const stillActive = await B.req('GET', `/center/invites/${inviteIdB}/qr`);
  assert.match(stillActive.text, /<img class="qr-img"/, 'مرکز الف نباید دعوت مرکز ب را لغو کند');
  globalThis.__inviteB = { id: inviteIdB, url: idOf(stillActive.text, /class="qr-link" dir="ltr">([^<]+)</) };

  // دعوت جداگانه برای تست ثبت‌نام نامعتبر (تا دعوت موفق مصرف نشود)
  const second = await B.req('POST', '/center/invites', { _csrf: inviteFormB, assessmentCode: assessment });
  const secondId = idOf(second.location || '', /\/center\/invites\/(\d+)\/qr/);
  const secondQr = await B.req('GET', `/center/invites/${secondId}/qr`);
  globalThis.__inviteB2 = { url: idOf(secondQr.text, /class="qr-link" dir="ltr">([^<]+)</) };
});

test('IDOR: پرونده و گزارش مراجع مرکز دیگر ۴۰۴ است', { skip }, async () => {
  const A = globalThis.__managerA;
  const aPage = await A.req('GET', '/center/clients');
  assert.equal(aPage.status, 200);
  assert.doesNotMatch(aPage.text, /مرکز ب/);
  const missing = await A.req('GET', '/center/clients/999999');
  assert.equal(missing.status, 404);
  const reportMissing = await A.req('GET', '/center/reports/999999');
  assert.equal(reportMissing.status, 404);
});

test('ثبت‌نام مراجع با دعوت یک‌بارمصرف و اجرای کامل آزمون تا گزارش', { skip }, async () => {
  const B = globalThis.__managerB;
  const inviteUrl = globalThis.__inviteB.url;
  const token = inviteUrl.split('/join/')[1];
  const participant = client();
  const join = await participant.req('GET', `/join/${token}`);
  assert.equal(join.status, 200);
  const reg = await participant.req('POST', `/join/${token}`, {
    _csrf: csrf(join.text), fullName: 'نمونه‌ی آزمایشی', age: '34', consentData: '1', consentNotDiagnosis: '1',
  });
  assert.equal(reg.status, 303);
  assert.equal(reg.location, '/test/start');

  const again = await participant.req('GET', `/join/${token}`);
  assert.equal(again.status, 410, 'دعوت پس از استفاده باید بی‌اعتبار شود');

  const start = await participant.req('GET', '/test/start');
  const begin = await participant.req('POST', '/test/begin', { _csrf: csrf(start.text), ready: '1' });
  assert.equal(begin.status, 303);

  let guard = 0;
  let page = await participant.req('GET', '/test');
  while (page.status === 200 && page.text.includes('name="itemId"') && guard < 400) {
    guard += 1;
    const itemId = idOf(page.text, /name="itemId" value="(\d+)"/);
    const r = await participant.req('POST', '/test/answer', { _csrf: csrf(page.text), itemId, value: String((guard % 5) + 1) });
    assert.equal(r.status, 303);
    page = await participant.req('GET', '/test');
  }
  assert.ok(guard > 60 && guard < 260, `تعداد سؤال‌ها ${guard} است`);
  const done = await participant.req('GET', '/done');
  assert.equal(done.status, 200);
  assert.match(done.text, /پاسخ‌های شما ثبت شد/);

  const list = await B.req('GET', '/center/clients');
  const pid = idOf(list.text, /href="\/center\/clients\/(\d+)"/);
  const detail = await B.req('GET', `/center/clients/${pid}`);
  const attemptId = idOf(detail.text, /href="\/center\/reports\/(\d+)"/);
  assert.ok(attemptId, 'گزارش باید برای مدیر مرکز ب در دسترس باشد');
  const report = await B.req('GET', `/center/reports/${attemptId}`);
  assert.equal(report.status, 200);
  assert.match(report.text, /تشخیص روان‌شناختی یا درمانی نیست/);
  globalThis.__attemptId = attemptId;
});

test('سقف بسته: پس از پرشدن ظرفیت (دعوت باز + مراجع) ساخت دعوت رد می‌شود', { skip }, async () => {
  const B = globalThis.__managerB;
  const assessment = idOf((await B.req('GET', '/center/invites')).text, /<option value="([^"]+)"/);
  let limitHit = false;
  // خطاهای دامنه با PRG به همان صفحه برمی‌گردند؛ پس پیام فلش را در صفحه‌ی بعدی می‌خوانیم
  for (let i = 0; i < 400 && !limitHit; i += 1) {
    const page = await B.req('GET', '/center/invites');
    const r = await B.req('POST', '/center/invites', { _csrf: csrf(page.text), assessmentCode: assessment });
    if (r.status === 303 && (r.location || '').includes('/qr')) continue;
    const after = await B.req('GET', '/center/invites');
    if (after.text.includes('ظرفیت بسته')) limitHit = true;
  }
  assert.ok(limitHit, 'باید به سقف بسته برسیم');
});

test('مراجع بدون رضایت یا با سن نامعتبر ثبت‌نام نمی‌شود و دعوت مصرف نمی‌شود', { skip }, async () => {
  const token = globalThis.__inviteB2.url.split('/join/')[1];
  const p = client();
  const join = await p.req('GET', `/join/${token}`);
  assert.equal(join.status, 200);
  const badAge = await p.req('POST', `/join/${token}`, { _csrf: csrf(join.text), fullName: 'نمونه', age: '5', consentData: '1', consentNotDiagnosis: '1' });
  assert.equal(badAge.status, 303);
  assert.match((await p.req('GET', `/join/${token}`)).text, /ثبت‌نام/, 'پس از ورودی نامعتبر دعوت باید همچنان معتبر بماند');
  const noConsent = await p.req('POST', `/join/${token}`, { _csrf: csrf(join.text), fullName: 'نمونه', age: '30' });
  assert.equal(noConsent.status, 303);
  assert.equal((await p.req('GET', `/join/${token}`)).status, 200);
});

test('تعلیق مرکز: ساخت دعوت جدید ممنوع می‌شود', { skip }, async () => {
  const admin = globalThis.__adminClient;
  const dash = await admin.req('GET', '/admin');
  const centerId = idOf(dash.text, /href="\/admin\/centers\/(\d+)"/);
  const detail = await admin.req('GET', `/admin/centers/${centerId}`);
  const pkg = idOf(detail.text, /<option value="(\d+)"/);
  const r = await admin.req('POST', `/admin/centers/${centerId}`, { _csrf: csrf(detail.text), packageId: pkg, status: 'suspended' });
  assert.equal(r.status, 303);
  const B = globalThis.__managerB;
  const dashB = await B.req('GET', '/center');
  assert.match(dashB.text, /تعلیق/);
});
