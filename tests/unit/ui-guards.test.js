'use strict';

/**
 * نگهبان‌های رابط کاربری (ایستا، بدون اجرای سرور)
 *  - هیچ ایموجی در قالب‌ها نباشد (آیکون‌ها SVG هستند)
 *  - هر icon('نام') در قالب‌ها در فهرست آیکون‌ها تعریف شده باشد
 *  - لینک javascript: و اسکریپت درون‌خطی در قالب‌ها نباشد
 */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const { ICON_NAMES } = require('../../src/lib/icons');

function listFiles(dir, ext) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, ext));
    else if (entry.name.endsWith(ext)) out.push(full);
  }
  return out;
}

const views = listFiles(path.join(ROOT, 'views'), '.ejs');
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u;
// نشانه‌های تایپوگرافیک مجاز (نه تصویر)
const ALLOWED_GLYPHS = new Set(['✦', '✓', '✕', '←', '→', '!']);

test('قالب‌ها ایموجی ندارند (آیکون‌ها باید SVG باشند)', () => {
  const offenders = [];
  for (const file of views) {
    fs.readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        for (const ch of line.match(new RegExp(EMOJI.source, 'gu')) || []) {
          if (!ALLOWED_GLYPHS.has(ch)) offenders.push(`${path.relative(ROOT, file)}:${i + 1} ${ch}`);
        }
      });
  }
  assert.deepStrictEqual(offenders, []);
});

test('همه نام‌های icon() در قالب‌ها تعریف شده‌اند', () => {
  const missing = new Set();
  for (const file of views) {
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/icon\(\s*'([a-z-]+)'/g)) {
      if (!ICON_NAMES.includes(m[1])) missing.add(`${path.relative(ROOT, file)}: ${m[1]}`);
    }
  }
  assert.deepStrictEqual([...missing], []);
});

test('هیچ لینک javascript: و اسکریپت درون‌خطی در قالب‌ها نیست', () => {
  const bad = [];
  for (const file of views) {
    const src = fs.readFileSync(file, 'utf8');
    if (/href="javascript:/i.test(src)) bad.push(`${path.relative(ROOT, file)} javascript-href`);
    if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(src)) bad.push(`${path.relative(ROOT, file)} inline-script`);
  }
  assert.deepStrictEqual(bad, []);
});

test('تابع icon فقط نام‌های شناخته‌شده را SVG می‌کند', () => {
  const { icon } = require('../../src/lib/icons');
  assert.match(icon('dashboard'), /^<svg class="i" viewBox="0 0 24 24"/);
  assert.strictEqual(icon('no-such-icon'), '');
  assert.match(icon('lock', { cls: 'big' }), /class="i big"/);
});
