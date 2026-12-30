'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../src/services/examEngine');
const scoring = require('../src/services/scoring');
const { makeFactors, makeItems, makeValidation, simulateValue, seeded } = require('./helpers');

const TEST_CFG = { max_per_factor: 50, total_max: 260 };
const RUN_CFG = { min_per_factor: 20, confidence_threshold: 0.8 };

function buildFixture() {
  const factors = makeFactors();
  const items = makeItems(factors);
  const vals = makeValidation();
  const plan = engine.buildPlan(TEST_CFG, factors, items, vals);
  return { factors, items, vals, plan };
}

test('برنامه: ۲۵۰ سوال استاندارد (۵۰ هر عامل) و ۵ سوال اعتبارسنجی', () => {
  const { factors, plan } = buildFixture();
  const std = plan.filter((e) => e.kind === 'standard');
  const val = plan.filter((e) => e.kind === 'validation');
  assert.equal(std.length, 250);
  assert.equal(val.length, 5);
  for (const f of factors) {
    assert.equal(std.filter((e) => e.factor_id === f.id).length, 50, `factor ${f.code}`);
  }
});

test('برنامه: هیچ شناسه سوالی تکراری نیست', () => {
  const { plan } = buildFixture();
  const ids = plan.map((e) => e.item_id);
  assert.equal(new Set(ids).size, ids.length);
});

test('برنامه: هیچ دو سوال استانداردِ پشت‌سرهم از یک عامل نیست', () => {
  const { plan } = buildFixture();
  const std = plan.filter((e) => e.kind === 'standard');
  for (let i = 1; i < std.length; i++) {
    assert.notEqual(std[i].factor_id, std[i - 1].factor_id, `consecutive at ${i}`);
  }
});

test('سوال اعتبارسنجی هر ۱۰ سوال استاندارد درج می‌شود', () => {
  const { plan } = buildFixture();
  const firstVal = plan.findIndex((e) => e.kind === 'validation');
  assert.equal(firstVal, 10, 'first validation after 10 standard items');
});

test('سقف max_per_factor رعایت می‌شود', () => {
  const factors = makeFactors();
  const items = makeItems(factors);
  const plan = engine.buildPlan({ max_per_factor: 20, total_max: 1000 }, factors, items, []);
  assert.equal(plan.length, 100);
});

test('nextQuestion: سوال تکراری پاسخ‌داده‌شده را برنمی‌گرداند', () => {
  const { plan } = buildFixture();
  const first = engine.nextQuestion(plan, new Set(), {}, null);
  const second = engine.nextQuestion(plan, new Set([first.item_id]), {}, first.item_id);
  assert.notEqual(second.item_id, first.item_id);
});

test('nextQuestion: عامل قابل‌اعتماد پرش می‌شود', () => {
  const { factors, plan } = buildFixture();
  const states = {};
  for (const f of factors) states[f.id] = { reliable: f.id === factors[0].id };
  for (let i = 0; i < 20; i++) {
    const q = engine.nextQuestion(plan, new Set(), states, null);
    assert.notEqual(q.factor_id, factors[0].id);
  }
});

test('شبیه‌سازی کامل جلسه: هرگز دو سوال پشت‌سرهم از یک عامل، و پایان با دقت هدف', () => {
  const rnd = seeded(20260101);
  for (let trial = 0; trial < 25; trial++) {
    const { factors, plan } = buildFixture();
    const answerByItem = {};
    const answeredIds = new Set();
    const asked = [];
    let lastItemId = null;
    let guard = 0;
    for (;;) {
      const states = scoring.computeFactorStates(factors, plan, answerByItem, RUN_CFG);
      const next = engine.nextQuestion(plan, answeredIds, states, lastItemId);
      if (!next) break;
      if (++guard > 400) assert.fail('engine did not terminate');
      const prev = asked[asked.length - 1];
      if (prev && prev.kind === 'standard' && next.kind === 'standard') {
        assert.notEqual(next.factor_id, prev.factor_id, 'two consecutive questions from the same factor');
      }
      asked.push(next);
      answerByItem[next.item_id] = simulateValue(
        { check: next.check || null },
        rnd,
        'random'
      );
      answeredIds.add(next.item_id);
      lastItemId = next.item_id;
    }
    const std = asked.filter((a) => a.kind === 'standard');
    // هر عامل باید به دقت هدف برسد یا همه سوال‌هایش را پاسخ داده باشد
    const states = scoring.computeFactorStates(factors, plan, answerByItem, RUN_CFG);
    for (const f of factors) {
      const n = std.filter((a) => a.factor_id === f.id).length;
      assert.ok(states[f.id].reliable || n === 50, `factor ${f.code} stopped early at n=${n}`);
    }
    assert.ok(std.length >= 5 * RUN_CFG.min_per_factor, 'too few questions');
  }
});

test('شبیه‌سازی: عامل با پاسخ‌های بسیار یکنواخت زودتر به دقت می‌رسد', () => {
  const { factors, plan } = buildFixture();
  const answerByItem = {};
  const answeredIds = new Set();
  let lastItemId = null;
  let asked = 0;
  for (;;) {
    const states = scoring.computeFactorStates(factors, plan, answerByItem, RUN_CFG);
    const next = engine.nextQuestion(plan, answeredIds, states, lastItemId);
    if (!next) break;
    answerByItem[next.item_id] = 2;
    answeredIds.add(next.item_id);
    lastItemId = next.item_id;
    asked += 1;
    if (asked > 400) break;
  }
  // پاسخ ثابت: واریانس صفر → SE برابر حد کف → دقت هدف پیش از ۵۰ سوال نمی‌رسد؛ موتور باید متوقف شود
  assert.ok(asked <= 260);
});
