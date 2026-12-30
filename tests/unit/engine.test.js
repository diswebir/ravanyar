'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../../src/assessment/engine');
const { DOMAINS, ATTENTION_ITEMS, buildBank } = require('../../src/assessment/items');
const { CFG } = engine;

const SEED = '00112233445566778899aabbccddeeff';

/** پاسخ‌دهنده‌ی شبیه‌سازی‌شده با میانگین مشخص برای هر حوزه (بدون تصادف) */
function answerFor(item, means, noise = 0) {
  let raw = means[item.domain] + noise;
  if (item.key === -1) raw = 6 - raw;
  return Math.min(5, Math.max(1, Math.round(raw)));
}

/** اجرای کامل یک آزمون تا پایان؛ خروجی: پاسخ‌ها و مراحل */
function runTest(seed, means, { noiseFn = () => 0 } = {}) {
  const answers = [];
  const steps = [];
  for (let guard = 0; guard < 500; guard += 1) {
    const step = engine.nextStep({ seed, answers });
    if (!step) return { answers, steps, done: true };
    steps.push(step);
    if (step.kind === 'attention') {
      answers.push({ itemId: step.itemId, value: engine.ATTENTION_BY_ID.get(step.itemId).expected, latencyMs: 2500 });
    } else {
      const item = engine.BY_ID.get(step.itemId);
      answers.push({ itemId: step.itemId, value: answerFor(item, means, noiseFn()), latencyMs: 3500 });
    }
  }
  throw new Error('آزمون پایان نگرفت (احتمال حلقه‌ی بی‌نهایت)');
}

test('بانک: ۵ حوزه، ۲۵۰ سؤال، هر حوزه ۵۰ سؤال و شش جنبه', () => {
  assert.equal(DOMAINS.length, 5);
  const bank = buildBank();
  assert.equal(bank.length, 250);
  for (const d of DOMAINS) {
    assert.equal(d.facets.length, 6, `${d.code} باید شش جنبه داشته باشد`);
    const count = d.facets.reduce((s, f) => s + f.items.length, 0);
    assert.equal(count, 50, `${d.code} باید ۵۰ سؤال داشته باشد`);
  }
});

test('بانک: شناسه‌ها یکتا و کلید سؤال فقط ۱ یا -۱ است', () => {
  const bank = buildBank();
  const ids = new Set(bank.map((i) => i.id));
  assert.equal(ids.size, bank.length);
  for (const item of bank) {
    assert.ok([1, -1].includes(item.key), `کلید نامعتبر در سؤال ${item.id}`);
    assert.ok(item.text.length > 10 && item.text.length < 140, `طول متن سؤال ${item.id} باید کوتاه و ساده باشد`);
  }
});

test('بانک: هر جنبه یک جفت سازگاری دارد و هر جفت دقیقاً دو سؤال است', () => {
  const bank = buildBank();
  const pairs = new Map();
  for (const item of bank) {
    if (!item.pairId) continue;
    pairs.set(item.pairId, [...(pairs.get(item.pairId) || []), item.id]);
  }
  assert.equal(pairs.size, DOMAINS.length * 6);
  for (const ids of pairs.values()) assert.equal(ids.length, 2);
});

test('پیکربندی: ۲۰ سؤال اولیه، سقف ۵۰، و حداکثر دو سؤال پشت‌سرهم از یک حوزه', () => {
  assert.equal(CFG.initialPerDomain, 20);
  assert.equal(CFG.maxPerDomain, 50);
  assert.equal(CFG.maxRun, 2);
});

test('nextStep قطعی است: seed و پاسخ‌های یکسان همیشه همان سؤال را می‌دهند', () => {
  const means = { N: 3.9, E: 2.1, O: 3, A: 3.4, C: 2.8 };
  const a = runTest(SEED, means);
  const b = runTest(SEED, means);
  assert.deepEqual(a.steps, b.steps);
});

test('هیچ‌گاه بیش از دو سؤال پشت‌سرهم از یک حوزه پرسیده نمی‌شود', () => {
  let seed = 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let t = 0; t < 40; t += 1) {
    const means = { N: 1 + rnd() * 4, E: 1 + rnd() * 4, O: 1 + rnd() * 4, A: 1 + rnd() * 4, C: 1 + rnd() * 4 };
    const { steps } = runTest(`${t}`.padStart(32, '0'), means, { noiseFn: () => (rnd() - 0.5) * 4 });
    // سؤال‌های کنترل توجه دنباله‌ی حوزه را نمی‌شکنند (مثل خود موتور)
    let run = 0;
    let prev = null;
    for (const s of steps) {
      if (s.kind !== 'item') continue;
      run = s.domain === prev ? run + 1 : 1;
      prev = s.domain;
      assert.ok(run <= CFG.maxRun, `بیش از حد پشت‌سرهم در آزمون ${t}`);
    }
  }
});

