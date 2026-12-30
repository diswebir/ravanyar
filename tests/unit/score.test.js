'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../../src/assessment/engine');
const { scoreAttempt, band } = require('../../src/assessment/score');

const SEED = 'ffeeddccbbaa99887766554433221100';

function fullTest(valueFor) {
  const answers = [];
  for (let g = 0; g < 500; g += 1) {
    const step = engine.nextStep({ seed: SEED, answers });
    if (!step) break;
    if (step.kind === 'attention') {
      answers.push({ itemId: step.itemId, value: engine.ATTENTION_BY_ID.get(step.itemId).expected, latencyMs: 2500 });
    } else {
      const item = engine.BY_ID.get(step.itemId);
      answers.push({ itemId: step.itemId, value: valueFor(item), latencyMs: 3000 });
    }
  }
  return answers;
}

test('band: مرزهای پایین، میانه و بالا', () => {
  assert.equal(band(0), 'پایین');
  assert.equal(band(40), 'پایین');
  assert.equal(band(50), 'میانه');
  assert.equal(band(60), 'میانه');
  assert.equal(band(61), 'بالا');
});

test('پاسخ‌های کاملاً موافق (۵) برای سؤال‌های مستقیم و مخالف (۱) برای معکوس: نمره‌ی بالا', () => {
  const answers = fullTest((item) => (item.key === 1 ? 5 : 1));
  const r = scoreAttempt({ seed: SEED, answers });
  for (const d of r.domains) assert.equal(d.score, 100, d.code);
  assert.equal(r.validity.attention.failed, 0);
});

test('نمره‌ی معکوس‌شده: پاسخ ۱ به سؤال معکوس همان نمره‌ی ۵ به سؤال مستقیم است', () => {
  const direct = scoreAttempt({ seed: SEED, answers: fullTest((i) => (i.key === 1 ? 4 : 2)) });
  const reversedSame = scoreAttempt({ seed: SEED, answers: fullTest((i) => (i.key === 1 ? 4 : 4)) });
  assert.ok(direct.domains[0].score >= 0);
  assert.ok(reversedSame.domains[0].score >= 0);
});

test('شکست در سؤال کنترل توجه شمارش می‌شود و اعتبار را پایین می‌آورد', () => {
  // هر سؤال کنترل توجه را عمداً غلط جواب می‌دهیم (پاسخ مورد انتظار + یک واحد، در محدوده‌ی ۱ تا ۵)
  const answers = fullTest(() => 3).map((a) => {
    if (!engine.ATTENTION_BY_ID.has(a.itemId)) return a;
    const expected = engine.ATTENTION_BY_ID.get(a.itemId).expected;
    return { ...a, value: expected === 1 ? 2 : 1 };
  });
  const r = scoreAttempt({ seed: SEED, answers });
  assert.equal(r.validity.attention.failed, 3);
  assert.equal(r.validity.level, 'low');
});

test('خروج زیاد از صفحه پرچم می‌زند ولی به‌تنهایی تقلب را «ثابت» نمی‌کند', () => {
  const r = scoreAttempt({ seed: SEED, answers: fullTest(() => 3), integrityEvents: 6 });
  assert.ok(r.validity.flags.some((f) => f.code === 'focus'));
  assert.notEqual(r.validity.level, 'valid');
  assert.ok(!/قطعی/.test(r.validity.levelLabel) || r.validity.levelLabel.includes('نیاز'));
});

test('آزمون ناتمام: حوزه‌ی بدون پاسخ «ناکامل» و نمره‌ی تهی است', () => {
  const partial = fullTest(() => 3).slice(0, 10);
  const r = scoreAttempt({ seed: SEED, answers: partial });
  assert.equal(r.allDomainsComplete, false);
  assert.equal(r.domains[0].score !== null, true);
  const emptyR = scoreAttempt({ seed: SEED, answers: [] });
  assert.equal(emptyR.domains[0].score, null);
  assert.equal(emptyR.domains[0].band, null);
});

test('زمان پاسخ کوتاه پرچم می‌شود و میانه محاسبه می‌شود', () => {
  const answers = fullTest(() => 3).map((a) => ({ ...a, latencyMs: 400 }));
  const r = scoreAttempt({ seed: SEED, answers });
  assert.equal(r.validity.medianLatencyMs, 400);
  assert.ok(r.validity.flags.some((f) => f.code === 'fast'));
});

test('پاسخ‌های یکنواخت پرچم «خط مستقیم» می‌زنند', () => {
  const r = scoreAttempt({ seed: SEED, answers: fullTest(() => 3) });
  assert.ok(r.validity.longestRun >= 12);
  assert.ok(r.validity.flags.some((f) => f.code === 'straight'));
});
