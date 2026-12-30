'use strict';

/**
 * ساخت بسته نهایی تحویل (installion/ravansanj-host-<version>.zip) + خلاصه
 * اجرا: npm run zip:all
 * بسته سورس جدا با npm run zip:source ساخته می‌شود (برای توسعه‌دهنده).
 */

const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { printHeader, fmtSize } = require('./zip-util');

function run(script) {
  execFileSync(process.execPath, [path.join(__dirname, script)], { stdio: 'inherit' });
}

function main() {
  printHeader('ساخت بسته نهایی تحویل');
  run('build-host-zip.js');

  printHeader('خلاصه نهایی');
  const dir = path.join(__dirname, '..', 'installion');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.zip'));
  let total = 0;
  for (const f of files.sort()) {
    const st = fs.statSync(path.join(dir, f));
    total += st.size;
    console.log(`   ${f.padEnd(38)} ${fmtSize(st.size).padStart(10)}`);
  }
  console.log(`   ${'مجموع'.padEnd(38)} ${fmtSize(total).padStart(10)}`);
  console.log('\n✅ آماده تحویل.');
}

main();
