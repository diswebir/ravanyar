'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const adaptive = require('../../src/engine/adaptive');
const { answerAll, answeredSequence } = require('../helpers/answers');
const RULES = require('../../data/rules.json');

const pickConst = (v) => () => v;
const pickAlt = () => {
  let k = 0;
  return () => [1, 5, 2, 4, 3][k++ % 5];
};

test('طرح: پیش‌فرض ۲۰ سؤال برای هر حوزه؛ جنبه‌ها به‌هم ریخته و حوزه‌ها کامل', () => {
  const plan = adaptive.createPlan({ seed: 'x1' });
  for (const d of adaptive.DOMAIN_ORDER) assert.equal(plan.domains[d].limit, RULES.defaultItemsPerDomain);
  assert.equal(plan.domains.O.order.length, 50);
  assert.equal(plan.domains.N.order.length, 60);
});

test('ترتیب: حداکثر ۲ سؤال متوالی از یک جنبه', () => {
  const plan = adaptive.createPlan({ seed: 'order-check' });
  const im = adaptive.itemMap(false);
  for (const d of adaptive.DOMAIN_ORDER) {
    const facets = plan.domains[d].order.map((id) => im.get(id).facet);
    let run = 1;
    for (let i = 1; i < facets.length; i++) {
      run = facets[i] === facets[i - 1] ? run + 1 : 1;
      assert.ok(run <= 2, `${d}: ${run} سؤال متوالی از ${facets[i]}`);
    }
  }
});

test('ترتیب قابل بازتولید است و با seed متفاوت فرق می‌کند', () => {
  const a = adaptive.createPlan({ seed: 'same' });
  const b = adaptive.createPlan({ seed: 'same' });
  const c = adaptive.createPlan({ seed: 'other' });
  assert.deepEqual(a.domains.N.order, b.domains.N.order);
  assert.notDeepEqual(a.domains.N.order, c.domains.N.order);
});

test('سرور فقط آیتم عرضه‌شده را می‌پذیرد؛ پاسخ تکراری و مقدار نامعتبر رد می‌شود', () => {
  const plan = adaptive.createPlan({ seed: 'strict' });
  const first = adaptive.serveNext(plan);
  assert.equal(adaptive.serveNext(plan), first, 'تا پاسخ داده نشده همان آیتم برمی‌گردد');
  assert.throws(() => adaptive.submitAnswer(plan, { itemId: 'N9-99', value: 3 }), (e) => e.code === 'ITEM_MISMATCH');
  assert.throws(() => adaptive.submitAnswer(plan, { itemId: first, value: 9 }), (e) => e.code === 'INVALID_VALUE');
  assert.throws(() => adaptive.submitAnswer(plan, { itemId: first, value: 2.5 }), (e) => e.code === 'INVALID_VALUE');
  adaptive.submitAnswer(plan, { itemId: first, value: 3 });
  assert.throws(() => adaptive.submitAnswer(plan, { itemId: first, value: 3 }), (e) => e.code === 'ITEM_MISMATCH', 'پاسخ تکراری');
});

test('اجرای کامل: پایان می‌یابد، سقف بانک رعایت می‌شود و کنترل‌های اعتبار پرسیده می‌شوند', () => {
  const plan = answerAll(adaptive.createPlan({ seed: 'full' }), pickAlt());
  assert.ok(adaptive.isComplete(plan));
  for (const d of adaptive.DOMAIN_ORDER) {
    const n = plan.domains[d].order.filter((id) => plan.answers[id]).length;
    assert.ok(n >= RULES.defaultItemsPerDomain && n <= plan.domains[d].order.length, `${d}: ${n}`);
  }
  const validityAnswered = plan.validity.order.filter((id) => plan.answers[id]).length;
  assert.equal(validityAnswered, plan.validity.order.length);
});

test('کنترل‌های اعتبار بین سؤال‌های اصلی پخش می‌شوند (نه در ابتدا یا انتها)', () => {
  const plan = answerAll(adaptive.createPlan({ seed: 'spread' }), pickAlt());
  const seq = answeredSequence(plan);
  const firstValidity = seq.findIndex((id) => id.startsWith('V-'));
  assert.equal(firstValidity, RULES.validityPositions[0], 'اولین کنترل بعد از پاسخ دهمین سؤال اصلی');
  const lastMain = seq.map((id, i) => (id.startsWith('V-') ? -1 : i)).filter((i) => i >= 0).pop();
  assert.ok(seq.findIndex((id) => id.startsWith('V-')) < lastMain, 'کنترل‌ها نباید همه در انتها باشند');
});

test('پاسخ‌های کاملاً بالا (معکوس‌شده) در ۲۰ سؤال قطعی می‌شوند: above-band', () => {
  const plan = adaptive.createPlan({ seed: 'high' });
  const im = adaptive.itemMap(false);
  answerAll(plan, (id) => (im.get(id).key === 1 ? 5 : 1));
  assert.equal(plan.domains.N.order.filter((id) => plan.answers[id]).length, 20);
  assert.equal(plan.domains.N.reason, 'above-band');
});

test('پاسخ‌های یکنواخت دقت کاذب نمی‌سازند؛ حوزه زودتر از کف‌سقف قطعی نمی‌شود', () => {
  const plan = answerAll(adaptive.createPlan({ seed: 'const' }), pickConst(3));
  const nAnswered = plan.domains.N.order.filter((id) => plan.answers[id]).length;
  assert.ok(nAnswered > 20, `N فقط ${nAnswered} پاسخ دارد؛ انتظار بیش از ۲۰ به دلیل کف انحراف معیار`);
});

test('پاسخ‌های متغیر: حوزه تا قطعیت یا پایان بانک ادامه می‌یابد (تمدید ۵تایی)', () => {
  const plan = answerAll(adaptive.createPlan({ seed: 'extend' }), pickAlt());
  const extended = Object.values(plan.domains).some((d) => d.limit > RULES.defaultItemsPerDomain);
  assert.ok(extended, 'حداقل یک حوزه باید تمدید شده باشد');
  for (const d of Object.values(plan.domains)) {
    assert.equal((d.limit - RULES.defaultItemsPerDomain) % RULES.extensionBatch, 0, 'تمدید باید مضرب ۵ باشد');
  }
});

test('زمان پاسخ: rt دقیقاً فاصله‌ی عرضه تا پاسخ است', () => {
  const plan = adaptive.createPlan({ seed: 'rt' });
  const id = adaptive.serveNext(plan);
  const servedAt = plan.current.servedAt;
  const res = adaptive.submitAnswer(plan, { itemId: id, value: 4, now: servedAt + 1234 });
  assert.equal(res.rt, 1234);
  assert.equal(plan.answers[id].rt, 1234);
});
