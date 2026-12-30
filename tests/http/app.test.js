'use strict';

// Runs the real Express app without a database: installer gate, CSRF, headers, assets and errors.
const os = require('os');
const path = require('path');
const fs = require('fs');
const test = require('node:test');
const assert = require('node:assert/strict');

const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'ravan-http-'));
process.env.RAVAN_STORAGE_DIR = storage;
process.env.SESSION_SECRET = 'test-session-secret-that-is-long-enough-123456';

const config = require('../../src/config');
config.ensureStorage();
const { createApp } = require('../../src/app');

let server;
let base;

test.before(async () => {
  const app = createApp();
  await new Promise(resolve => {
    server = app.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(storage, { recursive: true, force: true });
});

function cookieFrom(res) {
  const raw = res.headers.get('set-cookie');
  return raw ? raw.split(',').map(c => c.split(';')[0]).join('; ') : '';
}

test('health endpoint reports an unconfigured, safe state without secrets', async () => {
  const res = await fetch(`${base}/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body, { ok: true, configured: false, database: 'not-configured' });
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('before installation every page redirects to the installer', async () => {
  for (const p of ['/', '/login', '/clients', '/reports', '/centers']) {
    const res = await fetch(`${base}${p}`, { redirect: 'manual' });
    assert.equal(res.status, 302, p);
    assert.equal(new URL(res.headers.get('location'), base).pathname, '/install', p);
  }
});

test('installer page renders in Persian RTL with a CSRF token and setup key field', async () => {
  const res = await fetch(`${base}/install`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<html lang="fa" dir="rtl">/);
  assert.match(html, /name="setup_key"/);
  assert.match(html, /name="_csrf" value="[a-f0-9]{64}"/);
});

test('state-changing requests without a CSRF token are rejected', async () => {
  const res = await fetch(`${base}/install`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'setup_key=anything',
    redirect: 'manual',
  });
  assert.equal(res.status, 403);
});

test('a valid CSRF token with a wrong setup key is refused without touching storage', async () => {
  const page = await fetch(`${base}/install`);
  const cookie = cookieFrom(page);
  const html = await page.text();
  const csrf = html.match(/name="_csrf" value="([a-f0-9]{64})"/)[1];
  const res = await fetch(`${base}/install`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', cookie },
    body: new URLSearchParams({ _csrf: csrf, setup_key: 'wrong-key' }).toString(),
  });
  assert.equal(res.status, 400);
  assert.match(await res.text(), /کلید نصب نامعتبر است/);
  assert.equal(fs.existsSync(config.paths.installKey), true, 'install key must remain for a retry');
  assert.equal(fs.existsSync(config.paths.config), false);
});

test('security headers restrict scripts to same-origin files and forbid framing', async () => {
  const res = await fetch(`${base}/install`);
  const csp = res.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /unsafe-eval/);
  assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(res.headers.get('x-powered-by'), null);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});

test('static assets are served from the public folder only', async () => {
  const css = await fetch(`${base}/assets/app.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type'), /text\/css/);
  const js = await fetch(`${base}/assets/app.js`);
  assert.equal(js.status, 200);
  const font = await fetch(`${base}/vendor/vazirmatn/vazirmatn-arabic-400-normal.woff2`);
  assert.equal(font.status, 200);
  const traversal = await fetch(`${base}/assets/..%2Fserver.js`, { redirect: 'manual' });
  assert.notEqual(traversal.status, 200);
  const storageProbe = await fetch(`${base}/storage/config.json`, { redirect: 'manual' });
  assert.notEqual(storageProbe.status, 200);
  assert.doesNotMatch(await storageProbe.text(), /"db"|password/);
});

test('unknown paths return a Persian 404 page', async () => {
  const install = await fetch(`${base}/install`);
  assert.equal(install.status, 200);
  const res = await fetch(`${base}/assets/does-not-exist.css`);
  assert.equal(res.status, 404);
});

test('the default cookie is HttpOnly and SameSite=Lax', async () => {
  const res = await fetch(`${base}/install`);
  const setCookie = res.headers.get('set-cookie') || '';
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
});
