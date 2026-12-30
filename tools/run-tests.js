#!/usr/bin/env node
'use strict';

/**
 * اجراکننده تست‌ها (سازگار با Node 18+ و بدون وابستگی به glob)
 *   node tools/run-tests.js                 همه سوییت‌ها
 *   node tools/run-tests.js unit            فقط tests/unit
 *   node tools/run-tests.js integration     فقط tests/integration
 *   node tools/run-tests.js package         فقط tests/package
 * کد خروج = ۰ اگر همه تست‌ها موفق باشند؛ در غیر این صورت ≠ ۰.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const TESTS_DIR = path.join(__dirname, '..', 'tests');
const SUITES = ['unit', 'integration', 'package'];

function findTests(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'helpers' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...findTests(full));
    else if (entry.name.endsWith('.test.js')) out.push(full);
  }
  return out.sort();
}

const arg = process.argv[2];
if (arg && !SUITES.includes(arg)) {
  console.error(`سوییت ناشناخته: ${arg}. یکی از ${SUITES.join(' | ')} را بدهید.`);
  process.exit(2);
}
const suites = arg ? [arg] : SUITES;
const files = suites.flatMap((s) => {
  const dir = path.join(TESTS_DIR, s);
  return fs.existsSync(dir) ? findTests(dir) : [];
});
if (!files.length) {
  console.error('هیچ فایل تستی پیدا نشد.');
  process.exit(2);
}

const rel = files.map((f) => path.relative(path.join(__dirname, '..'), f));
console.log(`▶ ${files.length} فایل تست (${suites.join(', ')})`);
const res = spawnSync(process.execPath, ['--test', ...rel], {
  cwd: path.join(__dirname, '..'),
  stdio: 'inherit',
  env: { ...process.env },
});
process.exit(res.status === null ? 1 : res.status);
