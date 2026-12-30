'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const security = require('../../src/security');
const box = require('../../src/crypto-box');

test('clean: کاراکترهای کنترلی حذف و طول محدود می‌شود', () => {
  assert.equal(security.clean('  سلام\u0000دنیا\n ', 50), 'سلام دنیا');
  assert.equal(security.clean('abcdef', 3), 'abc');
  assert.equal(security.clean(undefined), '');
  assert.equal(security.clean(null), '');
});

test('normalizeDigits: ارقام فارسی و عربی به لاتین تبدیل می‌شوند', () => {
  assert.equal(security.normalizeDigits('۰۹۱۲۳۴۵۶۷۸'), '09123456 78'.replace(' ', ''));
  assert.equal(security.normalizeDigits('٣٠ سال'), '30 سال');
});

test('isEmail: ایمیل معتبر و نامعتبر', () => {
  assert.equal(security.isEmail('a@b.co'), true);
  assert.equal(security.isEmail('a b@c.com'), false);
  assert.equal(security.isEmail('no-at-sign.com'), false);
  assert.equal(security.isEmail('x@y'), false);
});

test('passwordProblem: حداقل طول، برابری با ایمیل، و تکرار یک نویسه', () => {
  assert.match(security.passwordProblem('short', 'a@b.co'), /۱۰/);
  assert.match(security.passwordProblem('aaaaaaaaaaaa', 'a@b.co'), /تکراری/);
  assert.match(security.passwordProblem('user@example.com', 'user@example.com'), /ایمیل/);
  assert.equal(security.passwordProblem('a-strong-passphrase', 'a@b.co'), null);
});

test('hashToken: هش ثابت و بدون بازگشت به توکن خام', () => {
  const raw = security.randomToken(32);
  assert.equal(security.hashToken(raw), security.hashToken(raw));
  assert.equal(security.hashToken(raw).length, 64);
  assert.ok(!security.hashToken(raw).includes(raw));
});

test('safeEqual: مقایسه‌ی یکسان‌ساز و طول‌های متفاوت', () => {
  assert.equal(security.safeEqual('abc', 'abc'), true);
  assert.equal(security.safeEqual('abc', 'abd'), false);
  assert.equal(security.safeEqual('abc', 'abcd'), false);
});

test('randomToken: طول و تنوع', () => {
  const a = security.randomToken(32);
  const b = security.randomToken(32);
  assert.notEqual(a, b);
  assert.ok(a.length >= 40);
  assert.match(a, /^[A-Za-z0-9_-]+$/);
});

test('crypto-box: رمزگشایی درست و رد شدن دادهٔ دست‌کاری‌شده', () => {
  box.init('x'.repeat(64));
  const enc = box.encrypt('token-123');
  assert.equal(box.decrypt(enc), 'token-123');
  const [iv, tag, data] = enc.split('.');
  const flipped = data.slice(0, -2) + (data.slice(-2) === 'AA' ? 'BB' : 'AA');
  assert.throws(() => box.decrypt([iv, tag, flipped].join('.')));
});

test('crypto-box: کلید دیگر نمی‌تواند داده را باز کند', () => {
  box.init('a'.repeat(64));
  const enc = box.encrypt('secret');
  box.init('b'.repeat(64));
  assert.throws(() => box.decrypt(enc));
  box.init('a'.repeat(64));
});
