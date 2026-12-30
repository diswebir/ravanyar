'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { tStats, levelOf } = require('../../src/engine/stats');

test('T-score: میانگین برابر هنجار → T=50 و سطح متوسط', () => {
  const s = tStats([3, 3, 3, 3], 3, 0.6);
  assert.equal(s.t, 50);
  assert.equal(s.level, 'mid');
});

test('T-score: پاسخ‌های بالا → سطح بالا؛ بازه‌ی اطمینان حول T قرار دارد', () => {
  const h = tStats([4, 5, 4, 5, 4, 5], 3, 0.6);
  assert.equal(h.level, 'high');
  assert.ok(h.ciLow < h.t && h.t < h.ciHigh);
  assert.ok(h.ciLow > 50);
});

test('کف انحراف معیار: sdFloor باعث می‌شود پاسخ یکنواخت دقت کاذب نداشته باشد', () => {
  const raw = tStats([3, 3, 3, 3], 3, 0.6, 1.96, 0);
  const floored = tStats([3, 3, 3, 3], 3, 0.6, 1.96, 1.0);
  assert.equal(raw.tSe, 0);
  assert.ok(floored.tSe > 0);
  assert.ok(floored.ciHigh - floored.ciLow > raw.ciHigh - raw.ciLow);
});

test('خطای استاندارد T با افزایش n کوچک‌تر می‌شود', () => {
  const small = tStats([1, 5, 2, 4], 3, 1, 1.96, 1);
  const big = tStats(Array.from({ length: 64 }, (_, i) => [1, 5, 2, 4][i % 4]), 3, 1, 1.96, 1);
  assert.ok(big.tSe < small.tSe);
});

test('بدون داده: سطح نامطمئن و مقادیر null', () => {
  const e = tStats([], 3, 0.6);
  assert.equal(e.level, 'uncertain');
  assert.equal(e.t, null);
  assert.equal(levelOf(null), 'uncertain');
  assert.equal(levelOf(44.9), 'low');
  assert.equal(levelOf(45), 'mid');
  assert.equal(levelOf(55.1), 'high');
});
