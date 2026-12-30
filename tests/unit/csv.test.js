'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { cell, toCsv } = require('../../src/csv');

test('خنثی‌سازی فرمول: مقدار شروع‌شده با = + - @ پیشوند ' + "'" + ' می‌گیرد', () => {
  // مقدار خام: =HYPERLINK("x") ← پیشوند ' و سپس escape گیومه و کوتیشن‌بندی
  assert.equal(cell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(cell('+1'), "'+1");
  assert.equal(cell('-2'), "'-2");
  assert.equal(cell('@sum'), "'@sum");
});

test('کاما، گیومه و خط جدید داخل سلول درست escape می‌شوند', () => {
  assert.equal(cell('a,b'), '"a,b"');
  assert.equal(cell('say "hi"'), '"say ""hi"""');
  assert.equal(cell('x\ny'), '"x\ny"');
});

test('null و undefined به سلول خالی تبدیل می‌شوند و فارسی دست‌نخورده می‌ماند', () => {
  assert.equal(cell(null), '');
  assert.equal(cell(undefined), '');
  assert.equal(cell('مریم'), 'مریم');
});

test('toCsv سطر سرتیتر و ردیف‌ها را با CRLF می‌سازد', () => {
  assert.equal(toCsv(['الف', 'ب'], [[1, 'x']]), 'الف,ب\r\n1,x\r\n');
});
