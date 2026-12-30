'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'unit-test-secret-0123456789';
const { encrypt, decrypt, sha256, randomToken, safeEqual, ipHash } = require('../../src/security');

test('رمزنگاری توکن: رفت‌وبرگشت درست و متن رمزشده متفاوت', () => {
  const token = randomToken(32);
  const blob = encrypt(token);
  assert.notEqual(blob, token);
  assert.equal(decrypt(blob), token);
});

test('رمزنگاری: هر بار IV تازه (خروجی‌ها متفاوت)', () => {
  assert.notEqual(encrypt('same'), encrypt('same'));
});

test('رمزنگاری: دستکاری متن رمزشده رد می‌شود (GCM)', () => {
  const parts = encrypt('secret-token').split('.');
  const ct = Buffer.from(parts[2], 'base64url');
  ct[0] ^= 0x01;
  parts[2] = ct.toString('base64url');
  assert.throws(() => decrypt(parts.join('.')));
});

test('hash توکن قطعی است؛ توکن‌ها یکتا و طول کافی دارند', () => {
  assert.equal(sha256('abc'), sha256('abc'));
  assert.equal(sha256('abc').length, 64);
  assert.notEqual(randomToken(32), randomToken(32));
  assert.ok(randomToken(32).length >= 40);
});

test('مقایسه‌ی امن و hash IP', () => {
  assert.equal(safeEqual('abcd', 'abcd'), true);
  assert.equal(safeEqual('abcd', 'abce'), false);
  assert.equal(safeEqual('abc', 'abcd'), false);
  assert.equal(ipHash('1.2.3.4'), ipHash('1.2.3.4'));
  assert.notEqual(ipHash('1.2.3.4'), ipHash('1.2.3.5'));
  assert.equal(ipHash('1.2.3.4').length, 64);
});
