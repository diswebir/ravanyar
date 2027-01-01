'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

class Jar {
  constructor() { this.c = new Map(); }
  add(res) {
    const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const line of sc) {
      const [kv] = line.split(';');
      const i = kv.indexOf('=');
      if (i > 0) this.c.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim());
    }
  }
  header() { return [...this.c.entries()].map(([k, v]) => `${k}=${v}`).join('; '); }
}

const getCsrf = (html) => (html.match(/name="_csrf" value="([^"]+)"/) || [])[1] || '';

test('گردش کامل E2E روی SQLite (sql.js بدون MySQL): ویزارد → زوج ۲۴۶ سؤالی → گزارش‌ها → ماندگاری فایل', async () => {
  const tmpStorage = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-sqlite-e2e-'));
  process.env.RC_STORAGE_DIR = tmpStorage;
  process.env.NODE_ENV = 'test';

  // بارگذاری تازه config/app برای رعایت RC_STORAGE_DIR مجزا
  for (const mod of [
    '../../src/config', '../../src/db', '../../src/app', '../../src/sessionStore',
    '../../src/routes/install', '../../src/routes/auth', '../../src/routes/clinic',
    '../../src/routes/couples', '../../src/routes/take',
    '../../src/services/settings', '../../src/services/assessments', '../../src/services/audit',
  ]) {
    delete require.cache[require.resolve(mod)];
  }
  const db = require('../../src/db');
  const config = require('../../src/config');
  const { createApp } = require('../../src/app');
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  async function req(jar, p, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (jar.header()) headers.Cookie = jar.header();
    const res = await fetch(base + p, { redirect: 'manual', ...opts, headers });
    jar.add(res);
    return { status: res.status, loc: res.headers.get('location'), text: await res.text() };
  }

  try {
    // ۱. بررسی نمایش انتخابگر SQLite و MySQL در ویزارد نصب
    const adminJar = new Jar();
    const instPage = await req(adminJar, '/install');
    assert.equal(instPage.status, 200);
    assert.ok(instPage.text.includes('value="sqlite"'));
    assert.ok(instPage.text.includes('value="mysql"'));

    const csrf = getCsrf(instPage.text);
    const key = fs.readFileSync(path.join(tmpStorage, 'install-key.txt'), 'utf8').trim();

    // ۲. تست زنده فایل SQLite
    const testRes = await req(adminJar, '/install/test-db', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: csrf, dbDriver: 'sqlite', sqliteFile: 'clinic-test.sqlite' }),
    });
    assert.equal(testRes.status, 200);
    assert.ok(JSON.parse(testRes.text).ok);

    // ۳. نصب کامل روی SQLite
    const instRes = await req(adminJar, '/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: csrf,
        installKey: key,
        dbDriver: 'sqlite',
        sqliteFile: 'clinic-test.sqlite',
        clinicName: 'کلینیک SQLite',
        baseUrl: base,
        adminName: 'مدیر SQLite',
        adminEmail: 'admin@sqlite.local',
        adminPass: 'Sqlite#2026!Ok',
        adminPassConfirm: 'Sqlite#2026!Ok',
      }),
    });
    assert.equal(instRes.status, 302);
    assert.equal(instRes.loc, '/install/done');
    const sqliteFile = path.join(tmpStorage, 'clinic-test.sqlite');
    assert.ok(fs.existsSync(sqliteFile), 'فایل SQLite باید روی دیسک ذخیره شده باشد');

    // ۴. بررسی /healthz، فایل‌های سیستم طراحی، حذف پیش‌نمایش موقت و ورود مدیر
    const health = await req(adminJar, '/healthz');
    const hJson = JSON.parse(health.text);
    assert.equal(hJson.driver, 'sqlite');
    assert.equal(hJson.version, '1.3.0');
    assert.equal((await req(adminJar, '/css/tokens.css')).status, 200);
    assert.equal((await req(adminJar, '/js/theme-init.js')).status, 200);

    const lp = await req(adminJar, '/login');
    assert.ok(!lp.text.includes('دسترسی‌های ورود نسخه دمو'), 'نصب تمیز نباید پنل دمو را روی /login نمایش دهد');
    assert.ok(!lp.text.includes('doctor@clinic.local'), 'نصب تمیز نباید ایمیل دمو را روی /login نمایش دهد');
    const lr = await req(adminJar, '/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: getCsrf(lp.text), email: 'admin@sqlite.local', password: 'Sqlite#2026!Ok' }),
    });
    assert.equal(lr.status, 302);
    assert.equal(lr.loc, '/dashboard');
    assert.equal((await req(adminJar, '/theme-preview.html')).status, 404);

    // ۵. ایجاد زوج و انجام کامل آزمون برای هر دو نفر (۴۹۲ پاسخ روی SQLite!)
    const cpForm = await req(adminJar, '/couples/new');
    const cpCreate = await req(adminJar, '/couples', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: getCsrf(cpForm.text),
        title: 'آزمون زوج SQLite',
        p1_name: 'مریم تست', p1_gender: 'female', p1_age: '27',
        p2_name: 'علی تست', p2_gender: 'male', p2_age: '30',
        order_mode: 'interleaved', proctor_mode: 'strict',
      }),
    });
    assert.equal(cpCreate.status, 302);
    const coupleDetail = await req(adminJar, cpCreate.loc);
    const links = [...coupleDetail.text.matchAll(/\/t\/([a-f0-9]{48})/g)].map((m) => m[1]);
    const uniqueLinks = [...new Set(links)];
    assert.equal(uniqueLinks.length, 2);

    async function complete(tok, gender, age, baseChoice) {
      const pj = new Jar();
      // آزمایش Bug #9: کوکی خراب نباید کرش دهد
      const r0 = await fetch(`${base}/t/${tok}`, { headers: { Cookie: 'bad=%E0%A4%A' }, redirect: 'manual' });
      assert.equal(r0.status, 200);
      pj.add(r0);
      const reg = await req(pj, `/t/${tok}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ full_name: gender === 'female' ? 'مریم تست' : 'علی تست', gender, age: String(age), consent: 'yes' }),
      });
      assert.equal(reg.status, 302);
      let revisedOnce = false;
      let revisedCode = null;
      let revisedChoice = null;
      for (let i = 0; i < 260; i++) {
        const ex = await req(pj, `/t/${tok}/exam`);
        if (ex.status === 302) break;
        const code = ex.text.match(/name="code" value="([^"]+)"/)[1];
        const origChoice = code.startsWith('ATT-')
          ? { 'ATT-1': 4, 'ATT-2': 1, 'ATT-3': 2, 'ATT-4': 0, 'ATT-5': 3, 'ATT-6': 4 }[code]
          : ((baseChoice + (i % 4)) % 5);
        const ans = await req(pj, `/t/${tok}/answer`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ code, choice: String(origChoice) }),
        });
        assert.equal(ans.status, 302);

        // آزمایش واقعی دکمه «سؤال قبلی» و ویرایش پاسخ روی سؤال پنجم
        if (i === 4 && !revisedOnce) {
          revisedOnce = true;
          const prevRes = await req(pj, `/t/${tok}/prev`, { method: 'POST' });
          assert.equal(prevRes.status, 302);
          const revPage = await req(pj, `/t/${tok}/exam`);
          assert.equal(revPage.status, 200);
          assert.ok(revPage.text.includes('در حال بازنگری پاسخ قبلی'), 'باید نشانگر بازنگری نمایش داده شود');
          assert.ok(revPage.text.includes('is-previous'), 'گزینه قبلی باید مشخص شده باشد');
          revisedCode = revPage.text.match(/name="code" value="([^"]+)"/)[1];
          assert.equal(revisedCode, code);
          revisedChoice = code.startsWith('ATT-') ? origChoice : ((origChoice + 1) % 5);
          const revAns = await req(pj, `/t/${tok}/answer`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ code: revisedCode, choice: String(revisedChoice) }),
          });
          assert.equal(revAns.status, 302);
        }
      }
      if (revisedCode) {
        const savedRow = await db.one('SELECT choice FROM responses WHERE item_code = ? ORDER BY id DESC LIMIT 1', [revisedCode]);
        assert.equal(Number(savedRow.choice), revisedChoice, 'پاسخ ویرایش‌شده باید در دیتابیس ذخیره شده باشد');
      }
    }

    await complete(uniqueLinks[0], 'female', 27, 1);
    await complete(uniqueLinks[1], 'male', 30, 2);

    // ۶. بررسی گزارش زوج، نمودارهای جدید گپ، داشبورد، فیلتر اعتبار، پشتیبان SQLite/JSON و صفحات مدیریتی
    for (const p of [
      '/dashboard', '/clients', '/clients/1', '/couples', '/assessments', '/assessments?validity=valid',
      `${cpCreate.loc}/report`, '/reports/1', '/export.csv', '/backup/json', '/backup/sqlite',
      '/staff', '/settings', '/audit', '/audit?cat=assessments', '/health',
    ]) {
      const res = await req(adminJar, p);
      assert.equal(res.status, 200, `Path ${p} failed with ${res.status}`);
    }
    const rep1 = await req(adminJar, '/reports/1');
    assert.ok(rep1.text.includes('data-chart="domain-ranges"'));
    assert.ok(rep1.text.includes('بررسی پاسخ‌نامه کامل'));
    const cRep = await req(adminJar, `${cpCreate.loc}/report`);
    assert.ok(cRep.text.includes('data-chart="domain-dumbbell"'));
    assert.ok(cRep.text.includes('data-chart="facet-gaps"'));
    const dash = await req(adminJar, '/dashboard');
    assert.ok(!dash.text.includes('میانگین ۵ عامل شخصیت'));
    // بررسی حفظ فیلترهای هم‌زمان (status + q + validity) در چیپ‌های /assessments
    const filteredAss = await req(adminJar, '/assessments?status=completed&q=%D9%85%D8%B1%DB%8C%D9%85');
    assert.equal(filteredAss.status, 200);
    assert.ok(filteredAss.text.includes('status=completed&amp;validity=valid&amp;q='), 'چیپ اعتبار باید status و q را حفظ کند');
    // بررسی اینکه قفل کردن یک آزمون تکمیل‌نشده رد می‌شود
    const newClientPage = await req(adminJar, '/clients');
    const mk = await req(adminJar, '/clients', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: getCsrf(newClientPage.text), full_name: 'مراجع منتظر قفل', create_qr: 'yes' }),
    });
    const pendingId = mk.loc.match(/\/assessments\/(\d+)/)[1];
    const lockRes = await req(adminJar, `/reports/${pendingId}/lock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: getCsrf(newClientPage.text) }),
    });
    assert.equal(lockRes.status, 302);
    const pendingRow = await db.one('SELECT locked_at FROM assessments WHERE id = ?', [pendingId]);
    assert.equal(pendingRow.locked_at, null, 'آزمون تکمیل‌نشده نباید قفل شود');

    // ۷. بررسی ماندگاری فایل SQLite پس از بستن و باز کردن مجدد (بدون ردیف تکراری بعد از ویرایش!)
    await db.closePool();
    const reopened = await db.openSqlite(sqliteFile);
    db.setSqlite(reopened);
    const cnt = await db.one('SELECT COUNT(*) AS n FROM responses');
    assert.equal(Number(cnt.n), 492);
    const revs = await db.one('SELECT SUM(revision_count) AS r FROM assessments');
    assert.ok(Number(revs.r) >= 2, 'revision_count باید برای هر دو نفر ثبت شده باشد');
    assert.ok(config.isInstalled());
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await db.closePool();
    fs.rmSync(tmpStorage, { recursive: true, force: true });
  }
});
