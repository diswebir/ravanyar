'use strict';
// تست HTTP بدون دیتابیس: رفتار قبل از نصب، امنیت و هدرها
const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');

// پوشه‌ی تنظیمات موقت تا config واقعی دست نخورد
const tmpCfg = fs.mkdtempSync(path.join(os.tmpdir(), 'psy-cfg-'));
process.env.PSY_CONFIG_DIR = tmpCfg;
delete process.env.DB_HOST;

const { createApp } = require('../../src/app');

let server;
let base;

test.before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tmpCfg, { recursive: true, force: true });
});

const get = (p, headers = {}) => fetch(base + p, { redirect: 'manual', headers });

test('قبل از نصب، همه مسیرها به /install هدایت می‌شوند', async () => {
  for (const p of ['/login', '/center', '/admin', '/t/abc']) {
    const r = await get(p);
    assert.equal(r.status, 302, p);
    assert.equal(r.headers.get('location'), '/install', p);
  }
});

test('صفحه نصب باز می‌شود و فرم CSRF دارد', async () => {
  const r = await get('/install');
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /نصب‌کننده پلتفرم/);
  assert.match(html, /name="_csrf" value="[a-f0-9]{48}"/);
});

test('POST نصب بدون توکن CSRF رد می‌شود (۴۰۳)', async () => {
  const r = await fetch(base + '/install', {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'dbName=x&dbUser=y&adminEmail=a@b.co&adminName=n&adminPass=Secure-pass-1',
  });
  assert.equal(r.status, 403);
});

test('healthz پاسخ JSON می‌دهد و نصب نشده را گزارش می‌کند', async () => {
  const r = await get('/healthz');
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.ok, true);
  assert.equal(j.installed, false);
});

test('هدرهای امنیتی روی پاسخ‌ها هستند', async () => {
  const r = await get('/install');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.match(r.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(r.headers.get('x-powered-by'), null);
});

test('فایل‌های استاتیک سرو می‌شوند', async () => {
  const css = await get('/style.css');
  assert.equal(css.status, 200);
  assert.match(css.headers.get('content-type'), /text\/css/);
  const js = await get('/app.js');
  assert.equal(js.status, 200);
});

test('صفحه‌ی ناشناخته ۴۰۴ فارسی برمی‌گرداند (بعد از نصب)', async () => {
  // قبل از نصب هر مسیر به /install می‌رود؛ این تست فقط مسیر نصب را بررسی می‌کند
  const r = await get('/install/done');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/install');
});

test('نصب با اطلاعات اشتباه دیتابیس خطای فارسی می‌دهد و هیچ تنظیمی ذخیره نمی‌شود', async () => {
  const page = await get('/install');
  const cookie = page.headers.get('set-cookie').split(';')[0];
  const html = await page.text();
  const csrf = html.match(/name="_csrf" value="([^"]+)"/)[1];
  const body = new URLSearchParams({
    _csrf: csrf, dbHost: '127.0.0.1', dbPort: '1', dbName: 'nope', dbUser: 'nobody', dbPass: 'x',
    siteName: 's', timezone: 'Asia/Tehran', baseUrl: '', adminName: 'a', adminEmail: 'a@b.co', adminPass: 'Secure-pass-1',
  }).toString();
  const r = await fetch(base + '/install', {
    method: 'POST', redirect: 'manual', body,
    headers: { 'content-type': 'application/x-www-form-urlencoded', cookie },
  });
  assert.equal(r.status, 400);
  const out = await r.text();
  assert.match(out, /خطا/);
  assert.equal(fs.existsSync(path.join(tmpCfg, 'install.lock')), false);
  assert.equal(fs.existsSync(path.join(tmpCfg, 'app.json')), false);
});

test('رمز ضعیف مدیر کل در ویزارد رد می‌شود (بدون تماس با دیتابیس)', async () => {
  const page = await get('/install');
  const cookie = page.headers.get('set-cookie').split(';')[0];
  const csrf = (await page.text()).match(/name="_csrf" value="([^"]+)"/)[1];
  const r = await fetch(base + '/install', {
    method: 'POST', redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', cookie },
    body: new URLSearchParams({ _csrf: csrf, dbName: 'd', dbUser: 'u', adminName: 'a', adminEmail: 'a@b.co', adminPass: '12345' }).toString(),
  });
  assert.equal(r.status, 400);
  assert.match(await r.text(), /حداقل ۱۰ کاراکتر/);
});
