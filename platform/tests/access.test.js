'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { canAccessCenter } = require('../src/middleware/auth');
const { safeNext } = require('../src/routes/auth');

test('جداسازی مراکز: کاربر فقط به داده مرکز خودش دسترسی دارد', () => {
  const u = { role: 'center_staff', center_id: 7 };
  assert.equal(canAccessCenter(u, 7), true);
  assert.equal(canAccessCenter(u, 8), false);
  assert.equal(canAccessCenter(u, null), false);
});

test('جداسازی مراکز: مدیر مرکز هم فقط مرکز خودش را می‌بیند', () => {
  const u = { role: 'center_admin', center_id: 3 };
  assert.equal(canAccessCenter(u, 4), false);
});

test('ابرمدیر به همه مراکز دسترسی دارد', () => {
  assert.equal(canAccessCenter({ role: 'super_admin', center_id: null }, 99), true);
});

test('بدون کاربر هیچ دسترسی داده نمی‌شود', () => {
  assert.equal(canAccessCenter(null, 1), false);
});

test('safeNext: مسیرهای داخلی مجازند', () => {
  assert.equal(safeNext('/center/patients'), '/center/patients');
});

test('safeNext: ریدایرکت به دامنه خارجی بسته است', () => {
  assert.equal(safeNext('//evil.example'), '/');
  assert.equal(safeNext('/\\evil.example'), '/');
  assert.equal(safeNext('https://evil.example'), '/');
  assert.equal(safeNext(undefined), '/');
});
