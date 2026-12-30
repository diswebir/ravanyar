'use strict';
/*
 * End-to-end flow over real HTTP against a real MySQL database.
 *
 * Requires a DEDICATED, EMPTY test database (it creates tables and test users):
 *   TEST_DB_HOST=127.0.0.1 TEST_DB_PORT=3306 TEST_DB_NAME=xses_test TEST_DB_USER=... TEST_DB_PASSWORD=... \
 *   npm run test:integration
 *
 * Without TEST_DB_NAME the whole suite is skipped.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');

const ENABLED = !!process.env.TEST_DB_NAME;
const skip = ENABLED ? false : 'set TEST_DB_NAME (dedicated empty database) to run';

const RUN = Date.now().toString(36);
let srv = null;
let db = null;
let createdLock = false;
const ids = {};

function randomAnswer(rng) { return 1 + Math.floor(rng() * 5); }

/** Minimal cookie jar over fetch (no redirects followed). */
class Jar {
  constructor() { this.cookies = {}; }
  get csrf() { return this.cookies.xs_csrf; }
  async req(method, path, { form = null, json = null } = {}) {
    const headers = {};
    const cookie = Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; ');
    if (cookie) headers.cookie = cookie;
    let body;
    if (form) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(form).toString();
    }
    if (json) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(json);
    }
    const r = await fetch(srv.base + path, { method, headers, body, redirect: 'manual' });
    for (const sc of r.headers.getSetCookie()) {
      const [kv] = sc.split(';');
      const i = kv.indexOf('=');
      const k = kv.slice(0, i);
      if (/Max-Age=0|1970/i.test(sc)) delete this.cookies[k];
      else this.cookies[k] = kv.slice(i + 1);
    }
    const text = await r.text();
    return { status: r.status, location: r.headers.get('location') || '', text };
  }
  get(p) { return this.req('GET', p); }
  /** POST a form. `form` is an object, or an array of [key, value] pairs for repeated keys (checkboxes). */
  post(p, form) {
    const pairs = Array.isArray(form) ? [['_csrf', this.csrf], ...form] : Object.entries({ _csrf: this.csrf, ...form });
    return this.req('POST', p, { form: pairs });
  }
  /** Logs in through the real login form. Returns the redirect target. */
  async login(email, password) {
    await this.get('/login');
    const r = await this.post('/login', { email, password });
    assert.equal(r.status, 302, `login failed for ${email}`);
    return r.location;
  }
}

