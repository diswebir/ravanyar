'use strict';
/**
 * آزمون‌های HTTP بدون پایگاه‌داده: برنامه‌ی واقعی بالا می‌آید و مرحله‌ی نصب،
 * CSRF، کد راه‌اندازی، هدرهای امنیتی و فایل‌های ایستا بررسی می‌شوند.
 */
const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../../src/app');

const ROOT = path.resolve(__dirname, '..', '..');
let server;
let base;
let storage;
let cookies = {};

function absorbCookies(res) {
  const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const c of list) {
    const [pair] = c.split(';');
    const idx = pair.indexOf('=');
    cookies[pair.slice(0, idx)] = pair.slice(idx + 1);
  }
}

function cookieHeader() {
  return Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
}

async function request(method, url, { form, headers = {} } = {}) {
  const init = { method, redirect: 'manual', headers: { ...headers } };
  if (Object.keys(cookies).length) init.headers.cookie = cookieHeader();
  if (form) {
    init.headers['content-type'] = 'application/x-www-form-urlencoded';
    init.body = new URLSearchParams(form).toString();
  }
  const res = await fetch(base + url, init);
  absorbCookies(res);
  const text = await res.text();
  return { status: res.status, headers: res.headers, text };
}

function csrfFrom(html) {
  const m = html.match(/name="_csrf" value="([^"]+)"/);
  return m ? m[1] : '';
}

before(async () => {
  storage = fs.mkdtempSync(path.join(os.tmpdir(), 'ravan-http-'));
  const app = await createApp({ rootDir: ROOT, storageDir: storage });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(storage, { recursive: true, force: true });
});

test('/healthz گزارش می‌دهد که نصب نشده و بدون کش است', async () => {
  const r = await request('GET', '/healthz');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const body = JSON.parse(r.text);
  assert.equal(body.installed, false);
  assert.equal(body.database, 'unavailable');
});

test('تا پیش از نصب، همه‌ی صفحات به /install هدایت می‌شوند', async () => {
  for (const url of ['/', '/login', '/center', '/admin', '/join/abc']) {
    const r = await request('GET', url);
    assert.equal(r.status, 303, url);
    assert.equal(r.headers.get('location'), '/install', url);
  }
});

test('صفحه‌ی نصب فارسی، RTL و با توکن CSRF است و کد راه‌اندازی را در storage می‌سازد', async () => {
  const r = await request('GET', '/install');
  assert.equal(r.status, 200);
  assert.match(r.text, /dir="rtl"/);
  assert.match(r.text, /ویزارد نصب/);
  assert.ok(csrfFrom(r.text).length > 20);
  assert.ok(fs.existsSync(path.join(storage, 'setup-token.txt')), 'کد راه‌اندازی باید ساخته شود');
  assert.ok(fs.existsSync(path.join(storage, 'session-secret')), 'کلید نشست باید ساخته شود');
});

test('فرم نصب بدون CSRF رد می‌شود (۴۰۳)', async () => {
  const r = await request('POST', '/install', { form: { host: 'x', setupToken: 'x' } });
  assert.equal(r.status, 403);
});

test('کد راه‌اندازی اشتباه، نصب را متوقف می‌کند', async () => {
  const page = await request('GET', '/install');
  const r = await request('POST', '/install', {
    form: {
      _csrf: csrfFrom(page.text), setupToken: 'WRONG-WRONG-WRONG', host: '127.0.0.1', port: '1',
      database: 'x', user: 'u', adminName: 'a', adminEmail: 'a@example.com', adminPassword: 'a-long-password-1',
    },
  });
  assert.equal(r.status, 403);
  assert.match(r.text, /کد راه‌اندازی درست نیست/);
  assert.ok(fs.existsSync(path.join(storage, 'setup-token.txt')), 'کد نباید با تلاش ناموفق حذف شود');
});

test('با کد درست اما پایگاه‌داده‌ی در دسترس نیست، پیام فارسی روشن می‌دهد و config نمی‌سازد', async () => {
  const page = await request('GET', '/install');
  const token = fs.readFileSync(path.join(storage, 'setup-token.txt'), 'utf8').trim();
  const r = await request('POST', '/install', {
    form: {
      _csrf: csrfFrom(page.text), setupToken: token, host: '127.0.0.1', port: '1',
      database: 'ravan_test', user: 'u', adminName: 'مدیر', adminEmail: 'admin@example.com', adminPassword: 'a-long-password-1',
    },
  });
  assert.equal(r.status, 400);
  assert.match(r.text, /اتصال به سرور MySQL برقرار نشد/);
  assert.ok(!fs.existsSync(path.join(storage, 'config.json')), 'بدون اتصال موفق نباید config نوشته شود');
  assert.ok(fs.existsSync(path.join(storage, 'setup-token.txt')));
});

test('ورودی نامعتبر در ویزارد پیام فارسی برمی‌گرداند و رمز را دوباره نمایش نمی‌دهد', async () => {
  const page = await request('GET', '/install');
  const token = fs.readFileSync(path.join(storage, 'setup-token.txt'), 'utf8').trim();
  const r = await request('POST', '/install', {
    form: {
      _csrf: csrfFrom(page.text), setupToken: token, host: 'localhost', port: '3306',
      database: 'bad-name', user: 'u', adminName: 'مدیر', adminEmail: 'admin@example.com', adminPassword: 'a-long-password-1',
    },
  });
  assert.equal(r.status, 400);
  assert.match(r.text, /فقط می‌تواند شامل حروف لاتین/);
  assert.doesNotMatch(r.text, /a-long-password-1/);
});

test('هدرهای امنیتی: CSP سخت‌گیرانه، بدون X-Powered-By، و نوع محتوای صحیح', async () => {
  const r = await request('GET', '/install');
  const csp = r.headers.get('content-security-policy') || '';
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(r.headers.get('x-powered-by'), null);
  assert.match(r.headers.get('content-type'), /text\/html/);
});

/** درخواست با مسیر خام (بدون نرمال‌سازی fetch) برای آزمون مسیر پیمایی */
function rawGet(urlPath) {
  const http = require('http');
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: urlPath }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, text: body }));
    }).on('error', reject);
  });
}

test('فایل‌های استاتیک سرو می‌شوند؛ مسیرهای داخلی و دایرکتوری‌ها سرو نمی‌شوند', async () => {
  const css = await request('GET', '/static/css/app.css');
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type'), /text\/css/);
  const js = await request('GET', '/static/js/app.js');
  assert.equal(js.status, 200);
  const font = await request('GET', '/static/fonts/Vazirmatn-variable.woff2');
  assert.equal(font.status, 200);
  assert.match(font.headers.get('content-type'), /font\/woff2/);
  for (const p of ['/static/%2e%2e/server.js', '/static/..%2fserver.js', '/static/%2e%2e%2fpackage.json', '/static/%2e%2e%2fstorage/session-secret']) {
    const r = await rawGet(p);
    assert.notEqual(r.status, 200, p);
    assert.doesNotMatch(r.text, /createApp|"dependencies"/, p);
  }
});

test('مسیر ناشناخته ۴۰۴ فارسی یا هدایت بدهد؛ هیچ‌وقت جزئیات داخلی را افشا نمی‌کند', async () => {
  const r = await request('GET', '/this/does/not/exist');
  assert.ok([303, 404].includes(r.status));
  assert.doesNotMatch(r.text, /at Object\.|node_modules/);
});

test('فرم نصب پس از نصب ناموفق هنوز باز است و config وجود ندارد', async () => {
  assert.equal(fs.existsSync(path.join(storage, 'config.json')), false);
});
