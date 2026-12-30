'use strict';
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { config, isInstalled, ROOT, ENV_FILE } = require('../config');

/** Runs read-only diagnostics. Each check: { label, ok, level: 'ok'|'warn'|'error', detail }. */
async function runHealth() {
  const c = config();
  const checks = [];
  const add = (label, level, detail) => checks.push({ label, level, ok: level === 'ok', detail });

  const major = Number(process.versions.node.split('.')[0]);
  add('نسخه‌ی Node.js', major >= 18 ? 'ok' : 'error', process.versions.node + (major >= 18 ? '' : ' — حداقل ۱۸ لازم است'));
  add('فایل نصب (install.lock)', isInstalled() ? 'ok' : 'error', isInstalled() ? 'نصب کامل شده است.' : 'سامانه هنوز نصب نشده است؛ به /install بروید.');
  add('فایل .env', fs.existsSync(ENV_FILE) ? 'ok' : 'error', fs.existsSync(ENV_FILE) ? 'موجود است.' : 'فایل .env پیدا نشد.');
  add('کلید رمزنگاری', c.encKey.length >= 32 ? 'ok' : 'error', c.encKey.length >= 32 ? 'تنظیم شده است.' : 'ENCRYPTION_KEY تنظیم نشده یا کوتاه است.');
  const https = c.baseUrl.startsWith('https://');
  add('آدرس عمومی (HTTPS)', https ? 'ok' : 'warn', https ? c.baseUrl : `${c.baseUrl} — بدون HTTPS کوکی‌ها امن نیستند و QR برای عموم مناسب نیست.`);

  let writable = true;
  try {
    const f = path.join(ROOT, 'storage', '.write-test');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, 'ok');
    fs.unlinkSync(f);
  } catch (_) { writable = false; }
  add('نوشتن در پوشه‌ی storage', writable ? 'ok' : 'error', writable ? 'OK' : 'پوشه‌ی storage قابل نوشتن نیست (مجوز 755/775).');
  add('ماژول‌های نصب‌شده', fs.existsSync(path.join(ROOT, 'node_modules', 'mysql2')) ? 'ok' : 'error',
    fs.existsSync(path.join(ROOT, 'node_modules', 'mysql2')) ? 'OK' : 'node_modules کامل نیست.');

  let dbVersion = null;
  try {
    const row = await db.one('SELECT VERSION() AS v');
    dbVersion = row.v;
    add('اتصال به MySQL', 'ok', `${dbVersion} · ${c.db.host}:${c.db.port} / ${c.db.name}`);
  } catch (e) {
    add('اتصال به MySQL', 'error', `خطا: ${e.code || e.message}`);
  }

  if (dbVersion) {
    try {
      const { migrationFiles } = db;
      const applied = new Set((await db.query('SELECT name FROM schema_migrations')).map((r) => r.name));
      const pending = migrationFiles().filter((f) => !applied.has(f));
      add('migration ها', pending.length ? 'error' : 'ok', pending.length ? `اعمال‌نشده: ${pending.join(', ')}` : `همه‌ی ${applied.size} migration اعمال شده است.`);
    } catch (e) {
      add('migration ها', 'error', 'جدول schema_migrations پیدا نشد: ' + (e.code || e.message));
    }
    try {
      const sup = await db.one("SELECT COUNT(*) AS n FROM users WHERE role='super_admin'");
      add('مدیر اصلی سامانه', Number(sup.n) > 0 ? 'ok' : 'error', Number(sup.n) > 0 ? 'وجود دارد.' : 'مدیر اصلی ثبت نشده است.');
    } catch (_) { /* covered by migration check */ }
    try {
      const stale = await db.one("SELECT COUNT(*) AS n FROM assignments WHERE status='in_progress' AND started_at < NOW() - INTERVAL 1 DAY");
      if (Number(stale.n) > 0) add('آزمون‌های نیمه‌تمام قدیمی', 'warn', `${stale.n} آزمون بیش از ۲۴ ساعت نیمه‌کاره مانده است.`);
    } catch (_) { /* ignore */ }
  }

  const summary = {
    error: checks.filter((x) => x.level === 'error').length,
    warn: checks.filter((x) => x.level === 'warn').length,
  };
  return { checks, summary, at: new Date().toISOString() };
}

module.exports = { runHealth };
