'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { parseJsonCol } = require('../../src/utils/json');
const { splitSql } = require('../../src/migrate');
const { BizError } = require('../../src/errors');
const { fmtNum, fmtDate, LEVEL_FA, VALIDITY_FA } = require('../../src/utils/format');

test('parseJsonCol: رشته، آبجکت و مقدار خراب', () => {
  assert.deepEqual(parseJsonCol('["a"]'), ['a']);
  assert.deepEqual(parseJsonCol(['b']), ['b']);
  assert.deepEqual(parseJsonCol('bad', []), []);
  assert.deepEqual(parseJsonCol(null, {}), {});
});

test('مهاجرت: هر استیتمنت جدا و هر کدام CREATE TABLE است', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'migrations', '001_init.sql'), 'utf8');
  const stmts = splitSql(sql);
  assert.ok(stmts.length >= 10);
  for (const s of stmts) assert.match(s, /^CREATE TABLE/i);
});

test('خطای کسب‌وکار: کد، وضعیت HTTP و نمایش‌پذیر بودن', () => {
  const e = new BizError('CLIENT_QUOTA', 'سقف', 403);
  assert.equal(e.code, 'CLIENT_QUOTA');
  assert.equal(e.status, 403);
  assert.equal(e.expose, true);
  assert.ok(e instanceof Error);
});

test('قالب‌بندی اعداد و تاریخ فارسی', () => {
  assert.equal(fmtNum(null), '—');
  assert.match(fmtNum(1234.5, 1), /[۰-۹]/);
  assert.equal(fmtDate(null), '—');
  assert.match(fmtDate('1990-05-01'), /۱۳۶۹/);
  assert.equal(LEVEL_FA.uncertain, 'نامطمئن');
  assert.equal(VALIDITY_FA.invalid, 'نامعتبر');
});
