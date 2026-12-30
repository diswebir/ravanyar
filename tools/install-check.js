#!/usr/bin/env node
'use strict';
/**
 * Installer rehearsal — the gate that was missing.
 *
 *   node tools/install-check.js            run the wizard's schema+seed path
 *   node tools/install-check.js --twice    also prove re-running is idempotent
 *   node tools/install-check.js --json     machine-readable
 *
 * tests/http-smoke.js seeds its own rows and ignores DDL, so nothing else ever
 * executed `POST /install/schema`. This tool drives the *real* functions
 * (migrate.runMigrations, database/seeds/neo.js, plans.js, createAdmin,
 * createDemoCenter) against tests/fake-mysql.js and asserts:
 *
 *   • every migration statement parses and lands (47 tables)
 *   • the item bank reaches its expected size (295 items, 30 facets, norms…)
 *   • no statement names a MySQL reserved word as a column
 *   • round-trip count stays under the budget (hosts time out on chatty installs)
 *   • a second run changes no row counts
 */

const path = require('path');
const APP = path.join(__dirname, '..', 'app');
const { FakeMySQL } = require(path.join(__dirname, '..', 'tests', 'fake-mysql'));

const ARGV = process.argv.slice(2);
const TWICE = ARGV.indexOf('--twice') >= 0 || ARGV.indexOf('--idempotent') >= 0;
const JSON_OUT = ARGV.indexOf('--json') >= 0;

// A shared host with the DB on another box adds ~5-20 ms per round trip. The
// wizard step must stay well inside LiteSpeed's ~30-60 s request budget.
const TRIP_BUDGET = parseInt(process.env.XSES_TRIP_BUDGET || '400', 10);

// measured from the shipped bank/templates (install-check prints the real
// numbers; a drop below these means a seed loop stopped writing rows)
const EXPECT = {
  tests: 1, test_items: 295, test_params: 35, test_norms: 350, test_bands: 175,
  plans: 4, content_blocks: 281, users: 2, centers: 1
};

const out = [];
let failed = 0;
function say(msg, kind) { out.push({ msg, kind: kind || '' }); if (!JSON_OUT) console.log((kind === 'err' ? '  ✗ ' : kind === 'ok' ? '  ✓ ' : '    ') + msg); }
function bad(msg) { failed++; say(msg, 'err'); }

