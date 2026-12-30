'use strict';
/**
 * tests/helpers/http.js — زیرساخت تست یکپارچه HTTP.
 *
 * یک نمونه واقعی از سامانه را روی پورت تصادفی (PORT=0) و با پوشه داده موقت
 * روشن می‌کند؛ هیچ داده‌ای از پروژه دست نمی‌خورد.
 *
 * نکته ترتیبی: مقدار RAZI_DATA_DIR باید «پیش از» require کردن ماژول‌های server
 * تنظیم شود، چون server/config.js آن را هنگام بارگذاری می‌خواند.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

/** محیط را برای یک نمونه ایزوله آماده می‌کند و پوشه داده موقت را برمی‌گرداند */
function freshEnv(prefix = 'razi-test') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix + '-'));
  for (const k of ['RAZI_DATA_DIR', 'RAZI_DRIVER', 'RAZI_ENV', 'RAZI_SECRET', 'RAZI_REPORT_SECRET', 'RAZI_BASE_URL', 'RAZI_DB_HOST', 'RAZI_DB_NAME', 'RAZI_DB_USER']) delete process.env[k];
  process.env.RAZI_DATA_DIR = dir;
  process.env.RAZI_DRIVER = 'file';
  process.env.RAZI_ENV = 'production';
  return dir;
}

/** کلاینت کوچک با مدیریت کوکی و CSRF (شبیه مرورگر) */
class Http {
  constructor(base) {
    this.base = base;
    this.cookies = new Map();
    this.csrf = '';
  }
  /** مرورگر کاملاً تازه (کوکی‌ها و CSRF جدا) — برای مراجع/دستگاه دیگر */
  fork() { return new Http(this.base); }
  identity() { return { cookies: [...this.cookies.entries()], csrf: this.csrf }; }
  restore(id) { this.cookies = new Map(id.cookies); this.csrf = id.csrf; return this; }

  async req(p, o = {}) {
    const headers = Object.assign({ 'Content-Type': 'application/json', Accept: 'application/json' }, o.headers || {});
    if (this.cookies.size) headers.Cookie = [...this.cookies].map(([k, v]) => k + '=' + v).join('; ');
    if (this.csrf) headers['X-CSRF-Token'] = this.csrf;
    const res = await fetch(this.base + p, {
      method: o.method || 'GET', headers, redirect: 'manual',
      body: o.body === undefined || o.body === null ? undefined : JSON.stringify(o.body),
    });
    for (const c of res.headers.getSetCookie()) {
      const kv = c.split(';')[0]; const i = kv.indexOf('=');
      if (i <= 0) continue;
      const name = kv.slice(0, i), val = kv.slice(i + 1);
      if (/max-age=0/i.test(c) || val === '') this.cookies.delete(name); else this.cookies.set(name, val);
    }
    if (this.cookies.get('razi_csrf')) this.csrf = this.cookies.get('razi_csrf');
    const ct = res.headers.get('content-type') || '';
    const raw = ct.includes('json') ? null : await res.text();
    const data = ct.includes('json') ? await res.json().catch(() => null) : null;
    return { status: res.status, ok: res.ok, ct, data: data === null ? raw : data, text: raw, headers: res.headers };
  }
  get(p, o) { return this.req(p, Object.assign({ method: 'GET' }, o)); }
  post(p, body, o) { return this.req(p, Object.assign({ method: 'POST', body }, o)); }
  patch(p, body, o) { return this.req(p, Object.assign({ method: 'PATCH', body }, o)); }
  del(p, body, o) { return this.req(p, Object.assign({ method: 'DELETE', body }, o)); }
  /** POST ساده که فقط وضعیت HTTP را برمی‌گرداند (برای بررسی‌های «نه»در) */
  async status(p, o = {}) { return (await this.req(p, o)).status; }
}

/** روشن کردن سامانه؛ خروج: { base, http, dir, close() } */
async function start(prefix = 'razi-test') {
  const dir = freshEnv(prefix);
  const { boot } = require('../../server');
  const { server, port } = await boot({ quiet: true, port: 0, host: '127.0.0.1' });
  const base = 'http://127.0.0.1:' + port;
  return {
    base, dir, port,
    http: new Http(base),
    close: () => new Promise((res) => server.close(res)),
  };
}

/** نصب استاندارد فایل‌درایر با حساب‌های مشخص */
async function install(http, opts = {}) {
  const admin_user = opts.admin_user || 'rootadmin';
  const admin_pass = opts.admin_pass || 'Razi@Root#2026';
  const r = await http.post('/install/run', {
    driver: 'file', admin_user, admin_pass, admin_name: 'مدیر سامانه',
    app_name: opts.app_name || 'رازی (تست)', base_url: opts.base_url || http.base,
  });
  return { ...r, admin_user, admin_pass };
}

/** لاگین و بازگرداندن کلاینت احراز هویت‌شده */
async function login(http, username, password) {
  const r = await http.post('/api/auth/login', { username, password });
  if (!r.data || !r.data.ok) throw new Error('ورود ناموفق برای ' + username + ': ' + r.status + ' ' + JSON.stringify(r.data));
  return http;
}

/** اجرای کامل یک آزمون روی جلسۀ داده‌شده (پاسخ‌های متنوع، نزدیک به رفتار واقعی) */
async function runExam(client, token, opts = {}) {
  const bias = opts.bias == null ? 3 : opts.bias;
  let asked = 0, guard = 0;
  while (guard++ < 400) {
    const n = await client.get('/api/client/next?token=' + encodeURIComponent(token));
    if (!n.data || !n.data.item) return { asked, done: true, why: n.data && n.data.done ? 'done' : 'no-item', last: n.data };
    const it = n.data.item;
    const v = it.kind === 'attention' ? 3 : Math.max(0, Math.min(4, bias + ((asked * 3) % 3) - 1));
    const a = await client.post('/api/client/answer', { token, code: it.code, value: v, rt: opts.rt || (1700 + (asked % 5) * 220) });
    if (!a.data || !a.data.ok) return { asked, done: false, why: 'answer-rejected', last: a.data };
    asked++;
    if (a.data.done) return { asked, done: true, why: 'engine-complete', result: a.data.result };
  }
  return { asked, done: false, why: 'guard' };
}

module.exports = { Http, start, install, login, runExam, freshEnv };
