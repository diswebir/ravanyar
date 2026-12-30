'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseJsonCol } = require('../src/db/json');

test('ستون JSON که mysql2 از قبل تجزیه کرده (شیء/آرایه) بدون خطا برمی‌گردد', () => {
  assert.deepEqual(parseJsonCol({ sid: 1, user: { id: 2 } }, null), { sid: 1, user: { id: 2 } });
  assert.deepEqual(parseJsonCol([1, 2, 3], []), [1, 2, 3]);
});

test('رشته JSON هم پذیرفته می‌شود (سازگاری با TEXT)', () => {
  assert.deepEqual(parseJsonCol('[4,5]', []), [4, 5]);
});

test('مقدار خالی یا خراب، مقدار پیش‌فرض را برمی‌گرداند', () => {
  assert.equal(parseJsonCol(null, 'x'), 'x');
  assert.equal(parseJsonCol(undefined, 'y'), 'y');
  assert.equal(parseJsonCol('{broken', 'z'), 'z');
});
