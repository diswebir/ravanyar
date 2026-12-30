'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const antiCheat = require('../src/middleware/antiCheat');

test('classifyTiming: پاسخ عادی پرچم ندارد', () => {
  assert.equal(antiCheat.classifyTiming(5), null);
  assert.equal(antiCheat.classifyTiming(120), null);
});

test('classifyTiming: پاسخ خیلی سریع و خیلی کند پرچم می‌خورد', () => {
  assert.equal(antiCheat.classifyTiming(0.4), 'timeout_low');
  assert.equal(antiCheat.classifyTiming(400), 'timeout_high');
});

test('classifyTiming: مقدار نامعتبر پرچم «زمان پایین» می‌گیرد', () => {
  assert.equal(antiCheat.classifyTiming(NaN), 'timeout_low');
  assert.equal(antiCheat.classifyTiming(-1), 'timeout_low');
});

test('isSessionExpired: جلسه بیش از سقف مدت منقضی است', () => {
  const old = new Date(Date.now() - antiCheat.MAX_SESSION_MS - 60000).toISOString();
  const fresh = new Date(Date.now() - 60000).toISOString();
  assert.equal(antiCheat.isSessionExpired(old), true);
  assert.equal(antiCheat.isSessionExpired(fresh), false);
  assert.equal(antiCheat.isSessionExpired(null), false);
});

test('FLAG_TYPES شامل رویدادهای اصلی و سقف پرچم معقول است', () => {
  for (const t of ['tab_switch', 'copy', 'paste', 'right_click', 'devtools']) {
    assert.ok(antiCheat.FLAG_TYPES.includes(t), t);
  }
  assert.ok(antiCheat.FLAG_LIMIT >= 3);
});

test('isExpiredSeconds: مبنای انقضا ثانیه‌های MySQL است (بدون وابستگی به منطقه زمانی Node)', () => {
  assert.equal(antiCheat.isExpiredSeconds(antiCheat.MAX_SESSION_MS / 1000 + 1), true);
  assert.equal(antiCheat.isExpiredSeconds(60), false);
  assert.equal(antiCheat.isExpiredSeconds(null), false);
});
