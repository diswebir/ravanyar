'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeFmt, ROLE_LABEL, STATUS_LABEL } = require('../../src/format');

test('تاریخ شمسی: ۲۰۲۶-۱۲-۱۳ در تهران ۲۲ آذر ۱۴۰۵ است', () => {
  const f = makeFmt('Asia/Tehran');
  assert.match(f.date('2026-12-13T12:00:00Z'), /۱۴۰۵/);
  assert.match(f.date('2026-12-13T12:00:00Z'), /آذر/);
});

test('مقادیر خالی یا نامعتبر خط تیره می‌شوند', () => {
  const f = makeFmt('Asia/Tehran');
  assert.equal(f.date(null), '—');
  assert.equal(f.dateTime('not-a-date'), '—');
});

test('منطقه زمانی نامعتبر به UTC برمی‌گردد و خطا نمی‌دهد', () => {
  assert.doesNotThrow(() => makeFmt('Mars/Olympus'));
});

test('برچسب‌های نقش و وضعیت فارسی هستند', () => {
  assert.equal(ROLE_LABEL.owner, 'مالک مرکز');
  assert.equal(STATUS_LABEL.in_progress, 'در حال آزمون');
});
