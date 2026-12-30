'use strict';
// تست یکپارچه‌ی کامل با MySQL واقعی.
// اجرا: TEST_DB_HOST=... TEST_DB_PORT=3306 TEST_DB_USER=... TEST_DB_PASS=... TEST_DB_NAME=..._test node tests/run.js --db
// امنیت: نام دیتابیس باید شامل «test» باشد و خالی باشد (جداول دیگر پاک نمی‌شوند).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const enabled = !!process.env.TEST_DB_NAME;
const skip = enabled ? false : 'TEST_DB_NAME تنظیم نشده است';

test('جریان کامل: نصب → بسته → مرکز → مراجعه → آزمون → گزارش → ایزولاسیون', { skip, timeout: 240000 }, async (t) => {
  const dbName = process.env.TEST_DB_NAME;
  assert.match(dbName, /test/i, 'نام دیتابیس تست باید شامل "test" باشد');

  const tmpCfg = fs.mkdtempSync(path.join(os.tmpdir(), 'psy-db-'));
  process.env.PSY_CONFIG_DIR = tmpCfg;
  const { createApp } = require('../../src/app');
  const db = require('../../src/db');
  const app = createApp();
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;

  // کوکی‌جار ساده
  const jar = () => {
    let cookie = '';
    return {
      async req(method, p, form, extra = {}) {
        const headers = { ...(cookie ? { cookie } : {}), ...extra };
        let body;
        if (form) {
          headers['content-type'] = 'application/x-www-form-urlencoded';
          body = new URLSearchParams(form).toString();
        }
        const r = await fetch(base + p, { method, headers, body, redirect: 'manual' });
        const sc = r.headers.get('set-cookie');
        if (sc) cookie = sc.split(';')[0];
        const text = await r.text();
        const m = text.match(/name="_csrf" value="([^"]+)"/);
        return { status: r.status, location: r.headers.get('location'), text, csrf: m ? m[1] : null };
      },
    };
  };

  try {
    // ---- نصب ----
    const install = jar();
    const form = await install.req('GET', '/install');
    const installRes = await install.req('POST', '/install', {
      _csrf: form.csrf, dbHost: process.env.TEST_DB_HOST || 'localhost', dbPort: process.env.TEST_DB_PORT || '3306',
      dbName, dbUser: process.env.TEST_DB_USER, dbPass: process.env.TEST_DB_PASS || '',
      siteName: 'تست', timezone: 'Asia/Tehran', baseUrl: '', adminName: 'مدیر تست',
      adminEmail: 'admin@test.local', adminPass: 'Admin-pass-123',
    });
    assert.equal(installRes.status, 302, installRes.text.slice(0, 300));
    assert.equal(installRes.location, '/install/done');

    // ---- ورود مدیر ----
    const admin = jar();
    const login = await admin.req('GET', '/login');
    const loggedIn = await admin.req('POST', '/login', { _csrf: login.csrf, email: 'admin@test.local', password: 'Admin-pass-123' });
    assert.equal(loggedIn.location, '/admin');

    const pk = await admin.req('GET', '/admin/packages');
    await admin.req('POST', '/admin/packages', { _csrf: pk.csrf, name: 'تست', max_assessments: '3', duration_days: '365', price: '0' });
    const pkg = await db.one("SELECT id FROM packages WHERE name = 'تست'");
    assert.ok(pkg);

    const dash = await admin.req('GET', '/admin');
    for (const [name, email] of [['مرکز الف', 'owner-a@test.local'], ['مرکز ب', 'owner-b@test.local']]) {
      await admin.req('POST', '/admin/centers', {
        _csrf: dash.csrf, name, package_id: String(pkg.id), ownerEmail: email, ownerPass: 'Owner-pass-123', ownerName: name,
      });
    }
    const centers = await db.query('SELECT id, name FROM centers ORDER BY id');
    assert.equal(centers.length, 2);

    // ---- مالک مرکز الف: ثبت مراجعه ----
    const owner = jar();
    const ol = await owner.req('GET', '/login');
    await owner.req('POST', '/login', { _csrf: ol.csrf, email: 'owner-a@test.local', password: 'Owner-pass-123' });
    const cdash = await owner.req('GET', '/center');
    const created = await owner.req('POST', '/center/patients', { _csrf: cdash.csrf, full_name: 'بیمار نمونه', phone: '0912' });
    assert.match(created.location, /^\/center\/assessments\/\d+$/);
    const aid = Number(created.location.split('/').pop());
    const a = await db.one('SELECT token, center_id FROM assessments WHERE id = ?', [aid]);
    assert.equal(a.center_id, centers[0].id);

    // ---- آزمون مراجعه‌کننده (بدون نشست) ----
    const pt = `/t/${a.token}`;
    const reg = await fetch(base + pt, { redirect: 'manual' });
    assert.equal(reg.status, 200);
    const regPost = await fetch(base + pt + '/register', {
      method: 'POST', redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ full_name: 'بیمار نمونه', birth_year: '1990', gender: 'female', consent: 'yes' }).toString(),
    });
    assert.equal(regPost.headers.get('location'), `${pt}/q`);

    let answers = 0;
    for (let guard = 0; guard < 400; guard++) {
      const q = await fetch(base + pt + '/q', { redirect: 'manual' });
      if (q.status === 302) break; // تکمیل شد
      const html = await q.text();
      const code = html.match(/name="code" value="([^"]+)"/)[1];
      // ارسال پاسخ با کد اشتباه باید بی‌اثر باشد
      const wrong = await fetch(base + pt + '/answer', {
        method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code: 'WRONG-CODE', value: '3', tabs: '0' }).toString(),
      });
      assert.match(wrong.headers.get('location') || '', /err=1/);
      const value = String(1 + (answers % 5));
      const ans = await fetch(base + pt + '/answer', {
        method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, value, tabs: '0' }).toString(),
      });
      assert.equal(ans.status, 302);
      answers += 1;
    }
    const done = await db.one('SELECT status, validity FROM assessments WHERE id = ?', [aid]);
    assert.equal(done.status, 'completed', 'آزمون باید کامل شده باشد (بدون قفل‌شدن)');
    assert.ok(['valid', 'review', 'invalid'].includes(done.validity));
    assert.ok(answers >= 180 && answers <= 320, `تعداد پاسخ‌ها: ${answers}`);

    // ---- گزارش و ایزولاسیون ----
    const print = await owner.req('GET', `/center/assessments/${aid}/print`);
    assert.equal(print.status, 200);
    assert.match(print.text, /گزارش ارزیابی شخصیت/);

    const other = jar();
    const ol2 = await other.req('GET', '/login');
    await other.req('POST', '/login', { _csrf: ol2.csrf, email: 'owner-b@test.local', password: 'Owner-pass-123' });
    const leak = await other.req('GET', `/center/assessments/${aid}`);
    assert.equal(leak.status, 404, 'مرکز ب نباید آزمون مرکز الف را ببیند');
    const leakPrint = await other.req('GET', `/center/assessments/${aid}/print`);
    assert.equal(leakPrint.status, 404);

    // ---- سهمیه ----
    const ownerDash = await owner.req('GET', '/center');
    await owner.req('POST', '/center/patients', { _csrf: ownerDash.csrf, full_name: 'بیمار دوم' });
    await owner.req('POST', '/center/patients', { _csrf: ownerDash.csrf, full_name: 'بیمار سوم' });
    const over = await owner.req('POST', '/center/patients', { _csrf: ownerDash.csrf, full_name: 'بیمار چهارم' });
    assert.equal(over.location, '/center', 'سهمیه پر باید مانع شود');
    const used = await db.one('SELECT used_assessments FROM centers WHERE id = ?', [centers[0].id]);
    assert.equal(Number(used.used_assessments), 3);
    const count = await db.one('SELECT COUNT(*) AS n FROM assessments WHERE center_id = ?', [centers[0].id]);
    assert.equal(Number(count.n), 3);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await db.getPool().end().catch(() => {});
    fs.rmSync(tmpCfg, { recursive: true, force: true });
    t.diagnostic('پاک‌سازی انجام شد');
  }
});
