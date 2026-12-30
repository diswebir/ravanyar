'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const config = require('../../src/config');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ravan-cfg-'));
}

test('readDbConfig: فایل ناقص یا خراب را null برمی‌گرداند', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'config.json');
  assert.equal(config.readDbConfig(file), null);
  fs.writeFileSync(file, '{ not json');
  assert.equal(config.readDbConfig(file), null);
  fs.writeFileSync(file, JSON.stringify({ host: 'h', user: 'u' }));
  assert.equal(config.readDbConfig(file), null, 'نام پایگاه‌داده نداریم');
});

test('writeDbConfig و readDbConfig: رفت‌وبرگشت و مجوز فایل ۰۶۰۰', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'config.json');
  config.writeDbConfig(file, { host: 'localhost', port: 3306, user: 'u', password: 'p', database: 'd' });
  const cfg = config.readDbConfig(file);
  assert.equal(cfg.database, 'd');
  assert.equal(cfg.port, 3306);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  }
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')), [], 'فایل موقت نباید بماند');
});

test('getOrCreateSecret: یک بار ساخته و بعداً ثابت می‌ماند؛ متغیر محیطی اولویت دارد', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'session-secret');
  const first = config.getOrCreateSecret(file, undefined);
  assert.ok(first.length >= 64);
  assert.equal(config.getOrCreateSecret(file, undefined), first);
  const fromEnv = 'e'.repeat(40);
  assert.equal(config.getOrCreateSecret(file, fromEnv), fromEnv);
});

test('setup token: قالب XXXXXX-XXXXXX-XXXXXX و حذف پس از نصب', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'setup-token.txt');
  const token = config.getOrCreateSetupToken(file);
  assert.match(token, /^[0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6}$/);
  assert.equal(config.getOrCreateSetupToken(file), token);
  config.removeSetupToken(file);
  assert.equal(fs.existsSync(file), false);
});

test('storagePaths: پوشه‌ی storage کنار ریشه، یا مسیر دلخواه برای تست', () => {
  const p = config.storagePaths('/app');
  assert.equal(p.storage, path.join('/app', 'storage'));
  assert.equal(config.storagePaths('/app', '/tmp/x').config, path.join('/tmp/x', 'config.json'));
});
