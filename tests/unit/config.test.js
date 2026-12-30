'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { parseEnvText } = require('../../src/config');

describe('.env parsing', () => {
  test('reads plain KEY=VALUE pairs and ignores comments', () => {
    const env = parseEnvText('# comment\nDB_NAME=xses\n\nPORT=3000\n');
    assert.equal(env.DB_NAME, 'xses');
    assert.equal(env.PORT, '3000');
  });

  test('round-trips values with quotes, hashes, spaces and backslashes (JSON strings)', () => {
    const values = { DB_PASSWORD: 'p"ss #word\\ x', SITE_NAME: 'مرکز «نمونه»' };
    const text = Object.entries(values).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join('\n');
    assert.deepEqual(parseEnvText(text), values);
  });

  test('keeps values that contain an equals sign', () => {
    assert.equal(parseEnvText('A=b=c').A, 'b=c');
  });
});