test('هیچ سؤالی دوبار پرسیده نمی‌شود و هیچ حوزه‌ای از سقف نمی‌گذرد', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let t = 0; t < 25; t += 1) {
    const means = { N: 1 + rnd() * 4, E: 1 + rnd() * 4, O: 1 + rnd() * 4, A: 1 + rnd() * 4, C: 1 + rnd() * 4 };
    const { answers } = runTest(`a${t}`.padEnd(32, '0'), means, { noiseFn: () => (rnd() - 0.5) * 4 });
    const seen = new Set(answers.map((a) => a.itemId));
    assert.equal(seen.size, answers.length, 'سؤال تکراری');
    const perDomain = {};
    for (const a of answers) {
      const item = engine.BY_ID.get(a.itemId);
      if (item) perDomain[item.domain] = (perDomain[item.domain] || 0) + 1;
    }
    for (const [code, n] of Object.entries(perDomain)) {
      assert.ok(n <= CFG.maxPerDomain, `حوزه‌ی ${code} از سقف گذشت: ${n}`);
      assert.ok(n >= CFG.initialPerDomain, `حوزه‌ی ${code} کمتر از سؤال اولیه: ${n}`);
    }
  }
});

test('پاسخ‌های ثابت و سازگار با پایان سریع (۲۰ سؤال برای هر حوزه) همراه با سؤال‌های کنترل توجه', () => {
  const means = { N: 3, E: 3, O: 3, A: 3, C: 3 };
  const { answers, steps } = runTest(SEED, means, { noiseFn: () => 0 });
  const attention = steps.filter((s) => s.kind === 'attention');
  assert.equal(attention.length, ATTENTION_ITEMS.length, 'همه‌ی سؤال‌های کنترل توجه باید پرسیده شوند');
  const domainCount = answers.filter((a) => engine.BY_ID.has(a.itemId)).length;
  assert.ok(domainCount >= 100 && domainCount <= 250);
});

test('nextStep پس از پایان آزمون null برمی‌گرداند', () => {
  const { answers } = runTest(SEED, { N: 3, E: 3, O: 3, A: 3, C: 3 });
  assert.equal(engine.nextStep({ seed: SEED, answers }), null);
});

test('recodedValue سؤال معکوس را درست برمی‌گرداند', () => {
  const plus = { key: 1 };
  const minus = { key: -1 };
  assert.equal(engine.recodedValue(plus, 4), 4);
  assert.equal(engine.recodedValue(minus, 4), 2);
  assert.equal(engine.recodedValue(minus, 1), 5);
});

test('meanAndHalfWidth میانگین و بازه‌ی اطمینان را درست محاسبه می‌کند', () => {
  const s = engine.meanAndHalfWidth([3, 3, 3, 3]);
  assert.equal(s.mean, 3);
  assert.equal(s.halfWidth, 0);
  const t = engine.meanAndHalfWidth([1, 5]);
  assert.equal(t.mean, 3);
  assert.ok(t.halfWidth > 0);
});

test('decide: قبل از ۲۰ پاسخ «در انتظار»، و بدون دقت کافی هرگز «قطعی» نیست', () => {
  assert.equal(engine.decide({ n: 3, mean: 3, halfWidth: 1 }), 'pending');
  assert.equal(engine.decide({ n: 25, mean: 3, halfWidth: 0.9 }), 'open');
  assert.equal(engine.decide({ n: 40, mean: 3, halfWidth: 0.1 }), 'precise');
  assert.equal(engine.decide({ n: 50, mean: 3, halfWidth: 0.9 }), 'max_reached');
});

test('اگر فقط یک حوزه باقی مانده باشد، سؤال سوم پشت‌سرهم از آن پرسیده نمی‌شود', () => {
  // همه‌ی سؤال‌های حوزه‌های دیگر پاسخ داده شده‌اند
  const answers = [];
  for (const item of engine.BANK) {
    if (item.domain !== 'N') answers.push({ itemId: item.id, value: 3, latencyMs: 3000 });
  }
  let nRun = 0;
  for (let guard = 0; guard < 200; guard += 1) {
    const step = engine.nextStep({ seed: SEED, answers });
    if (!step) break;
    if (step.kind === 'attention') {
      answers.push({ itemId: step.itemId, value: engine.ATTENTION_BY_ID.get(step.itemId).expected, latencyMs: 2000 });
      continue;
    }
    assert.equal(engine.BY_ID.get(step.itemId).domain, 'N', 'فقط حوزه‌ی باقی‌مانده باید پرسیده شود');
    nRun += 1;
    assert.ok(nRun <= CFG.maxRun, 'سؤال سوم پشت‌سرهم از یک حوزه نباید پرسیده شود');
    answers.push({ itemId: step.itemId, value: 4, latencyMs: 3000 });
  }
  assert.equal(nRun, CFG.maxRun);
});
