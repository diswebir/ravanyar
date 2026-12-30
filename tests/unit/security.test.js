'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword, verifyPassword, passwordError, csrfOk, randomToken } = require('../../src/security');

test('سیاست رمز: کوتاه، فقط عددی و طولانی رد می‌شوند', () => {
  assert.ok(passwordError('short'));
  assert.ok(passwordError('1234567890'));
  assert.ok(passwordError('a'.repeat(201)));
  assert.equal(passwordError('Secure-pass-1'), null);
});

test('هش و تأیید رمز', () => {
  const h = hashPassword('Secure-pass-1');
  assert.notEqual(h, 'Secure-pass-1');
  assert.equal(verifyPassword('Secure-pass-1', h), true);
  assert.equal(verifyPassword('wrong-pass-123', h), false);
  assert.equal(verifyPassword(undefined, h), false);
});

test('CSRF: بدون توکن در سشن هیچ درخواستی پذیرفته نمی‌شود', () => {
  assert.equal(csrfOk({ body: { _csrf: 'x' }, session: {} }), false);
  assert.equal(csrfOk({ body: {}, session: { csrf: 'x' } }), false);
  assert.equal(csrfOk({ body: { _csrf: 'abc' }, session: { csrf: 'abd' } }), false);
  assert.equal(csrfOk({ body: { _csrf: 'abc' }, session: { csrf: 'abc' } }), true);
});

test('توکن تصادفی: طول و یکتایی', () => {
  assert.equal(randomToken(24).length, 48);
  assert.notEqual(randomToken(24), randomToken(24));
});