async function main() {
  const db = require(path.join(APP, 'src/core/db'));
  const config = require(path.join(APP, 'src/core/config'));
  const migrate = require(path.join(APP, 'src/core/migrate'));
  const install = require(path.join(APP, 'src/modules/install'));

  const engine = new FakeMySQL();
  const drv = engine.driver();
  db.setDriver(drv);
  // runSchema()/createAdmin() call the module-level db.* helpers, which use the
  // seam; the seed files call ctx.run/ctx.insert, which the client above serves.
  Object.assign(db, {
    all: drv.all, one: drv.one, value: drv.value, count: drv.count, run: drv.run,
    insert: drv.insert, tx: drv.tx, ping: async () => true
  });

  const push = (m, t) => { if (!JSON_OUT && process.env.XSES_VERBOSE) console.log('      · ' + String(m).slice(0, 100)); };

  /* --------------------------- 1. migrations ----------------------------- */
  say('اجرای مهاجرت‌ها از ' + path.relative(process.cwd(), install.MIG_DIR));
  let mig;
  try {
    mig = await migrate.runMigrations(install.MIG_DIR, push);
  } catch (e) {
    bad('مهاجرت شکست خورد: ' + e.message + (e.statement ? '\n      عبارت: ' + e.statement : ''));
    return finish();
  }
  const created = Object.keys(engine.tables).length;
  if (created < 40) bad('فقط ' + created + ' جدول ساخته شد (انتظار ≥ ۴۰)');
  else say('جدول‌ها ساخته شد: ' + created, 'ok');

  // every table a seed or module writes to must exist
  const required = ['tests', 'test_params', 'test_items', 'test_norms', 'test_bands', 'content_blocks',
    'report_templates', 'plans', 'plan_tests', 'install_meta', 'users', 'centers', 'clients',
    'subscriptions', 'notifications', 'audit_log', 'assessment_sessions', 'session_items', 'scores', 'reports'];
  const missing = required.filter((t) => !engine.tables[t]);
  if (missing.length) bad('جدول‌های مورد انتظار ساخته نشدند: ' + missing.join(', '));

  if (engine.errors.length) engine.errors.forEach((e) => bad('طی اجرای DDL/DML: ' + e));

  /* ------------------------------ 2. seeds -------------------------------- */
  say('کاشت بانک و طرح‌ها');
  for (const name of ['plans', 'neo']) {
    const mod = require(path.join(install.SEED_DIR, name + '.js'));
    try {
      await db.tx((c) => mod.seed(c, push));
      say('seed ' + name + ' اجرا شد', 'ok');
    } catch (e) {
      bad('seed ' + name + ' شکست خورد: ' + e.message);
      if (e.sql) bad('  عبارت مشکل‌دار: ' + String(e.sql).slice(0, 160));
    }
  }

  /* ------------------------- 3. admin + demo center ----------------------- */
  try {
    const adm = await install.createAdmin({ name: 'سرپرست', username: 'admin', email: 'a@example.com', password: 'XSES#Test2026' }, (m) => say('    ' + m));
    if (!adm || !adm.id) bad('حساب سرپرست ساخته نشد');
    else say('حساب سرپرست: id=' + adm.id, 'ok');
    const demo = await install.createDemoCenter((m) => say('    ' + m));
    if (!demo) bad('مرکز نمونه ساخته نشد');
  } catch (e) { bad('گام حساب‌ها شکست خورد: ' + e.message); }

  /* --------------------------- 4. row count claims ------------------------ */
  const counts = {};
  for (const t of Object.keys(EXPECT)) {
    try { counts[t] = await db.count('SELECT COUNT(*) AS c FROM ' + t); }
    catch (e) { counts[t] = -1; }
  }
  const wrong = Object.keys(EXPECT).filter((t) => counts[t] < EXPECT[t]);
  if (wrong.length) bad('سطرها کمتر از انتظار: ' + wrong.map((t) => t + '=' + counts[t] + '/' + EXPECT[t]).join('، '));
  else say('شمارش‌ها درست است: ' + Object.keys(EXPECT).map((t) => t + '=' + counts[t]).join(' '), 'ok');

  /* ------------------------- 5. round-trip budget ------------------------- */
  const trips = engine.roundTrips;
  if (trips > TRIP_BUDGET) bad('رفت‌وبرگشت با دیتابیس: ' + trips + ' (سقف ' + TRIP_BUDGET + ') — روی هاست با تأخیر این گام timeout می‌خورد. INSERTها را دسته‌ای کنید.');
  else say('رفت‌وبرگشت: ' + trips + ' (سقف ' + TRIP_BUDGET + ')', 'ok');

  /* ---------------------------- 6. idempotency ---------------------------- */
  if (TWICE) {
    const before = JSON.stringify(counts);
    try {
      await migrate.runMigrations(install.MIG_DIR, push);
      for (const name of ['plans', 'neo']) {
        const mod = require(path.join(install.SEED_DIR, name + '.js'));
        await db.tx((c) => mod.seed(c, push));
      }
      await install.createAdmin({ name: 'سرپرست', username: 'admin', email: 'a@example.com', password: 'XSES#Test2026', force: false }, () => {});
    } catch (e) { bad('اجرای دوم شکست خورد: ' + e.message); }
    const after = {};
    for (const t of Object.keys(EXPECT)) { try { after[t] = await db.count('SELECT COUNT(*) AS c FROM ' + t); } catch (e) { after[t] = -1; } }
    if (JSON.stringify(after) !== before) {
      bad('اجرای دوم تکراری creating کرد (نصب باید idempotent باشد):');
      Object.keys(EXPECT).forEach((t) => { if (after[t] !== counts[t]) bad('  ' + t + ': ' + counts[t] + ' → ' + after[t]); });
    } else say('اجرای دوم بدون تغییر شمارش‌ها (idempotent) ✓', 'ok');
  }

  if (engine.errors.length) { bad('خطاهای منجمدشده در طول اجرا: ' + engine.errors.length); engine.errors.slice(0, 8).forEach((e) => bad('   ' + e)); }

  return finish(counts, trips, created);
}

function finish(counts, trips, created) {
  db_reset();
  if (JSON_OUT) {
    console.log(JSON.stringify({ ok: !failed, failed, counts, trips, tables: created, checks: out }, null, 2));
  } else {
    console.log('\n' + (failed ? '✗ نصب (شبیه‌سازی‌شده) مشکل دارد — ' + failed + ' ایراد' : '✓ مسیر نصب (مهاجرت + کاشت + حساب‌ها) سالم است') + '\n');
  }
  process.exit(failed ? 1 : 0);
}

function db_reset() { try { require(path.join(APP, 'src/core/db')).setDriver(null); } catch (e) { /* ignore */ } }

main().catch((e) => { console.error('✗ ' + (e && e.stack || e)); process.exit(1); });
