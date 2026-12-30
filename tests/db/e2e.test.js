'use strict';

/*
 * End-to-end journey against a real MySQL/MariaDB database:
 * install -> platform owner creates a second center -> center admin registers a client
 * with consent -> minor is refused -> invitation + QR -> client completes 300 answers ->
 * report -> cross-tenant denial -> revoke -> team roles.
 *
 * Requires a DEDICATED, THROWAWAY database. All tables in it are dropped first.
 *   TEST_DB_HOST TEST_DB_PORT TEST_DB_USER TEST_DB_PASSWORD TEST_DB_NAME (name must contain "test")
 * Without these variables the suite is skipped.
 */

const os = require('os');
const path = require('path');
const fs = require('fs');
const test = require('node:test');
const assert = require('node:assert/strict');

const DB = {
  host: process.env.TEST_DB_HOST,
  port: process.env.TEST_DB_PORT || '3306',
  user: process.env.TEST_DB_USER,
  password: process.env.TEST_DB_PASSWORD || '',
  database: process.env.TEST_DB_NAME,
};
const enabled = Boolean(DB.host && DB.user && DB.database && /test/i.test(DB.database));
const skipReason = enabled ? false : 'Set TEST_DB_HOST, TEST_DB_USER, TEST_DB_NAME (containing "test") to run database tests.';

const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'ravan-e2e-'));
process.env.RAVAN_STORAGE_DIR = storage;
process.env.SESSION_SECRET = 'e2e-session-secret-that-is-long-enough-123456';

const OWNER = { email: 'owner@example.test', password: 'owner-password-123' };
const ADMIN_A = { email: 'admin.a@example.test', password: 'admin-password-a-123' };
const ADMIN_B = { email: 'admin.b@example.test', password: 'admin-password-b-123' };

let server;
let base;

class Session {
  constructor() {
    this.cookies = new Map();
  }

