'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const neoFFI = require('../src/services/neoFFI');

test('هر عامل دقیقاً ۵۰ سوال استاندارد و ۲۵ سوال معکوس دارد', () => {
  for (const f of neoFFI.FACTORS) {
    assert.equal(neoFFI.ITEMS[f.slug].length, 50, `${f.slug} items`);
    assert.equal(neoFFI.REVERSE_INDICES[f.slug].length, 25, `${f.slug} reverse`);
  }
});

test('هیچ سوال تکراری در یک عامل وجود ندارد', () => {
  for (const f of neoFFI.FACTORS) {
    const set = new Set(neoFFI.ITEMS[f.slug]);
    assert.equal(set.size, 50, `${f.slug} has duplicates`);
  }
});

test('متن سوال‌ها فارسی است: حروف لاتین و خط‌های بیگانه ندارد', () => {
  const all = Object.values(neoFFI.ITEMS).flat().concat(neoFFI.VALIDATION_ITEMS.map((v) => v.text)).join(' ');
  assert.equal((all.match(/[A-Za-z]/g) || []).length, 0, 'latin letters found');
  assert.equal((all.match(/[\u0E00-\u0E7F\u4E00-\u9FFF\u0400-\u04FF]/g) || []).length, 0, 'foreign script found');
});

test('ایندکس‌های معکوس در محدوده‌اند و یک‌درمیان نیستند (بالانس ترتیب)', () => {
  for (const f of neoFFI.FACTORS) {
    const rev = neoFFI.REVERSE_INDICES[f.slug];
    assert.ok(rev.every((i) => i >= 0 && i < 50));
    assert.equal(rev.length, new Set(rev).size);
  }
});

test('سوال‌های اعتبارسنجی: توجه، صداقت، سازگاری دوگانه و توجه دوم', () => {
  const checks = neoFFI.VALIDATION_ITEMS.map((v) => v.check);
  assert.deepEqual(checks, ['attention', 'honesty', 'consistency_a', 'consistency_b', 'attention2']);
  const att = neoFFI.VALIDATION_ITEMS.find((v) => v.check === 'attention');
  assert.equal(att.expected, 4);
  assert.equal(neoFFI.VALIDATION_ITEMS.find((v) => v.check === 'attention2').expected, 1);
});

test('مقیاس پاسخ پنج‌گزینه‌ای با مقادیر ۰ تا ۴', () => {
  assert.deepEqual(neoFFI.SCALE.map((s) => s.value), [0, 1, 2, 3, 4]);
});
