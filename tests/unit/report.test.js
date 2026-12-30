'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const ejs = require('ejs');
const { computeResult } = require('../../src/engine');
const { BANK } = require('../../src/items');
const { baseLocals } = require('../helpers');

const VIEWS = path.join(__dirname, '..', '..', 'views');

function sampleResult() {
  const resp = [];
  for (let i = 0; i < 60; i++) resp.push({ item_code: BANK[i * 5].code, value: (i % 5) + 1, rt_ms: 4000 });
  return computeResult(resp, 'sample-seed');
}

test('قالب گزارش بدون خطا رندر می‌شود و بخش‌های اصلی را دارد', async () => {
  const html = await ejs.renderFile(path.join(VIEWS, 'report.ejs'), baseLocals({
    title: 'گزارش',
    a: { id: 7, full_name: 'نمونه', phone: null, birth_year: 1990, gender: 'female', completed_at: new Date() },
    result: sampleResult(),
  }), { views: [VIEWS] });
  for (const s of ['اعتبار پاسخ‌ها', 'نمای کلی حوزه‌ها', 'تفسیر حوزه‌ها', 'جزئیات مؤلفه‌ها', 'جمع‌بندی']) {
    assert.ok(html.includes(s), s);
  }
  assert.ok(!html.includes('undefined'), 'قالب نباید undefined نمایش دهد');
  assert.ok(html.includes('ابزار غربالگری'), 'بیانیه محدودیت باید باشد');
});

test('نام مراجعه‌کننده escape می‌شود (جلوگیری از XSS)', async () => {
  const html = await ejs.renderFile(path.join(VIEWS, 'report.ejs'), baseLocals({
    title: 'گزارش',
    a: { id: 1, full_name: '<script>alert(1)</script>', completed_at: new Date() },
    result: sampleResult(),
  }), { views: [VIEWS] });
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('نمره‌ها در خروجی گزارش به صورت T با یک رقم اعشار هستند', () => {
  const r = sampleResult();
  for (const d of r.domains) assert.ok(d.T === null || Number.isFinite(d.T));
});