const idFromLocation = (loc) => Number((loc.match(/\/c\/assignments\/(\d+)/) || [])[1]);
const tokenFromPage = (html) => (html.match(/\/t\/([A-Za-z0-9_-]{20,})"/) || [])[1];

before(async () => {
  if (!ENABLED) return;
  process.env.NODE_ENV = 'test';
  process.env.DB_HOST = process.env.TEST_DB_HOST || '127.0.0.1';
  process.env.DB_PORT = process.env.TEST_DB_PORT || '3306';
  process.env.DB_NAME = process.env.TEST_DB_NAME;
  process.env.DB_USER = process.env.TEST_DB_USER || '';
  process.env.DB_PASSWORD = process.env.TEST_DB_PASSWORD || '';
  process.env.ENCRYPTION_KEY = 'integration-test-encryption-key-0123456789';
  process.env.BASE_URL = 'http://127.0.0.1';

  const config = require('../../src/config');
  const { startApp } = require('../helpers/server');
  db = require('../../src/db');
  await db.migrate();

  // The installer gate is file-based. Create the lock for the run, and remove it afterwards.
  if (!config.isInstalled()) {
    fs.writeFileSync(config.LOCK_FILE, 'integration-test\n');
    createdLock = true;
  }
  const sec = require('../../src/security');
  const hash = await sec.hashPassword('Admin-pass-123');
  await db.query("INSERT INTO users (center_id, role, email, password_hash, full_name) VALUES (NULL, 'super_admin', ?, ?, 'مدیر تست')",
    [`admin-${RUN}@test.local`, hash]);
  ids.adminEmail = `admin-${RUN}@test.local`;
  srv = await startApp();
});

after(async () => {
  if (srv) await srv.close();
  if (db) await db.close();
  if (createdLock) fs.rmSync(require('../../src/config').LOCK_FILE, { force: true });
});

describe('full product flow', { skip }, () => {
  const ownerA = `owner-a-${RUN}@test.local`;
  const ownerB = `owner-b-${RUN}@test.local`;
  const secretary = `sec-a-${RUN}@test.local`;
  const pw = 'Owner-pass-123';
  const admin = new Jar();
  const ownerAJar = new Jar();
  const ownerBJar = new Jar();
  const secJar = new Jar();
  const patient1 = new Jar();
  const patient2 = new Jar();
  const patientOther = new Jar();

  test('super admin creates two centers, a plan, and activates it for both', async () => {
    assert.equal(await admin.login(ids.adminEmail, 'Admin-pass-123'), '/admin');
    for (const [name, email] of [[`مرکز الف ${RUN}`, ownerA], [`مرکز ب ${RUN}`, ownerB]]) {
      const r = await admin.post('/admin/centers', { name, owner_name: 'مدیر', owner_email: email, owner_password: pw });
      assert.equal(r.status, 302);
      assert.match(r.location, /msg=/);
    }
    const r = await admin.post('/admin/plans', [
      ['name', `پلن تست ${RUN}`], ['price', '0'], ['max_patients', '3'], ['duration_days', '30'], ['tests', 'ipip_neo_300'],
    ]);
    assert.equal(r.status, 302);
    const plan = await db.one('SELECT id FROM plans WHERE name = ?', [`پلن تست ${RUN}`]);
    const ca = await db.one('SELECT id FROM centers WHERE name = ?', [`مرکز الف ${RUN}`]);
    const cb = await db.one('SELECT id FROM centers WHERE name = ?', [`مرکز ب ${RUN}`]);
    ids.centerA = ca.id;
    ids.centerB = cb.id;
    for (const c of [ca, cb]) {
      const s = await admin.post('/admin/subscriptions', { center_id: c.id, plan_id: plan.id, payment_ref: 'TEST' });
      assert.equal(s.status, 302);
    }
    const sub = await db.one("SELECT patients_quota FROM subscriptions WHERE center_id = ? AND status = 'active'", [ca.id]);
    assert.equal(sub.patients_quota, 3);
  });

  test('center owner logs in and issues a QR assignment', async () => {
    assert.equal(await ownerAJar.login(ownerA, pw), '/c');
    const r = await ownerAJar.post('/c/assignments', { test_key: 'ipip_neo_300' });
    assert.equal(r.status, 302);
    ids.a1 = idFromLocation(r.location);
    assert.ok(ids.a1 > 0);
    const page = await ownerAJar.get(`/c/assignments/${ids.a1}`);
    ids.t1 = tokenFromPage(page.text);
    assert.ok(ids.t1, 'QR link present on the assignment page');
    assert.match(page.text, /data:image\/png;base64,/);
  });

  test('patient scans the QR, registers, and completes the adaptive test', async () => {
    const landing = await patient1.get(`/t/${ids.t1}`);
    assert.equal(landing.status, 200);
    assert.match(landing.text, /ثبت‌نام قبل از آزمون/);
    assert.ok(patient1.cookies.xs_pt, 'device cookie set');

    const reg = await patient1.post(`/t/${ids.t1}/register`, {
      first_name: 'علی', last_name: 'احمدی', birth_year: '1995', gender: 'male', education: 'کارشناسی', phone: '09121234567', consent: 'yes',
    });
    assert.equal(reg.status, 302);
    assert.equal(reg.location, `/t/${ids.t1}/test`);

    // Phone number must be encrypted at rest.
    const pRow = await db.one('SELECT phone_enc FROM patients WHERE center_id = ? ORDER BY id DESC LIMIT 1', [ids.centerA]);
    assert.ok(pRow.phone_enc && !pRow.phone_enc.includes('09121234567'));

    const rng = (() => { let s = 99; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
    let answered = 0;
    for (let guard = 0; guard < 320; guard++) {
      const page = await patient1.get(`/t/${ids.t1}/test`);
      if (page.status === 302 && page.location.endsWith('/done')) break;
      assert.equal(page.status, 200, `test page status at question ${answered + 1}`);
      const itemId = (page.text.match(/name="item_id" value="(\d+)"/) || [])[1];
      assert.ok(itemId, 'item id on page');
      const ans = await patient1.post(`/t/${ids.t1}/answer`, { item_id: itemId, response: String(randomAnswer(rng)) });
      assert.equal(ans.status, 302);
      answered++;
    }
    assert.ok(answered >= 20 && answered <= 300, `answered ${answered}`);

    const done = await patient1.get(`/t/${ids.t1}/done`);
    assert.equal(done.status, 200);
    assert.match(done.text, /با موفقیت ثبت شد/);

    const row = await db.one('SELECT status FROM assignments WHERE id = ?', [ids.a1]);
    assert.equal(row.status, 'completed');
    const n = await db.one('SELECT COUNT(*) AS n FROM answers WHERE assignment_id = ?', [ids.a1]);
    assert.equal(Number(n.n), answered);
    const rep = await db.one('SELECT id FROM reports WHERE assignment_id = ?', [ids.a1]);
    assert.ok(rep, 'report stored');
  });

  test('a second scan of a finished link does not restart the test', async () => {
    const r = await patient2.get(`/t/${ids.t1}`);
    assert.equal(r.status, 200);
    assert.match(r.text, /آزمون تکمیل شده/);
  });

  test('the owner reads, then locks the report; the lock is audited', async () => {
    const r = await ownerAJar.get(`/c/reports/${ids.a1}`);
    assert.equal(r.status, 200);
    assert.match(r.text, /گزارش آزمون شخصیت/);
    assert.equal((r.text.match(/class="domain"/g) || []).length, 5);
    const lock = await ownerAJar.post(`/c/reports/${ids.a1}/lock`, {});
    assert.equal(lock.status, 302);
    const after = await ownerAJar.get(`/c/reports/${ids.a1}`);
    assert.match(after.text, /تأیید و قفل شده/);
    const audit = await db.one("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'report.lock' AND center_id = ?", [ids.centerA]);
    assert.ok(Number(audit.n) >= 1);
  });

  test('a second device cannot take over an assignment in progress', async () => {
    const created = await ownerAJar.post('/c/assignments', { test_key: 'ipip_neo_300' });
    ids.a2 = idFromLocation(created.location);
    ids.t2 = tokenFromPage((await ownerAJar.get(`/c/assignments/${ids.a2}`)).text);
    await patient1.get(`/t/${ids.t2}`);
    const reg = await patient1.post(`/t/${ids.t2}/register`, {
      first_name: 'سارا', last_name: 'کریمی', birth_year: '1990', gender: 'female', consent: 'yes',
    });
    assert.equal(reg.status, 302);
    const other = await patientOther.get(`/t/${ids.t2}`);
    assert.equal(other.status, 403);
    assert.match(other.text, /دستگاه دیگر/);
  });

  test('the quota is enforced, and cancelling a pending QR returns the quota', async () => {
    // Quota is 3: #1 completed, #2 in progress. #3 uses the last slot.
    const third = await ownerAJar.post('/c/assignments', { test_key: 'ipip_neo_300' });
    ids.a3 = idFromLocation(third.location);
    assert.ok(ids.a3 > 0);
    const blocked = await ownerAJar.post('/c/assignments', { test_key: 'ipip_neo_300' });
    assert.equal(blocked.status, 400);
    assert.match(blocked.text, /سقف تعداد مراجعین/);

    const cancel = await ownerAJar.post(`/c/assignments/${ids.a3}/cancel`, {});
    assert.equal(cancel.status, 302);
    assert.match(cancel.location, /msg=/);
    const again = await ownerAJar.post('/c/assignments', { test_key: 'ipip_neo_300' });
    assert.equal(again.status, 302, 'quota returned after cancel');
    ids.a4 = idFromLocation(again.location);
    await ownerAJar.post(`/c/assignments/${ids.a4}/cancel`, {});
  });

  test('center B cannot see or touch center A data', async () => {
    assert.equal(await ownerBJar.login(ownerB, pw), '/c');
    assert.equal((await ownerBJar.get(`/c/assignments/${ids.a1}`)).status, 404);
    assert.equal((await ownerBJar.get(`/c/reports/${ids.a1}`)).status, 404);
    const cancel = await ownerBJar.post(`/c/assignments/${ids.a2}/cancel`, {});
    assert.equal(cancel.status, 302);
    assert.match(cancel.location, /err=/);
    const list = await ownerBJar.get('/c/assignments');
    assert.ok(!list.text.includes(`/c/assignments/${ids.a1}`));
    const row = await db.one('SELECT status FROM assignments WHERE id = ?', [ids.a2]);
    assert.equal(row.status, 'in_progress', 'cross-center cancel must not change the row');
  });

  test('secretary can issue QRs but cannot read reports; owner manages users', async () => {
    const add = await ownerAJar.post('/c/users', { full_name: 'منشی تست', email: secretary, password: pw, role: 'secretary' });
    assert.equal(add.status, 302);
    assert.equal(await secJar.login(secretary, pw), '/c');
    assert.equal((await secJar.get(`/c/reports/${ids.a1}`)).status, 403);
    assert.equal((await secJar.get('/c/patients')).status, 200);
    assert.equal((await secJar.get('/c/users')).status, 403);
  });

  test('deactivating a user ends access immediately', async () => {
    const row = await db.one('SELECT id FROM users WHERE email = ?', [secretary]);
    const off = await ownerAJar.post(`/c/users/${row.id}/active`, { active: '0' });
    assert.equal(off.status, 302);
    assert.equal((await secJar.get('/c/patients')).location, '/login');
  });

  test('suspending a center locks its users out', async () => {
    const s = await admin.post(`/admin/centers/${ids.centerB}/status`, { status: 'suspended' });
    assert.equal(s.status, 302);
    const r = await ownerBJar.get('/c');
    assert.equal(r.status, 302);
    assert.equal(r.location, '/login');
  });

  test('health page reports a working database and no pending migrations', async () => {
    const r = await admin.get('/admin/health');
    assert.equal(r.status, 200);
    assert.match(r.text, /اتصال به MySQL/);
    assert.ok(!/اعمال‌نشده/.test(r.text));
  });
});
