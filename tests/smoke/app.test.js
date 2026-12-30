'use strict';
// Runs the real app without a database. Covers the installer gate, security headers and assets.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startApp } = require('../helpers/server');
const { isInstalled } = require('../../src/config');

let srv;
before(async () => {
  if (isInstalled()) throw new Error('smoke tests need a fresh checkout (install.lock present)');
  srv = await startApp();
});
after(async () => { if (srv) await srv.close(); });

const get = (p, opts = {}) => fetch(srv.base + p, { redirect: 'manual', ...opts });

describe('installer gate (not installed)', () => {
  test('every page redirects to the installer', async () => {
    for (const p of ['/', '/login', '/admin', '/c', '/t/whatever']) {
      const r = await get(p);
      assert.equal(r.status, 302, p);
      assert.equal(new URL(r.headers.get('location'), srv.base).pathname, '/install', p);
    }
  });

  test('installer page renders with preflight results and a CSRF-free form', async () => {
    const r = await get('/install');
    assert.equal(r.status, 200);
    const html = await r.text();
    assert.match(html, /ویزارد نصب/);
    assert.match(html, /نسخه‌ی Node.js/);
    assert.match(html, /name="install_key"/);
  });

  test('wrong install key is rejected before any database work', async () => {
    const body = new URLSearchParams({
      install_key: 'wrong', db_host: 'localhost', db_port: '3306', db_name: 'x', db_user: 'u', db_password: '',
      base_url: 'https://example.ir', site_name: 'x', admin_name: 'a', admin_email: 'a@b.ir', admin_password: 'long-enough-pass',
    });
    const post = await fetch(srv.base + '/install', { method: 'POST', redirect: 'manual', body, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    assert.equal(post.status, 400);
    assert.match(await post.text(), /کلید نصب نادرست است/);
  });

  test('invalid installer input is reported in Persian', async () => {
    const body = new URLSearchParams({ install_key: 'x', db_name: 'bad name!', db_user: '', base_url: 'ftp://x', admin_password: 'short' });
    const post = await fetch(srv.base + '/install', { method: 'POST', redirect: 'manual', body, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    const html = await post.text();
    assert.match(html, /نام دیتابیس/);
    assert.match(html, /آدرس عمومی/);
  });
});

describe('security headers and assets', () => {
  test('CSP forbids inline scripts and external origins, and is not upgrading HTTP', async () => {
    const r = await get('/install');
    const csp = r.headers.get('content-security-policy');
    assert.match(csp, /script-src 'self'/);
    assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/);
    assert.doesNotMatch(csp, /upgrade-insecure-requests/);
    assert.equal(r.headers.get('x-powered-by'), null);
  });

  test('static assets are served with correct types', async () => {
    const css = await get('/static/style.css');
    assert.equal(css.status, 200);
    assert.match(css.headers.get('content-type'), /text\/css/);
    const font = await get('/static/fonts/Vazirmatn-Regular.woff2');
    assert.equal(font.status, 200);
    const js = await get('/static/guard.js');
    assert.match(js.headers.get('content-type'), /javascript/);
  });

  test('path traversal under /static is never served', async () => {
    const r = await get('/static/..%2F..%2Fpackage.json');
    assert.notEqual(r.status, 200);
    const r2 = await get('/static/%2e%2e/%2e%2e/package.json');
    assert.notEqual(r2.status, 200);
  });
});
