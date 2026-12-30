'use strict';
/**
 * server/services/diagnose.js — بررسی‌های سلامت سامانه (منبع مشترک CLI و پنل سوپر).
 *
 * خروجی: { app, runtime, clock, database, content, filesystem, security, checks, summary }
 *   checks[]  = { level: 'ok'|'warn'|'err', name, value }
 *   summary   = { ok, warn, errors, level }   level: 0 سالم | 1 هشدار | 2 خطا
 *
 * قبلاً این بررسی‌ها فقط در scripts/diagnose.js بود و API پنل «checks: []» خالی برمی‌گرداند؛
 * اکنون هر دو (خط فرمان و پنل) از همین تابع استفاده می‌کنند.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const cfg = require('../config');
const db = require('../db');
const DATA = require('../data');

const REQUIRED_FILES = ['app.js', 'server/index.js', 'server/db/schema.mysql.sql', 'server/data/norms.json', 'server/data/bank/N.json', 'server/data/bank/POOL.json', 'public/index.html'];
const PACKAGES = ['express', 'mysql2', 'jsonwebtoken', 'bcryptjs', 'qrcode', 'cookie-parser'];

async function run() {
  const c = cfg.get();
  const checks = [];
  const push = (level, name, value) => { checks.push({ level, name, value: String(value == null ? '' : value) }); };

  // ۱) فایل‌های ضروری
  for (const f of REQUIRED_FILES) {
    const exists = fs.existsSync(path.join(cfg.ROOT, f));
    if (f === 'public/index.html') { if (!exists) push('warn', 'فایل', f + ' (اختیاری — صفحه فرود landing.html موجود است)'); continue; }
    push(exists ? 'ok' : 'err', 'فایل', f + (exists ? ' موجود' : ' غایب'));
  }
  for (const d of ['N', 'E', 'O', 'A', 'C']) {
    const p = path.join(cfg.ROOT, 'server/data/bank/' + d + '.json');
    push(fs.existsSync(p) ? 'ok' : 'err', 'بانک', d + '.json');
  }

  // ۲) محیط اجرا
  const nodeMajor = Number(String(process.version).replace('v', '').split('.')[0]);
  push(nodeMajor >= 16 ? 'ok' : 'err', 'Node.js', process.version + (nodeMajor >= 16 ? ' (مطلوب ≥16)' : ' — نسخه ۱۶ به بالا لازم است'));
  push(typeof process.env.NODE_ENV === 'string' ? 'ok' : 'warn', 'NODE_ENV', process.env.NODE_ENV || '(تنظیم‌نشده)');
  push('ok', 'ساعت سرور', new Date().toISOString() + ' | offset=' + (-new Date().getTimezoneOffset()) + ' دقیقه');
  push(os.totalmem() > 256 * 1048576 ? 'ok' : 'warn', 'حافظه کل', Math.round(os.totalmem() / 1048576) + ' MB | آزاد ' + Math.round(os.freemem() / 1048576) + ' MB');
  push('ok', 'پلتفرم', process.platform + '/' + process.arch);

  // ۳) فایل‌سیستم
  const w = cfg.isWritable();
  push(w ? 'ok' : 'err', 'مجوز نوشتن data', c.dataDir + (w ? ' نوشتنی است' : ' — نوشتنی نیست (chmod 755)'));
  push(fs.existsSync(c.configFile) ? 'ok' : 'warn', 'کانفیگ', c.configFile + (fs.existsSync(c.configFile) ? '' : ' — هنوز نصب کامل نشده (/install)'));
  let freeMb = null;
  try { const st = fs.statfsSync ? fs.statfsSync(c.dataDir) : null; if (st) freeMb = Math.round(st.bavail * st.bsize / 1048576); } catch (e) { /* بی‌ضرر */ }
  if (freeMb != null) push(freeMb > 200 ? 'ok' : 'warn', 'فضای دیسک', freeMb + ' MB آزاد');
  const guard = path.join(c.dataDir, '.htaccess');
  push(fs.existsSync(guard) ? 'ok' : 'warn', 'محافظت data', fs.existsSync(guard) ? '.htaccess + index.html' : 'فایل محافظ نیست — روی هاست shared دستی اضافه کنید');

  // ۴) امنیت
  push((c.secret || '').length >= 32 ? 'ok' : 'warn', 'کلید امضا (JWT)', 'طول ' + ((c.secret || '').length || 0) + (String(c.secret).indexOf('dev-secret') === 0 ? ' — مقدار پیش‌فرض! در پروداکشن تغییر کند' : ''));
  push((c.reportSecret || '').length >= 32 ? 'ok' : 'warn', 'کلید گزارش', 'طول ' + ((c.reportSecret || '').length || 0));
  push(c.secureCookies ? 'ok' : 'warn', 'کوکی امن (HTTPS)', c.secureCookies ? 'فعال' : 'غیرفعال — فقط با HTTPS فعال‌شده روی دامنه اصلی استفاده شود');
  push(c.env === 'production' ? 'ok' : 'warn', 'محیط', c.env);
  push(c.installed === true ? 'ok' : 'warn', 'وضعیت نصب', c.installed ? 'نصب کامل شده' : 'ویزارد /install تکمیل نشده');

  // ۵) دیتابیس و محتوا
  let reachable = false, dbErr = null, version = null;
  try { reachable = await db.ping(); if (db.driver() === 'mysql') { const rr = await db.raw('SELECT VERSION() v'); version = rr[0] && rr[0].v; } } catch (e) { dbErr = e.message; }
  push(reachable ? 'ok' : 'err', 'دیتابیس (' + db.driver() + ')', reachable ? 'پاسگو' : 'پاسگو نیست — ' + (dbErr || '') + (db.driver() === 'mysql' ? ' | host=' + c.mysql.host + ' db=' + c.mysql.database : ''));
  const counts = {};
  if (reachable) {
    for (const t of ['items', 'tests', 'forms', 'packages', 'users', 'centers', 'sessions', 'clients', 'reports']) {
      counts[t] = await db[t].count({}).catch(() => -1);
    }
    const D = DATA.defs();
    push(counts.items >= D.items.length ? 'ok' : 'warn', 'آیتم‌های بانک', counts.items + '/' + D.items.length + (counts.items < D.items.length ? ' — npm run seed اجرا شود' : ''));
    push(counts.tests >= 1 ? 'ok' : 'err', 'آزمون', counts.tests);
    push(counts.forms >= 4 ? 'ok' : 'warn', 'فرم‌ها', counts.forms);
    push(counts.packages >= 3 ? 'ok' : 'warn', 'بسته‌ها', counts.packages);
    push(counts.users >= 1 ? 'ok' : 'err', 'کاربران', counts.users);
    push('ok', 'جلسات / مراجعان / گزارش‌ها', counts.sessions + ' / ' + counts.clients + ' / ' + counts.reports);
    // سازگاری بانک با موتور: هر دامنه باید آیتم کافی داشته باشد
    const byDomain = {};
    for (const d of ['N', 'E', 'O', 'A', 'C']) byDomain[d] = await db.items.count({ where: { domain: d, kind: 'normal', status: 'active' } }).catch(() => -1);
    const low = Object.entries(byDomain).filter(([, n]) => n < 20).map(([k, n]) => k + '=' + n);
    push(low.length ? 'err' : 'ok', 'توزیع دامنه‌ها', Object.entries(byDomain).map(([k, n]) => k + ':' + n).join('  ') + (low.length ? ' — برای آزمون تطبیقی کم است' : ''));
    const att = await db.items.count({ where: { kind: 'attention', status: 'active' } }).catch(() => -1);
    const sd = await db.items.count({ where: { kind: 'validity_sd', status: 'active' } }).catch(() => -1);
    push(att >= 3 && sd >= 6 ? 'ok' : 'warn', 'آیتم‌های کنترل', 'توجه ' + att + ' | سازگاری ' + sd);
    if (db.driver() === 'mysql') push('ok', 'نسخه MySQL', version + ' | پیشوند ' + c.mysql.prefix);
  }

  // ۶) وابستگی‌ها
  for (const m of PACKAGES) {
    let ok = true;
    try { require.resolve(m); } catch (e) { ok = false; }
    push(ok ? 'ok' : 'err', 'پکیج npm', m + (ok ? '' : ' نصب نیست — npm install --production'));
  }

  const errors = checks.filter((x) => x.level === 'err').length;
  const warn = checks.filter((x) => x.level === 'warn').length;
  const okCount = checks.length - errors - warn;
  const order = { err: 0, warn: 1, ok: 2 };
  checks.sort((a, b) => order[a.level] - order[b.level]);

  return {
    app: { name: c.appName, version: c.installed ? 'installed' : 'not-installed', driver: db.driver(), env: c.env, base_url: c.baseUrl || '(تنظیم‌نشده)' },
    runtime: { node: process.version, platform: process.platform, arch: process.arch, pid: process.pid, uptime_sec: Math.round(process.uptime()), memory_mb: Math.round(process.memoryUsage().rss / 1048576), os_mem_mb: Math.round(os.totalmem() / 1048576), locale: Intl.DateTimeFormat().resolvedOptions().locale },
    clock: { server_utc: new Date().toISOString(), epoch: Math.floor(Date.now() / 1000), note: 'برای اعتبارسنجی زمان QR و تایمر آزمون ضروری است' },
    database: { driver: db.driver(), reachable, version, error: dbErr, host: c.mysql && c.mysql.host, name: c.mysql && c.mysql.database, prefix: c.mysql && c.mysql.prefix },
    content: { tests: counts.tests, forms: counts.forms, items: counts.items, packages: counts.packages, users: counts.users, sessions: counts.sessions },
    filesystem: { writable: w, data_dir: c.dataDir, config_file: c.configFile, free_mb: freeMb },
    security: { jwt_secret_len: (c.secret || '').length, report_secret_len: (c.reportSecret || '').length, secure_cookies: !!c.secureCookies, weak_secret: (c.secret || '').length < 32 },
    counts,
    checks,
    summary: { ok: okCount, warn, errors, level: errors ? 2 : warn ? 1 : 0 },
  };
}

module.exports = { run, REQUIRED_FILES, PACKAGES };
