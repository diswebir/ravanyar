'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const security = require('../../lib/security');

test('opaque tokens are 256-bit, URL-safe and well formed', () => {
  const a = security.createOpaqueToken();
  const b = security.createOpaqueToken();
  assert.notEqual(a, b);
  assert.equal(a.length, 43);
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(security.isWellFormedToken(a), true);
  assert.equal(security.isWellFormedToken('short'), false);
  assert.equal(security.isWellFormedToken(undefined), false);
});

test('token hashes are deterministic SHA-256 hex and never equal the token', () => {
  const token = security.createOpaqueToken();
  const hash = security.hashOpaqueToken(token);
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.equal(hash, security.hashOpaqueToken(token));
  assert.notEqual(hash, token);
});

test('safeEqual compares strings without leaking length differences', () => {
  assert.equal(security.safeEqual('abc', 'abc'), true);
  assert.equal(security.safeEqual('abc', 'abd'), false);
  assert.equal(security.safeEqual('abc', 'abcd'), false);
  assert.equal(security.safeEqual(undefined, 'x'), false);
});

test('database identifiers accept only safe names', () => {
  assert.equal(security.validateDatabaseIdentifier('cpaneluser_assess-1'), true);
  assert.equal(security.validateDatabaseIdentifier('db; DROP TABLE users'), false);
  assert.equal(security.validateDatabaseIdentifier('a'.repeat(65)), false);
  assert.equal(security.validateDatabaseIdentifier(''), false);
});
