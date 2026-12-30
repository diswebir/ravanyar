'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const f = require('../../lib/format');

test('dates are shown in the Jalali calendar', () => {
  // 2026-12-13 (Gregorian) is 22 Azar 1405 in the Persian calendar.
  const text = f.formatDate('2026-12-13T12:00:00Z');
  assert.match(text, /۱۴۰۵/);
  assert.match(text, /آذر/);
});

test('missing or invalid dates render as an em dash', () => {
  assert.equal(f.formatDate(null), '—');
  assert.equal(f.formatDate('not-a-date'), '—');
  assert.equal(f.formatDateTime(undefined), '—');
});

test('numbers use Persian digits', () => {
  assert.equal(f.formatNumber(300), '۳۰۰');
  assert.equal(f.formatNumber(undefined), '۰');
});

test('status labels and tones are defined for every invitation state', () => {
  for (const s of ['pending', 'started', 'completed', 'revoked', 'expired']) {
    assert.notEqual(f.statusLabel(s), s);
    assert.notEqual(f.statusTone(s), undefined);
  }
});

test('utcDateString returns a YYYY-MM-DD string in UTC', () => {
  assert.equal(f.utcDateString(new Date(Date.UTC(2026, 0, 2, 23, 0))), '2026-01-02');
});
