'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const adaptive = require('../../src/engine/adaptive');
const { buildReport, validity } = require('../../src/engine/scoring');
const { answerAll } = require('../helpers/answers');
const RULES = require('../../data/rules.json');

const flagCodes = (v) => v.flags.map((f) => f.code);

function completed(seed, pick, opts) {
  return answerAll(adaptive.createPlan({ seed }), pick, opts);
}

// پاسخ‌دهنده‌ی صادق: کنترل‌های غیرمحتمل را رد می‌کند و جفت‌های هم‌معنا را سازگار پاسخ می‌دهد.
const honest = (id, p) => {
  const it = adaptive.itemMap(false).get(id);
  if (it.kind === 'infrequency') return 1;
  if (it.kind === 'consistency') return it.id.endsWith('a') ? 4 : 2;
  return [2, 4, 3, 5, 1][Object.keys(p.answers).length % 5];
};

test('پاسخ‌دهنده‌ی صادق با زمان واقعی: وضعیت معتبر و بدون پرچم', () => {
  const plan = completed('clean', honest, { stepMs: 3000 });
  const v = validity(plan, 0);
  assert.equal(v.status, 'valid');
  assert.deepEqual(flagCodes(v), []);
});

test('پاسخ یکنواخت و خیلی سریع: نامعتبر با پرچم‌های long-run و too-fast', () => {
  const plan = completed('straight', () => 4, { stepMs: 400 });
  const v = validity(plan, 0);
  assert.equal(v.status, 'invalid');
  assert.ok(flagCodes(v).includes('long-run'));
  assert.ok(flagCodes(v).includes('too-fast'));
});

test('موافقت با همه‌ی گزاره‌ها (مثبت و منفی) پرچم acquiescence می‌گیرد', () => {
  const plan = completed('acq', () => 5, { stepMs: 3000 });
  const v = validity(plan, 0);
  assert.ok(flagCodes(v).includes('acquiescence') || flagCodes(v).includes('uniform'));
  assert.notEqual(v.status, 'valid');
});

test('خروج زیاد از تب: تعداد خروج‌ها پرچم و در آستانه‌ی نامعتبری، نامعتبر', () => {
  const plan = completed('tabs', honest, { stepMs: 3000 });
  const q = validity(plan, RULES.validity.tabSwitchQuestionable);
  assert.ok(flagCodes(q).includes('tab-switching'));
  assert.equal(q.flags.find((f) => f.code === 'tab-switching').level, 'questionable');
  const inv = validity(plan, RULES.validity.tabSwitchInvalid);
  assert.equal(inv.status, 'invalid');
});

test('شاخص‌های اعتبار شامل کنترل‌های صریح (infrequency و جفت‌های هم‌معنا) هستند', () => {
  const plan = completed('infreq', () => 5, { stepMs: 3000 });
  const v = validity(plan, 0);
  assert.equal(v.metrics.infrequencyAsked, 3);
  assert.equal(v.metrics.pairsAnswered, 3);
  assert.ok(v.metrics.infrequencyFails >= 2);
});

test('گزارش: ۵ حوزه، ۲۹ جنبه (بدون O6)، نسخه‌ی هنجار و هشدار', () => {
  const plan = completed('report', (id, p) => [2, 4, 3, 5, 1][Object.keys(p.answers).length % 5], { stepMs: 3000 });
  const r = buildReport(plan, { tabSwitches: 0 });
  assert.deepEqual(Object.keys(r.domains).sort(), ['A', 'C', 'E', 'N', 'O']);
  assert.equal(Object.keys(r.facets).length, 29);
  assert.ok(!r.facets.O6);
  assert.equal(r.confidence, r.undecidedDomains.length ? 'partial' : 'complete');
  assert.ok(r.norms.warning.length > 10);
  assert.match(r.norms.version, /PLACEHOLDER/);
});

test('گزارش: همه‌ی مقادیر عددی متناهی یا null هستند (بدون NaN)', () => {
  const plan = completed('finite', (id, p) => [1, 3, 5][Object.keys(p.answers).length % 3], { stepMs: 2000 });
  const r = buildReport(plan, { tabSwitches: 0 });
  const walk = (o) => {
    for (const v of Object.values(o)) {
      if (v !== null && typeof v === 'object') walk(v);
      else if (typeof v === 'number') assert.ok(Number.isFinite(v), `عدد نامتناهی: ${v}`);
    }
  };
  walk(r.domains);
  walk(r.facets);
  walk(r.validity.metrics);
});

test('گزارش: سطح هر حوزه‌ی تصمیم‌گرفته‌شده با باند T هماهنگ است (نه با پاسخ خام)', () => {
  const plan = completed('levels', (id, p) => [1, 2, 4, 5, 3, 5][Object.keys(p.answers).length % 6], { stepMs: 3000 });
  const r = buildReport(plan, { tabSwitches: 0 });
  for (const d of Object.values(r.domains)) {
    if (!d.decided) continue;
    const expected = d.t < 45 ? 'low' : d.t > 55 ? 'high' : 'mid';
    assert.equal(d.level, expected, `${d.code}: T=${d.t}`);
  }
});
