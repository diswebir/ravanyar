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

function clearAppCache() {
  const srcDir = path.resolve(__dirname, '../../src');
  for (const k of Object.keys(require.cache)) {
    if (k.startsWith(srcDir)) delete require.cache[k];
  }
}

async function runDemoFlow(driver, extraDbFields = {}) {
  const tmpStorage = fs.mkdtempSync(path.join(os.tmpdir(), `rc-demo-${driver}-`));
  process.env.RC_STORAGE_DIR = tmpStorage;
  process.env.NODE_ENV = 'test';
  clearAppCache();

  const db = require('../../src/db');
  const config = require('../../src/config');
  const { createApp } = require('../../src/app');
  const { decryptText } = require('../../src/security');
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
    const adminJar = new Jar();
    const instPage = await req(adminJar, '/install');
    assert.equal(instPage.status, 200);
    assert.ok(instPage.text.includes('name="installMode" value="clean"'));
    assert.ok(instPage.text.includes('name="installMode" value="demo"'));
    assert.ok(instPage.text.includes('درون‌ریزی دیتای دمو'));

    const csrf = getCsrf(instPage.text);
    const key = config.ensureInstallKey();

    const instRes = await req(adminJar, '/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        _csrf: csrf,
        installKey: key,
        dbDriver: driver,
        sqliteFile: 'demo-clinic.sqlite',
        ...extraDbFields,
        clinicName: `کلینیک دمو ${driver}`,
        baseUrl: base,
        adminName: 'مدیر کلینیک دمو',
        adminEmail: 'admin@demo.local',
        adminPass: 'DemoAdmin#2026!',
        adminPassConfirm: 'DemoAdmin#2026!',
        installMode: 'demo',
      }),
    });
    assert.equal(instRes.status, 302, instRes.text.slice(0, 400));
    assert.equal(instRes.loc, '/install/done');

    const donePage = await req(adminJar, '/install/done');
    assert.equal(donePage.status, 200);
    assert.ok(donePage.text.includes('دیتای دمو با موفقیت درون‌ریزی شد'));
    assert.ok(donePage.text.includes('doctor@clinic.local'));
    assert.ok(donePage.text.includes('secretary@clinic.local'));

    // تأیید آمار واقعی دیتابیس پس از درون‌ریزی
    const stats = await db.one(`
      SELECT
        (SELECT COUNT(*) FROM clients) AS clients,
        (SELECT COUNT(*) FROM couples) AS couples,
        (SELECT COUNT(*) FROM assessments) AS assessments,
        (SELECT COUNT(*) FROM users) AS users,
        (SELECT COUNT(*) FROM responses) AS responses,
        (SELECT COUNT(*) FROM audit_logs) AS audits
    `);
    assert.equal(Number(stats.clients), 18);
    assert.equal(Number(stats.couples), 6);
    assert.equal(Number(stats.assessments), 20);
    assert.equal(Number(stats.users), 5); // 1 مدیر اصلی + 1 مدیر دمو + 2 روان‌شناس + 1 منشی
    assert.ok(Number(stats.responses) > 2500);
    assert.ok(Number(stats.audits) >= 15);

    // تأیید پوشش همه وضعیت‌ها و سطوح اعتبار (valid / caution / invalid / pending / in_progress / expired)
    const validityRows = await db.query('SELECT DISTINCT validity_status FROM assessments WHERE validity_status IS NOT NULL');
    const validSet = new Set(validityRows.map((r) => r.validity_status));
    assert.ok(validSet.has('valid'), 'باید حداقل یک آزمون valid وجود داشته باشد');
    assert.ok(validSet.has('caution'), 'باید حداقل یک آزمون caution وجود داشته باشد');
    assert.ok(validSet.has('invalid'), 'باید حداقل یک آزمون invalid وجود داشته باشد');

    const { EFF_STATUS } = require('../../src/services/assessments');
    const effRows = await db.query(`SELECT DISTINCT (${EFF_STATUS}) AS st FROM assessments a`);
    const effSet = new Set(effRows.map((r) => r.st));
    assert.ok(effSet.has('pending'), 'pending missing');
    assert.ok(effSet.has('in_progress'), 'in_progress missing');
    assert.ok(effSet.has('completed'), 'completed missing');
    assert.ok(effSet.has('expired'), 'expired missing');

    // ورود مدیر و بررسی همه صفحات اصلی با دیتای دمو
    const lp = await req(adminJar, '/login');
    assert.ok(lp.text.includes('دسترسی‌های ورود نسخه دمو'), 'پنل دسترسی‌های دمو باید در /login نمایش داده شود');
    assert.ok(lp.text.includes('admin@clinic.local'));
    assert.ok(lp.text.includes('doctor@clinic.local'));
    assert.ok(lp.text.includes('secretary@clinic.local'));
    // بررسی ورود مستقیم با حساب مدیر دمو
    const demoAdminJar = new Jar();
    const dalp = await req(demoAdminJar, '/login');
    const dalr = await req(demoAdminJar, '/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: getCsrf(dalp.text), email: 'admin@clinic.local', password: 'Clinic#2026!Ok' }),
    });
    assert.equal(dalr.status, 302);
    assert.equal(dalr.loc, '/dashboard');
    const lr = await req(adminJar, '/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: getCsrf(lp.text), email: 'admin@demo.local', password: 'DemoAdmin#2026!' }),
    });
    assert.equal(lr.status, 302);
    assert.equal(lr.loc, '/dashboard');

    const compCouple = await db.one("SELECT id FROM couples WHERE status = 'completed' ORDER BY id ASC LIMIT 1");
    const compAssess = await db.one("SELECT id FROM assessments WHERE status = 'completed' ORDER BY id ASC LIMIT 1");
    for (const route of [
      '/dashboard', '/clients', '/clients/1', '/couples',
      `/couples/${compCouple.id}`, `/couples/${compCouple.id}/report`,
      '/assessments', '/assessments?status=expired', '/assessments?validity=invalid',
      `/reports/${compAssess.id}`, '/staff', '/audit', '/settings', '/health',
    ]) {
      const r = await req(adminJar, route);
      assert.equal(r.status, 200, `${route} returned ${r.status}`);
    }

    // بررسی رمزگشایی لینک QR تازه (تأیید هماهنگی tokenSecret هنگام seed)
    const pendingAssess = await db.one("SELECT id, token_enc FROM assessments WHERE status = 'pending' AND expires_at > NOW() LIMIT 1");
    const rawToken = decryptText(pendingAssess.token_enc);
    assert.ok(rawToken && rawToken.length >= 24, 'QR token must decrypt cleanly');
    const takePage = await req(new Jar(), `/t/${rawToken}`);
    assert.equal(takePage.status, 200);

    // تحلیل بالینی جامع (v1.4): زوج و فرد، برای مدیر
    const compCoupleNames = await db.one(`
      SELECT c1.full_name AS n1, c2.full_name AS n2, a1.id AS a1id
      FROM couples cp JOIN clients c1 ON c1.id = cp.partner1_client_id JOIN clients c2 ON c2.id = cp.partner2_client_id
      JOIN assessments a1 ON a1.couple_id = cp.id AND a1.partner_slot = 1
      WHERE cp.id = ?`, [compCouple.id]);
    const anRes = await req(adminJar, `/couples/${compCouple.id}/analysis`);
    assert.equal(anRes.status, 200);
    // دور ۸: نام روان بدون پیشوند احترام (سید/سیده)؛ بخش روی دیگر در «کارت هر نفر» و برگه خلاصه جلسه در ابتدای بخش متخصص
    const { displayName } = require('../../src/assessment/clinicalNarrative');
    const first1 = displayName(compCoupleNames.n1, compCoupleNames.n2);
    const first2 = displayName(compCoupleNames.n2, compCoupleNames.n1);
    for (const needle of ['تحلیل بالینی جامع زوج', 'خلاصه اجرایی', 'روی دیگر', 'برگه خلاصه جلسه', 'برنامه پیشنهادی جلسات', 'پرچم‌های قرمز', `گام‌های پیشنهادی برای ${first1}`, `گام‌های پیشنهادی برای ${first2}`]) {
      assert.ok(anRes.text.includes(needle), `analysis page missing: ${needle}`);
    }
    assert.ok(!/<script>(?!<\/script>)/.test(anRes.text.replace(/<script src="[^"]+"><\/script>/g, '')), 'no inline scripts (CSP)');
    assert.ok((await req(adminJar, `/couples/${compCouple.id}/report`)).text.includes(`/couples/${compCouple.id}/analysis`), 'report must link to analysis');
    const indAn = await req(adminJar, `/reports/${compAssess.id}/analysis`);
    assert.equal(indAn.status, 200);
    assert.ok(indAn.text.includes('تحلیل بالینی جامع') && indAn.text.includes('نقاط قوت') && indAn.text.includes('آسیب‌پذیری‌ها'));
    assert.equal((await req(adminJar, '/reports/999999/analysis')).status, 404);
    assert.equal((await req(adminJar, '/couples/999999/analysis')).status, 404);
    const openCouple = await db.one("SELECT id FROM couples WHERE status <> 'completed' ORDER BY id ASC LIMIT 1");
    const openRes = await req(adminJar, `/couples/${openCouple.id}/analysis`);
    assert.equal(openRes.status, 302, 'incomplete couple must redirect');
    assert.equal(openRes.loc, `/couples/${openCouple.id}`);

    // روان‌شناس: دسترسی مجاز
    const docJar = new Jar();
    const dlp = await req(docJar, '/login');
    const dlr = await req(docJar, '/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: getCsrf(dlp.text), email: 'doctor@clinic.local', password: 'Doctor#2026!Ok' }),
    });
    assert.equal(dlr.status, 302);
    assert.equal((await req(docJar, `/couples/${compCouple.id}/analysis`)).status, 200);
    assert.equal((await req(docJar, `/reports/${compAssess.id}/analysis`)).status, 200);

    // بررسی ورود منشی نمونه و عدم دسترسی به گزارش بالینی
    const secJar = new Jar();
    const slp = await req(secJar, '/login');
    const slr = await req(secJar, '/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: getCsrf(slp.text), email: 'secretary@clinic.local', password: 'Sec#2026!Ok' }),
    });
    assert.equal(slr.status, 302);
    assert.equal((await req(secJar, '/clients')).status, 200);
    assert.equal((await req(secJar, `/reports/${compAssess.id}`)).status, 403);
    assert.equal((await req(secJar, `/couples/${compCouple.id}/report`)).status, 403);
    assert.equal((await req(secJar, `/couples/${compCouple.id}/analysis`)).status, 403);
    assert.equal((await req(secJar, `/reports/${compAssess.id}/analysis`)).status, 403);
    // کاربر واردنشده به صفحه ورود هدایت می‌شود
    const anon = await req(new Jar(), `/couples/${compCouple.id}/analysis`);
    assert.equal(anon.status, 302);
    assert.equal(anon.loc, '/login');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await db.closePool();
    fs.rmSync(tmpStorage, { recursive: true, force: true });
    delete process.env.RC_STORAGE_DIR;
  }
}

test('درون‌ریزی دیتای دمو در ویزارد نصب روی SQLite', async () => {
  await runDemoFlow('sqlite');
});

test('درون‌ریزی دیتای دمو در ویزارد نصب روی MySQL واقعی', { skip: !process.env.TEST_DEMO_DB_NAME }, async () => {
  await runDemoFlow('mysql', {
    dbHost: process.env.TEST_DB_HOST || '127.0.0.1',
    dbPort: process.env.TEST_DB_PORT || '3306',
    dbName: process.env.TEST_DEMO_DB_NAME,
    dbUser: process.env.TEST_DB_USER || 'root',
    dbPass: process.env.TEST_DB_PASS || '',
  });
});