  async request(urlPath, { method = 'GET', form = null } = {}) {
    const headers = {};
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    let body;
    if (form) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(form).toString();
    }
    const res = await fetch(base + urlPath, { method, headers, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const pair = c.split(';')[0];
      const i = pair.indexOf('=');
      this.cookies.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const text = await res.text();
    return { status: res.status, location: res.headers.get('location') || '', text };
  }

  /** GET a page and return its HTML plus the CSRF token for the next POST. */
  async page(urlPath) {
    const r = await this.request(urlPath);
    const m = r.text.match(/name="_csrf" value="([a-f0-9]{64})"/);
    return { ...r, csrf: m ? m[1] : '' };
  }

  async post(urlPath, formPath, fields = {}) {
    const p = await this.page(formPath);
    return this.request(urlPath, { method: 'POST', form: { ...fields, _csrf: p.csrf } });
  }

  async login(creds) {
    const r = await this.post('/login', '/login', creds);
    assert.equal(r.location, '/', `login failed for ${creds.email}`);
  }
}

function idFrom(location, pattern) {
  const m = location.match(pattern);
  assert.ok(m, `unexpected location ${location}`);
  return m[1];
}

const skipOpts = skipReason ? { skip: skipReason } : {};

test.before(async () => {
  if (!enabled) return;
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection({ ...DB, port: Number(DB.port), multipleStatements: false });
  const [tables] = await conn.query('SHOW TABLES');
  for (const row of tables) {
    const name = Object.values(row)[0];
    await conn.query(`DROP TABLE IF EXISTS \`${name}\``);
  }
  await conn.end();

  const config = require('../../src/config');
  config.ensureStorage();
  const { createApp } = require('../../src/app');
  const app = createApp();
  await new Promise(resolve => {
    server = app.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  fs.rmSync(storage, { recursive: true, force: true });
});

test('journey: install, centers, consent, invitation, 300 answers, report, isolation', skipOpts, async t => {
  const config = require('../../src/config');
  const owner = new Session();
  const adminA = new Session();
  const adminB = new Session();
  const client = new Session();
  const stranger = new Session();

  await t.test('installer creates schema and both accounts, then redirects to login', async () => {
    const setupKey = fs.readFileSync(config.paths.installKey, 'utf8').trim();
    const install = await owner.post('/install', '/install', {
      setup_key: setupKey,
      public_url: base,
      db_host: DB.host,
      db_port: DB.port,
      db_name: DB.database,
      db_user: DB.user,
      db_password: DB.password,
      center_name: 'مرکز آزمایشی الف',
      admin_name: 'مدیر الف',
      admin_email: ADMIN_A.email,
      admin_password: ADMIN_A.password,
      platform_name: 'مالک سامانه',
      platform_email: OWNER.email,
      platform_password: OWNER.password,
    });
    assert.equal(install.location, '/login?installed=1', install.text.slice(0, 300));
    assert.equal(fs.existsSync(config.paths.installKey), false, 'install key is removed after success');
    assert.equal(fs.existsSync(config.paths.config), true);
  });

  await t.test('platform owner creates a second center and cannot read client data', async () => {
    await owner.login(OWNER);
    const created = await owner.post('/centers', '/centers/new', {
      name: 'مرکز آزمایشی ب',
      admin_name: 'مدیر ب',
      admin_email: ADMIN_B.email,
      admin_password: ADMIN_B.password,
      plan_name: 'پایلوت',
      plan_limit: '5',
    });
    assert.equal(created.location, '/centers');
    const clients = await owner.request('/clients');
    assert.equal(clients.status, 403);
  });

  let clientId;
  let inviteId;
  let token;

  await t.test('center admin registers a client with consent and a minor is refused', async () => {
    await adminA.login(ADMIN_A);
    const minor = await adminA.post('/clients', '/clients/new', { full_name: 'کودک آزمایشی', birth_year: '2015', consent: '1' });
    assert.match(minor.location, /^\/clients\/\d+$/);
    const minorId = idFrom(minor.location, /\/clients\/(\d+)/);
    const refused = await adminA.post('/invitations', '/invitations/new', { client_id: minorId });
    assert.equal(refused.location, '/invitations/new');
    const err = await adminA.request('/invitations/new');
    assert.match(err.text, /IPIP-NEO-300 برای بزرگسالان/);

    const adult = await adminA.post('/clients', '/clients/new', { full_name: 'مراجع آزمایشی', birth_year: '1990', consent: '1' });
    clientId = idFrom(adult.location, /\/clients\/(\d+)/);
  });

  await t.test('invitation is created, QR is shown once, and the link is not reusable from the page', async () => {
    const created = await adminA.post('/invitations', '/invitations/new', { client_id: clientId });
    inviteId = idFrom(created.location, /\/invitations\/(\d+)\/link/);
    const link = await adminA.request(created.location);
    assert.match(link.text, /data:image\/png;base64,/);
    token = link.text.match(/\/take\/([A-Za-z0-9_-]{43})/)[1];
    const again = await adminA.request(created.location);
    assert.equal(again.status, 302, 'second view redirects to the invitation details');
  });

  await t.test('client cannot start without confirming consent and adulthood', async () => {
    const start = await client.page(`/take/${token}`);
    assert.match(start.text, /شروع آزمون/);
    const refused = await client.post(`/take/${token}/start`, `/take/${token}`, { consent_ack: '1' });
    assert.equal(refused.location, `/take/${token}`);
    const still = await client.request(`/take/${token}`);
    assert.match(still.text, /شروع آزمون/);
  });

  await t.test('client answers all 300 items page by page and submits', async () => {
    const started = await client.post(`/take/${token}/start`, `/take/${token}`, { consent_ack: '1', adult_ack: '1' });
    assert.equal(started.location, `/take/${token}/page/1`);
    for (let page = 1; page <= 30; page++) {
      const p = await client.page(`/take/${token}/page/${page}`);
      const names = [...new Set([...p.text.matchAll(/name="q(\d+)"/g)].map(m => m[1]))];
      assert.equal(names.length, 10, `page ${page} shows 10 items`);
      const fields = {};
      names.forEach((n, i) => { fields[`q${n}`] = String(((i + page) % 5) + 1); });
      const next = await client.post(`/take/${token}/page/${page}`, `/take/${token}/page/${page}`, { ...fields, action: 'next' });
      assert.equal(next.location, page < 30 ? `/take/${token}/page/${page + 1}` : `/take/${token}/finish`);
    }
    const finish = await client.request(`/take/${token}/finish`);
    assert.match(finish.text, /ثبت نهایی آزمون/);
    const submitted = await client.post(`/take/${token}/submit`, `/take/${token}/finish`, {});
    assert.equal(submitted.location, `/take/${token}`);
    const done = await client.request(`/take/${token}`);
    assert.match(done.text, /آزمون تکمیل شد/);
  });

  await t.test('the report is descriptive raw scores only and the quota is consumed', async () => {
    const report = await adminA.request(`/reports/${inviteId}`);
    assert.equal(report.status, 200);
    assert.match(report.text, /نمرهٔ خام/);
    assert.doesNotMatch(report.text, /T-score|percentile|تی‌اسکور|صدک‌رتبه/i);
    const dash = await adminA.request('/');
    assert.match(dash.text, /<strong>۱<\/strong><span> از ۳۰ آزمون/);
  });

  await t.test('a second center cannot see, report, or revoke the first center records', async () => {
    await adminB.login(ADMIN_B);
    const client404 = await adminB.request(`/clients/${clientId}`);
    assert.equal(client404.status, 404);
    const report404 = await adminB.request(`/reports/${inviteId}`);
    assert.equal(report404.status, 404);
    const inv404 = await adminB.request(`/invitations/${inviteId}`);
    assert.equal(inv404.status, 404);
    await adminB.post(`/invitations/${inviteId}/revoke`, `/invitations/${inviteId}`, {});
    const still = await adminA.request(`/invitations/${inviteId}`);
    assert.match(still.text, /تکمیل‌شده/);
  });

  await t.test('a completed token cannot be resumed to change answers', async () => {
    const resume = await client.request(`/take/${token}/page/1`);
    assert.match(resume.text, /آزمون تکمیل شد/);
    assert.doesNotMatch(resume.text, /name="q\d+"/);
    const write = await client.post(`/take/${token}/page/1`, `/take/${token}`, { q1: '5', action: 'save' });
    assert.match(write.text, /آزمون تکمیل شد/, 'writes after completion are ignored');
  });

  await t.test('revoking an open invitation blocks its link', async () => {
    const created = await adminA.post('/invitations', '/invitations/new', { client_id: clientId });
    const secondId = idFrom(created.location, /\/invitations\/(\d+)\/link/);
    const link = await adminA.request(created.location);
    const secondToken = link.text.match(/\/take\/([A-Za-z0-9_-]{43})/)[1];
    await adminA.post(`/invitations/${secondId}/revoke`, `/invitations/${secondId}`, {});
    const blocked = await stranger.request(`/take/${secondToken}`);
    assert.equal(blocked.status, 404);
    assert.match(blocked.text, /این دعوت لغو شده است/);
  });

  await t.test('team roles: secretary manages clients but not reports', async () => {
    const add = await adminA.post('/team', '/team', {
      name: 'منشی آزمایشی',
      email: 'secretary@example.test',
      role: 'secretary',
      password: 'secretary-password-123',
    });
    assert.equal(add.location, '/team');
    const secretary = new Session();
    await secretary.login({ email: 'secretary@example.test', password: 'secretary-password-123' });
    assert.equal((await secretary.request('/clients')).status, 200);
    assert.equal((await secretary.request(`/reports/${inviteId}`)).status, 403);
    assert.equal((await secretary.request('/team')).status, 403);
  });

  await t.test('logout ends the session', async () => {
    const dash = await adminA.page('/');
    const out = await adminA.request('/logout', { method: 'POST', form: { _csrf: dash.csrf } });
    assert.equal(out.location, '/login');
    const after = await adminA.request('/');
    assert.equal(after.location, '/login');
  });
});
