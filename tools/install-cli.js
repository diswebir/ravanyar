#!/usr/bin/env node
'use strict';
/**
 * Headless installer — the same code path as the web wizard, for VPS/CI/SSH users.
 *
 *   node tools/install-cli.js --db-host localhost --db-user u --db-pass p --db-name xses \
 *        --base-url https://portal.example.com --admin-user admin \
 *        --admin-pass 'Str0ng#Pass' --admin-email a@example.com [--demo] [--force]
 *
 *   node tools/install-cli.js --json config.json --force     # everything from a file
 *   node tools/install-cli.js --dry-run                       # preflight + schema plan only
 *
 * Why it exists: on shared cPanel hosting the wizard is the only option, but on a
 * VPS — or when a host kills the wizard's long schema step — running the installer
 * from the command line avoids HTTP request timeouts entirely and prints every
 * step. It calls the exported install functions, so there is no second
 * implementation to drift out of sync.
 */

const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'app');

const ARGV = process.argv.slice(2);
function opt(name, dflt) {
  const i = ARGV.indexOf('--' + name);
  if (i >= 0 && ARGV[i + 1] !== undefined && !ARGV[i + 1].startsWith('--')) return ARGV[i + 1];
  return dflt;
}
const flag = (n) => ARGV.indexOf('--' + n) >= 0;

const C = process.stdout.isTTY ? { g: '\x1b[32m', r: '\x1b[31m', y: '\x1b[33m', d: '\x1b[2m', x: '\x1b[0m' } : { g: '', r: '', y: '', d: '', x: '' };

function usage(msg) {
  if (msg) console.error(C.r + '✗ ' + msg + C.x);
  console.log([
    '',
    'usage: node tools/install-cli.js --db-host H --db-user U --db-pass P --db-name D \\',
    '         --base-url https://… --admin-user admin --admin-pass ' + "'…" + "' --admin-email a@b.c",
    '         [--app-name "…" --title "…" --timezone Asia/Tehran --pool 6 --ssl --demo --force --dry-run]',
    '       node tools/install-cli.js --json settings.json [--force] [--dry-run]',
    ''
  ].join('\n'));
  process.exit(msg ? 2 : 0);
}

function collect() {
  let base = {};
  const jf = opt('json', null);
  if (jf) {
    const p = path.resolve(jf);
    if (!fs.existsSync(p)) usage('فایل JSON پیدا نشد: ' + p);
    try { base = JSON.parse(fs.readFileSync(p, 'utf8')); }
    catch (e) { usage('JSON معتبر نیست: ' + e.message); }
  }
  const d = base.db || {};
  const a = base.admin || {};
  const cfg = {
    host: opt('db-host', d.host || base.dbHost || 'localhost'),
    port: Number(opt('db-port', d.port || base.dbPort || 3306)),
    user: opt('db-user', d.user || base.dbUser || ''),
    password: opt('db-pass', d.password || base.dbPassword || ''),
    database: opt('db-name', d.name || d.database || base.dbName || ''),
    ssl: flag('ssl') || !!d.ssl,
    create_database: flag('create-database') || !!base.createDatabase,
    name: opt('app-name', (base.app && base.app.name) || 'XSES'),
    title: opt('title', (base.app && base.app.title) || 'سامانه آزمون‌های روان‌شناسی'),
    baseUrl: opt('base-url', base.baseUrl || (base.app && base.app.baseUrl) || ''),
    timezone: opt('timezone', (base.app && base.app.timezone) || 'Asia/Tehran'),
    supportPhone: opt('support-phone', ''),
    supportEmail: opt('support-email', ''),
    retentionDays: Number(opt('retention-days', 3650)),
    pool: Number(opt('pool', 6)),
    name_a: opt('admin-name', a.name || 'سرپرست سامانه'),
    username: opt('admin-user', a.username || ''),
    password_a: opt('admin-pass', a.password || ''),
    email: opt('admin-email', a.email || ''),
    demo: flag('demo') || !!base.demo,
    force: flag('force') || !!base.force
  };
  return cfg;
}

function step(n, msg, kind) {
  const mark = kind === 'err' ? C.r + '✗' + C.x : kind === 'warn' ? C.y + '!' + C.x : C.g + '✓' + C.x;
  console.log(mark + ' [' + n + '] ' + msg);
}
function line(m, kind) {
  const p = kind === 'error' ? C.r + '   ✗ ' : kind === 'warn' ? C.y + '   ! ' : C.d + '     ';
  console.log(p + String(m).slice(0, 160) + C.x);
}

