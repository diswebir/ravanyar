'use strict';
// اجرای تست‌ها بدون وابستگی به نسخه Node (کار با Node 18 و بالاتر)
// استفاده:  node tests/run.js            → تست‌های واحد و HTTP (بدون MySQL)
//           node tests/run.js --db       → + تست یکپارچه با MySQL (نیازمند TEST_DB_* و نام دیتابیس شامل "test")
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const withDb = process.argv.includes('--db');

function collect(dir) {
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) out.push(...collect(p));
    else if (name.endsWith('.test.js')) out.push(p);
  }
  return out;
}

const root = path.join(__dirname);
let files = collect(root).filter((f) => withDb || !f.includes(`${path.sep}db${path.sep}`) && !f.endsWith('db.test.js'));
files = files.map((f) => path.relative(process.cwd(), f)).sort();

if (!files.length) {
  console.error('هیچ فایل تستی پیدا نشد.');
  process.exit(1);
}
console.log(`اجرای ${files.length} فایل تست${withDb ? ' (همراه با تست یکپارچه دیتابیس)' : ''}…`);
const r = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exit(r.status === null ? 1 : r.status);
