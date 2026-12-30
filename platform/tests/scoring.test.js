'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const scoring = require('../src/services/scoring');
const { makeFactors, makeItems, makeValidation } = require('./helpers');

function answersFor(factors, items, valueFn, validation = []) {
  const answers = items.map((it) => ({
    item_id: it.id,
    factor_id: it.factor_id,
    kind: 'standard',
    value: valueFn(it),
    reverse: it.keying === 'reverse',
  }));
  return answers.concat(validation);
}

test('سوال معکوس: پاسخ ۴ به معنای نمره صفر است و برعکس', () => {
  const factors = makeFactors();
  const items = makeItems(factors).filter((i) => i.factor_id === factors[0].id);
  const reverseItem = items.find((i) => i.keying === 'reverse');
  const normalItem = items.find((i) => i.keying === 'normal');
  const report = scoring.scoreSession({
    factors: [factors[0]],
    answers: [
      { item_id: reverseItem.id, factor_id: factors[0].id, kind: 'standard', value: 4, reverse: true },
      { item_id: normalItem.id, factor_id: factors[0].id, kind: 'standard', value: 4, reverse: false },
    ],
  });
  assert.equal(report.scores[factors[0].id].raw, 2, 'mean of keyed (0 and 4) = 2');
});

test('نمره نسبی: میانگین ۴ → ۱۰۰ و میانگین ۰ → ۰', () => {
  const factors = makeFactors();
  const items = makeItems(factors);
  const hi = scoring.scoreSession({ factors, answers: answersFor(factors, items.filter((i) => i.keying === 'normal'), () => 4) });
  assert.equal(hi.scores[factors[0].id].relative, 100);
  const lo = scoring.scoreSession({ factors, answers: answersFor(factors, items.filter((i) => i.keying === 'normal'), () => 0) });
  assert.equal(lo.scores[factors[0].id].relative, 0);
});

test('برچسب سطح: سه‌تایی ثابت (≤۳۳٫۳ پایین، ≤۶۶٫۶ متوسط، بالاتر بالا)', () => {
  assert.equal(scoring.levelOf(10).label, 'پایین');
  assert.equal(scoring.levelOf(50).label, 'متوسط');
  assert.equal(scoring.levelOf(90).label, 'بالا');
});

test('توضیح روش‌شناختی صراحتاً صدک هنجاری نبودن را می‌گوید', () => {
  assert.match(scoring.METHOD_NOTE, /صدک/);
});

test('اعتبار: پاسخ‌های معمولی و متنوع هشدار ندارند', () => {
  const factors = makeFactors();
  const items = makeItems(factors);
  let i = 0;
  const vals = [
    { check: 'attention', expected: 4, value: 4, kind: 'validation', item_id: 1 },
    { check: 'honesty', expected: null, value: 2, kind: 'validation', item_id: 2 },
    { check: 'consistency_a', expected: null, value: 3, kind: 'validation', item_id: 3, relatedFactor: 'A' },
    { check: 'consistency_b', expected: null, value: 3, kind: 'validation', item_id: 4, relatedFactor: 'A' },
    { check: 'attention2', expected: 1, value: 1, kind: 'validation', item_id: 5 },
  ];
  const report = scoring.scoreSession({
    factors,
    answers: answersFor(factors, items, () => (i++ % 5), vals),
  });
  assert.equal(report.warningsCount, 0);
  assert.equal(report.validity.status, 'valid');
});

test('اعتبار: شکست در سوال توجه هشدار می‌دهد', () => {
  const factors = makeFactors();
  const report = scoring.scoreSession({
    factors,
    answers: [{ check: 'attention', expected: 4, value: 0, kind: 'validation', item_id: 1 }],
  });
  assert.ok(report.warnings.some((w) => w.code === 'attention'));
});

test('اعتبار: ناسازگاری دو سوال هم‌معنی هشدار می‌دهد', () => {
  const factors = makeFactors();
  const report = scoring.scoreSession({
    factors,
    answers: [
      { check: 'consistency_a', expected: null, value: 0, kind: 'validation', item_id: 1, relatedFactor: 'A' },
      { check: 'consistency_b', expected: null, value: 4, kind: 'validation', item_id: 2, relatedFactor: 'A' },
    ],
  });
  assert.ok(report.warnings.some((w) => w.code === 'consistency'));
});

test('اعتبار: الگوی خط‌صاف (واریانس صفر با ≥۱۵ پاسخ) هشدار می‌دهد', () => {
  const factors = makeFactors();
  const items = makeItems(factors).filter((i) => i.factor_id === factors[0].id && i.keying === 'normal').slice(0, 20);
  const report = scoring.scoreSession({ factors, answers: answersFor(factors, items, () => 3) });
  assert.ok(report.warnings.some((w) => w.code === 'uniform'));
});

test('اطمینان: با افزایش تعداد پاسخ، دقت بالاتر می‌رود و به ۱ محدود است', () => {
  const few = scoring.computeConfidence([1, 2, 3, 2, 1, 2, 3, 2]);
  const many = scoring.computeConfidence(Array.from({ length: 200 }, (_, k) => (k * 7) % 5));
  assert.ok(many > few);
  assert.ok(many <= 1);
});

test('computeFactorStates: بدون پاسخ دقت صفر و عامل قابل‌اعتماد نیست', () => {
  const factors = makeFactors();
  const plan = [{ kind: 'standard', factor_id: factors[0].id, item_id: 1, reverse: false }];
  const states = scoring.computeFactorStates(factors, plan, {}, { min_per_factor: 20, confidence_threshold: 0.8 });
  assert.equal(states[factors[0].id].reliable, false);
  assert.equal(states[factors[0].id].n, 0);
});

test('makeValidation سازگار با ساختار کوئری است', () => {
  const v = makeValidation();
  assert.ok(v.every((x) => 'check' in x && 'expected' in x && 'relatedFactor' in x));
});