async function main() {
  if (flag('help')) usage();
  const cfg = collect();
  const dry = flag('dry-run');

  if (!dry) {
    const need = [['db-user', cfg.user], ['db-pass', cfg.password], ['db-name', cfg.database],
      ['base-url', cfg.baseUrl], ['admin-user', cfg.username], ['admin-pass', cfg.password_a], ['admin-email', cfg.email]];
    const missing = need.filter((x) => !x[1]).map((x) => x[0]);
    if (missing.length) usage('پارامتر لازم: ' + missing.join(', ') + '  (یا --json فایل بدهید)');
  }
  if (cfg.baseUrl && !/^https?:\/\//i.test(cfg.baseUrl)) usage('--base-url باید با http:// یا https:// شروع شود');

  // the app reads config from its own tree; point it there
  process.env.XSES_ROOT = process.env.XSES_ROOT || APP;
  const config = require(path.join(APP, 'src/core/config'));
  const db = require(path.join(APP, 'src/core/db'));
  const install = require(path.join(APP, 'src/modules/install'));
  const migrate = require(path.join(APP, 'src/core/migrate'));
  const logger = require(path.join(APP, 'src/core/logger'));

  console.log('\nXSES · نصب بدون مرورگر  ·  ' + (dry ? '(dry-run)' : config.paths.root) + '\n');

  /* 1 preflight */
  const pre = await install.preflight();
  pre.checks.forEach((c) => line((c.ok ? (c.level === 'warn' ? '! ' : '• ') : '✗ ') + c.note + (c.fix ? '  →  ' + c.fix : ''), c.ok ? (c.level === 'warn' ? 'warn' : '') : 'error'));
  if (!pre.ok) { console.log(C.r + '\n✗ پیش‌از‌پیش رد شد. ' + pre.checks.filter((c) => !c.ok && c.level !== 'warn').length + ' ایراد.\n' + C.x); process.exit(1); }
  step('1/5', 'محیط آماده است (' + pre.warnings + ' هشدار)');
  if (dry) {
    const list = await migrate.migrationList(install.MIG_DIR);
    list.forEach((f) => line(f.name + ' — ' + f.statements + ' گزاره، ' + Math.round(f.bytes / 1024) + ' KB'));
    console.log('\n(dry-run) هیچ چیزی نوشته نشد.\n');
    process.exit(0);
  }

  /* 2 database */
  const t = await install.testDatabase({
    host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password,
    database: cfg.database, ssl: cfg.ssl, create_database: cfg.create_database
  });
  (t.steps || []).forEach((s) => line(s.m, s.t));
  if (!t.ok) { console.log(C.r + '\n✗ دیتابیس: ' + (t.error || 'خطا') + '\n' + C.x); process.exit(1); }
  step('2/5', 'دیتابیس ' + cfg.database + ' — ' + (t.summary ? t.summary.version : ''));

  /* 3 config files */
  if (config.isInstalled() && !cfg.force) {
    console.log(C.r + '\n✗ سامانه نصب شده است (config/install.lock). برای ادامه --force بدهید.\n' + C.x);
    process.exit(1);
  }
  const w = install.writeConfig(cfg);
  step('3/5', 'تنظیمات نوشته شد: ' + w.files.join('، '));

  /* 4 schema + seeds */
  const t0 = Date.now();
  const sc = await install.runSchema((m, kind) => line(m, kind === 'info' ? '' : kind));
  step('4/5', 'ساختار و بانک در ' + ((Date.now() - t0) / 1000).toFixed(1) + ' ثانیه — ' + JSON.stringify(sc.counts));

  /* 5 admin */
  const adm = await install.createAdmin({ name: cfg.name_a, username: cfg.username, email: cfg.email, password: cfg.password_a, force: cfg.force }, line);
  let demo = null;
  if (cfg.demo) demo = await install.createDemoCenter(line);
  step('5/5', 'حساب سرپرست #' + adm.id + (adm.existed ? ' (موجود بود)' : ' ساخته شد') + (demo ? ' · مرکز نمونه #' + demo : ''));

  console.log('\n' + C.g + '✓ نصب کامل شد' + C.x);
  console.log('  ورود:   ' + cfg.baseUrl.replace(/\/+$/, '') + '/login  (' + cfg.username + ')');
  console.log('  کرون:   ' + cfg.baseUrl.replace(/\/+$/, '') + '/cron/run?token=' + C.d + '…از config/recovery-token.txt' + C.x);
  console.log('  سلامت:  ' + cfg.baseUrl.replace(/\/+$/, '') + '/readyz\n');
  console.log(C.y + '  اولین کار: رمز recovery را در جای امن نگه دارید و مرکز نمونه را در محیط واقعی حذف کنید.' + C.x + '\n');
  await db.close().catch(() => {});
  process.exit(0);
}

main().catch((e) => {
  console.error(C.r + '\n✗ ' + (e && e.message ? e.message : e) + C.x);
  if (e && e.statement) console.error('  عبارت: ' + String(e.statement).slice(0, 200));
  if (process.env.XSES_DEBUG && e && e.stack) console.error(e.stack);
  process.exit(1);
});
