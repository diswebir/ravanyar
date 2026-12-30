'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildBank, domainItems, isValidityId } = require('../../src/engine/bank');

test('بانک: ۳۰۰ آیتم NEO + کنترل‌های اعتبار؛ شناسه‌ها یکتا', () => {
  const all = buildBank({ includeReview: true });
  const neo = all.filter((i) => !isValidityId(i.id));
  assert.equal(neo.length, 300);
  assert.equal(new Set(all.map((i) => i.id)).size, all.length);
});

test('بانک پیش‌فرض: O6 (review) حذف است؛ ۲۹۰ آیتم حوزه‌ای', () => {
  const items = domainItems(false);
  assert.equal(items.length, 290);
  assert.equal(items.filter((i) => i.domain === 'O').length, 50);
  assert.equal(items.filter((i) => i.domain === 'N').length, 60);
  assert.ok(!items.some((i) => i.facet === 'O6'));
});

test('هر آیتم حوزه کلید ±۱ و متن فارسی دارد', () => {
  for (const it of domainItems(false)) {
    assert.ok(it.key === 1 || it.key === -1, it.id);
    assert.ok(/[\u0600-\u06FF]/.test(it.text), `${it.id} متن فارسی ندارد`);
  }
});

test('کنترل‌های اعتبار جداگانه و بدون حوزه هستند', () => {
  const v = buildBank({ includeReview: false }).filter((i) => isValidityId(i.id));
  assert.ok(v.length >= 6);
  assert.ok(v.every((i) => i.domain === 'V' && i.key === 0));
  assert.ok(v.some((i) => i.kind === 'infrequency'));
  assert.ok(v.some((i) => i.kind === 'consistency' && i.pair));
});
