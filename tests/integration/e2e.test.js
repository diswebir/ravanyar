'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DB_NAME = process.env.TEST_DB_NAME || '';
const SKIP = !/test/i.test(DB_NAME);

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

function getCsrf(html) {
  const m = html.match(/name="_csrf" value="([^"]+)"/);
  return m ? m[1] : '';
}

test('گردش کامل E2E روی MySQL واقعی: نصب → کاربران → زوج پیش از ازدواج → ۲۴۶ پاسخ → گزارش‌ها → امنیت نقش', { skip: SKIP }, async () => {
  const tmpStorage = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-e2e-'));
  process.env.RC_STORAGE_DIR = tmpStorage;
  process.env.NODE_ENV = 'test';

  for (const mod of [
    '../../src/config', '../../src/db', '../../src/app', '../../src/sessionStore',
    '../../src/routes/install', '../../src/routes/auth', '../../src/routes/clinic',
    '../../src/routes/couples', '../../src/routes/take',
    '../../src/services/settings', '../../src/services/assessments', '../../src/services/audit',
  ]) {
    delete require.cache[require.resolve(mod)];
  }

  const db = require('../../src/db');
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
    // ۱. نصب اولیه با کلید یک‌بارمصرف
    const adminJar = new Jar();
    const instPage = await req(adminJar, '/install');
    assert.equal(instPage.status, 200);
    const key = fs.readFileSync(path.join(tmpStorage, 'install-key.txt'), 'utf8').trim();
    const instRes = await req(adminJar, '/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: getCsrf(instPage.text),
        installKey: key,
        dbDriver: 'mysql',
        dbHost: process.env.TEST_DB_HOST || '127.0.0.1',
        dbPort: process.env.TEST_DB_PORT || '3306',
        dbName: DB_NAME,
        dbUser: process.env.TEST_DB_USER || 'root',
        dbPass: process.env.TEST_DB_PASS || '',
        clinicName: 'کلینیک تستی',
        baseUrl: base,
        adminName: 'مدیر تست',
        adminEmail: 'admin@test.local',
        adminPass: 'Clinic#2026!Ok',
        adminPassConfirm: 'Clinic#2026!Ok',
      }),
    });
    assert.equal(instRes.status, 302);
    assert.equal(instRes.loc, '/install/done');

    // ۲. ورود مدیر کلینیک
    const loginPage = await req(adminJar, '/login');
    const loginRes = await req(adminJar, '/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: getCsrf(loginPage.text),
        email: 'admin@test.local',
        password: 'Clinic#2026!Ok',
      }),
    });
    assert.equal(loginRes.status, 302);
    assert.equal(loginRes.loc, '/dashboard');

    // ۳. ایجاد حساب منشی و بررسی محدودیت دسترسی به گزارش‌ها
    const staffPage = await req(adminJar, '/staff');
    assert.equal(staffPage.status, 200);
    await req(adminJar, '/staff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: getCsrf(staffPage.text),
        full_name: 'منشی تست',
        email: 'sec@test.local',
        role: 'secretary',
        password: 'Sec#2026!Safe',
      }),
    });

    // ۴. ساخت پرونده زوج پیش از ازدواج (۲ کد QR مستقل)
    const coupleForm = await req(adminJar, '/couples/new');
    assert.equal(coupleForm.status, 200);
    const coupleRes = await req(adminJar, '/couples', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: getCsrf(coupleForm.text),
        title: 'سارا و رضا',
        p1_name: 'سارا تستی',
        p1_gender: 'female',
        p1_age: '26',
        p2_name: 'رضا تستی',
        p2_gender: 'male',
        p2_age: '29',
        order_mode: 'interleaved',
        proctor_mode: 'standard',
      }),
    });
    assert.equal(coupleRes.status, 302);
    const coupleUrl = coupleRes.loc;
    const coupleDetail = await req(adminJar, coupleUrl);
    assert.equal(coupleDetail.status, 200);
    const links = [...new Set([...coupleDetail.text.matchAll(/http:\/\/127\.0\.0\.1:\d+\/t\/([a-f0-9]{48})/g)].map((m) => m[1]))];
    assert.equal(links.length, 2, 'دو لینک یکتا برای زوج باید وجود داشته باشد');
    const [tok1, tok2] = links;
    assert.notEqual(tok1, tok2);

    // ۵. هر دو نفر آزمون کامل ۲۴۶ سؤالی را جداگانه انجام می‌دهند
    async function completeExam(tok, gender, age, baseChoice) {
      const pJar = new Jar();
      const regPage = await req(pJar, `/t/${tok}`);
      assert.equal(regPage.status, 200);
      const reg = await req(pJar, `/t/${tok}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          full_name: gender === 'female' ? 'سارا تستی' : 'رضا تستی',
          gender,
          age: String(age),
          education: 'کارشناسی ارشد',
          marital_status: 'در آستانه ازدواج',
          occupation: 'مهندس',
          consent: 'yes',
        }),
      });
      assert.equal(reg.status, 302);

      let answered = 0;
      let didRevise = false;
      for (let step = 0; step < 265; step++) {
        const ex = await req(pJar, `/t/${tok}/exam`);
        if (ex.status === 302 && ex.loc === `/t/${tok}`) break;
        assert.equal(ex.status, 200);
        const codeMatch = ex.text.match(/name="code" value="([^"]+)"/);
        assert.ok(codeMatch);
        const code = codeMatch[1];
        const choice = code.startsWith('ATT-')
          ? { 'ATT-1': 4, 'ATT-2': 1, 'ATT-3': 2, 'ATT-4': 0, 'ATT-5': 3, 'ATT-6': 4 }[code]
          : ((baseChoice + (step % 3)) % 5);
        const ans = await req(pJar, `/t/${tok}/answer`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ code, choice: String(choice) }),
        });
        assert.equal(ans.status, 302);
        answered += 1;

        if (step === 6 && !didRevise) {
          didRevise = true;
          // بررسی حذف برچسب «دقیقه مانده» از صفحه آزمون
          assert.ok(!ex.text.includes('دقیقه مانده'), 'نشانگر تخمین زمان باقی‌مانده باید حذف شده باشد');

          // تست مسدود شدن درخواست بدون کوکی (device_hash bypass fix!)
          const hijacker = await fetch(`${base}/t/${tok}/exam`, { redirect: 'manual' });
          assert.equal(hijacker.status, 403, 'درخواست بدون کوکی دستگاه باید مسدود شود');

          // تست مسدود شدن مسموم‌سازی رویداد ضدتقلب بدون کوکی دستگاه
          const evBefore = await db.one('SELECT COUNT(*) AS n FROM proctor_events');
          await fetch(`${base}/t/${tok}/event`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'multi_tab', detail: 'spoof' }),
          });
          const evAfter = await db.one('SELECT COUNT(*) AS n FROM proctor_events');
          assert.equal(Number(evAfter.n), Number(evBefore.n), 'رویداد ضدتقلب جعلی بدون کوکی نباید ثبت شود');

          // تست عدم بازنویسی نام مراجع هنگام ارسال تکراری register
          const curClient = await db.one('SELECT full_name FROM clients ORDER BY id DESC LIMIT 1');
          const dupJar = new Jar();
          await req(dupJar, `/t/${tok}`);
          await req(dupJar, `/t/${tok}/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ full_name: 'نام جعلی', gender: 'male', age: '99', consent: 'yes' }),
          });
          const afterClient = await db.one('SELECT full_name FROM clients ORDER BY id DESC LIMIT 1');
          assert.equal(afterClient.full_name, curClient.full_name, 'درخواست ثبت‌نام تکراری نباید نام مراجع را تغییر دهد');

          // تست بازگشت و ویرایش پاسخ با API جدید JSON (بدون رفرش!)
          const pr = await req(pJar, `/t/${tok}/prev`, {
            method: 'POST',
            headers: { Accept: 'application/json', 'X-Requested-With': 'fetch' },
          });
          assert.equal(pr.status, 200);
          const prJson = JSON.parse(pr.text);
          assert.equal(prJson.ok, true);
          assert.equal(prJson.state.isReviewing, true);
          assert.equal(prJson.state.q.code, code);
          assert.equal(prJson.state.prevChoice, choice);

          const newChoice = code.startsWith('ATT-') ? choice : ((choice + 2) % 5);
          const ra = await req(pJar, `/t/${tok}/answer`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              Accept: 'application/json',
              'X-Requested-With': 'fetch',
            },
            body: new URLSearchParams({ code: prJson.state.q.code, choice: String(newChoice) }),
          });
          assert.equal(ra.status, 200);
          const raJson = JSON.parse(ra.text);
          assert.equal(raJson.ok, true);
          assert.equal(raJson.done, false);
          assert.ok(raJson.state.q.code !== code, 'باید به سؤال بعدی منتقل شود');
        }
      }
      assert.equal(answered, 246);
      const done = await req(pJar, `/t/${tok}`);
      assert.equal(done.status, 200);
      assert.ok(done.text.includes('ثبت شد'));
      // اطمینان از عدم نشت نمره به مراجع
      assert.ok(!done.text.includes('روان‌نژندی'));
    }

    await completeExam(tok1, 'female', 26, 1);
    await completeExam(tok2, 'male', 29, 2);

    // ۶. مشاهده گزارش گرافیکی مقایسه‌ای زوج (همراه نمودارهای گپ)، گزارش فردی، پشتیبان JSON و داشبورد
    const cReport = await req(adminJar, `${coupleUrl}/report`);
    assert.equal(cReport.status, 200);
    assert.ok(cReport.text.includes('data-chart="radar"'));
    assert.ok(cReport.text.includes('data-chart="domain-dumbbell"'));
    assert.ok(cReport.text.includes('data-chart="facet-gaps"'));
    assert.ok(cReport.text.includes('data-chart="facet-profile"'));
    assert.ok(cReport.text.includes('سارا تستی'));
    assert.ok(cReport.text.includes('رضا تستی'));

    const dash = await req(adminJar, '/dashboard');
    assert.equal(dash.status, 200);
    assert.ok(!dash.text.includes('میانگین ۵ عامل شخصیت'));
    const bk = await req(adminJar, '/backup/json');
    assert.equal(bk.status, 200);
    assert.equal(JSON.parse(bk.text).version, '1.3.0');
    const respCnt = await db.one('SELECT COUNT(*) AS n FROM responses');
    assert.equal(Number(respCnt.n), 492);
    const revCnt = await db.one('SELECT SUM(revision_count) AS r FROM assessments');
    assert.ok(Number(revCnt.r) >= 2);

    // ۷. بررسی CSV
    const csv = await req(adminJar, '/export.csv');
    assert.equal(csv.status, 200);
    assert.ok(csv.text.includes('سارا تستی'));
    assert.ok(csv.text.includes('رضا تستی'));

    // ۸. ورود منشی و رد شدن دسترسی به گزارش زوج و فردی (403)
    const secJar = new Jar();
    const sLogin = await req(secJar, '/login');
    await req(secJar, '/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: getCsrf(sLogin.text), email: 'sec@test.local', password: 'Sec#2026!Safe' }),
    });
    const forbiddenCouple = await req(secJar, `${coupleUrl}/report`);
    assert.equal(forbiddenCouple.status, 403);
    const forbiddenCsv = await req(secJar, '/export.csv');
    assert.equal(forbiddenCsv.status, 403);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await db.closePool();
    fs.rmSync(tmpStorage, { recursive: true, force: true });
  }
});
