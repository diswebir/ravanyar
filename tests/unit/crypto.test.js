'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { encrypt, decrypt, randomToken, sha256, safeEqual } = require('../../src/crypto');

describe('encryption at rest', () => {
  test('AES-256-GCM round trip', () => {
    const c = encrypt('09121234567', 'unit-test-key');
    assert.notEqual(c, '09121234567');
    assert.equal(decrypt(c, 'unit-test-key'), '09121234567');
  });
  test('detects tampering and wrong keys', () => {
    const c = encrypt('secret', 'k');
    const parts = c.split('.');
    parts[3] = Buffer.from('tampered').toString('base64');
    assert.throws(() => decrypt(parts.join('.'), 'k'));
    assert.throws(() => decrypt(c, 'other'));
  });
  test('empty values are stored as null', () => {
    assert.equal(encrypt('', 'k'), null);
    assert.equal(encrypt(null, 'k'), null);
  });
  test('refuses to run without a key', () => {
    assert.throws(() => encrypt('x', ''), /ENCRYPTION_KEY/);
  });
});

describe('tokens and comparisons', () => {
  test('random tokens are unique and URL-safe', () => {
    const a = randomToken();
    assert.notEqual(a, randomToken());
    assert.match(a, /^[A-Za-z0-9_-]+$/);
  });
  test('hashes are stable', () => {
    assert.equal(sha256('abc'), sha256('abc'));
    assert.notEqual(sha256('abc'), sha256('abd'));
  });
  test('safeEqual compares exactly', () => {
    assert.ok(safeEqual('abc', 'abc'));
    assert.ok(!safeEqual('abc', 'abd'));
    assert.ok(!safeEqual('abc', 'abcd'));
  });
});
