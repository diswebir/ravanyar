'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseEnv } = require('../src/config');

test('parseEnv: مقدار JSON-quoted با کاراکترهای ویژه بدون تغییر برمی‌گردد', () => {
  const secret = 'p@ss #1 "quoted" \\ back\\slash ی';
  const text = `DB_PASS=${JSON.stringify(secret)}\nSITE_NAME=${JSON.stringify('مرکز «آزمون» ۱')}`;
  const env = parseEnv(text);
  assert.equal(env.DB_PASS, secret);
  assert.equal(env.SITE_NAME, 'مرکز «آزمون» ۱');
});

test('parseEnv: خط‌های خالی و کامنت نادیده گرفته می‌شوند', () => {
  const env = parseEnv('# comment\n\nA=1\nB=\'two\'\n');
  assert.deepEqual(env, { A: '1', B: 'two' });
});

test('parseEnv: مقدار ناقص JSON به‌صورت امن خوانده می‌شود', () => {
  const env = parseEnv('X="broken');
  assert.equal(typeof env.X, 'string');
});
