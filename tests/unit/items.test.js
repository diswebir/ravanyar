'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { FACETS, DOMAINS, BANK, ATTENTION, LIKERT } = require('../../src/items');

test('بانک: ۵ حوزه، ۳۰ مؤلفه، ۳۰۰ آیتم با کد یکتا', () => {
  assert.equal(Object.keys(DOMAINS).length, 5);
  assert.equal(FACETS.length, 30);
  assert.equal(BANK.length, 300);
  assert.equal(new Set(BANK.map((b) => b.code)).size, 300);
});

test('هر مؤلفه ۱۰ آیتم دارد و بین آیتم‌های مستقیم و معکوس تعادل نسبی هست', () => {
  for (const f of FACETS) {
    assert.equal(f.items.length, 10, f.code);
    const rev = f.items.filter((i) => i.reverse).length;
    assert.ok(rev >= 3 && rev <= 7, `${f.code} reverse=${rev}`);
  }
});

test('متن آیتم‌ها خالی نیست و علامت «-» در متن باقی نمانده', () => {
  for (const b of BANK) {
    assert.ok(b.text.length > 5, b.code);
    assert.ok(!b.text.startsWith('-'), b.code);
  }
});

test('سؤالات کنترلی و مقیاس ۵تایی', () => {
  assert.equal(ATTENTION.length, 3);
  for (const a of ATTENTION) assert.ok(a.expected >= 1 && a.expected <= 5);
  assert.deepEqual(LIKERT.map((l) => l.value), [1, 2, 3, 4, 5]);
});
