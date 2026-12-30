'use strict';
/**
 * موتور تطبیقی آزمون NEO — کاملاً خالص (بدون دیتابیس/Express) و قابل تست.
 *
 * اصول:
 *  - تصمیم‌ها در سرور گرفته می‌شود؛ مرورگر فقط آیتم «فعلی» را می‌بیند.
 *  - فقط پاسخ به همان آیتمی پذیرفته می‌شود که سرور همین الان فرستاده است.
 *  - برای هر حوزه ۲۰ سؤال پیش‌فرض است؛ اگر نتیجه قطعی نشد، دسته‌های ۵تایی از انبار اضافه می‌شود.
 *  - سؤال‌های جنبه‌های مختلف درهم می‌آیند (حداکثر دو سؤال پشت‌سرهم از یک جنبه).
 *  - سؤال‌های کنترل اعتبار در موقعیت‌های ازپیش‌تعیین‌شده بین سؤال‌های اصلی قرار می‌گیرند.
 */
const { domainItems, itemMap, isValidityId } = require('./bank');
const { seededRandom, shuffle } = require('./random');
const { tStats } = require('./stats');
const { VALIDITY_ORDER } = require('../../data/validity_items');
const RULES = require('../../data/rules.json');
const NORMS = require('../../data/norms.json');

const DOMAIN_ORDER = ['N', 'E', 'O', 'A', 'C'];
const SCALE_MIN = 1;
const SCALE_MAX = 5;

class AnswerError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

function interleaveFacets(items, rnd) {
  const byFacet = {};
  for (const it of items) (byFacet[it.facet] = byFacet[it.facet] || []).push(it);
  const lists = Object.keys(byFacet).sort().map((f) => shuffle(byFacet[f], rnd));
  const out = [];
  for (let round = 0; ; round++) {
    let any = false;
    for (const i of shuffle(lists.map((_, idx) => idx), rnd)) {
      if (lists[i][round]) {
        out.push(lists[i][round]);
        any = true;
      }
    }
    if (!any) break;
  }
  return out;
}

/** طرح آزمون برای یک شرکت‌کننده (با seed قابل بازتولید). */
function createPlan({ seed, includeReview = false }) {
  const bank = domainItems(includeReview);
  const rnd = seededRandom(`${seed}|${RULES.version}`);
  const domains = {};
  for (const d of DOMAIN_ORDER) {
    const order = interleaveFacets(bank.filter((it) => it.domain === d), rnd).map((it) => it.id);
    domains[d] = {
      order,
      limit: Math.min(RULES.defaultItemsPerDomain, order.length),
      status: 'active',
      decided: false,
      reason: null,
    };
  }
  return {
    version: RULES.version,
    seed: String(seed),
    includeReview: !!includeReview,
    domains,
    validity: { order: VALIDITY_ORDER.slice(), next: 0 },
    answers: {}, // itemId -> { v, rt, seq }
    seq: 0,
    current: null, // { itemId, servedAt }
    startedAt: Date.now(),
  };
}

function domainAnswered(plan, d) {
  return plan.domains[d].order.filter((id) => plan.answers[id]);
}

function testAnsweredCount(plan) {
  return Object.keys(plan.answers).filter((id) => !isValidityId(id)).length;
}

/** پاسخ‌های معکوس‌شده‌ی یک حوزه (۱..۵، جهت یکسان: بالا = صفت بیشتر). */
function reversedValues(plan, d) {
  const im = itemMap(plan.includeReview);
  return domainAnswered(plan, d).map((id) => {
    const raw = plan.answers[id].v;
    return im.get(id).key === 1 ? raw : SCALE_MAX + SCALE_MIN - raw;
  });
}

/** آیا حوزه قطعی شده؟ بر اساس بازه‌ی اطمینان ۹۵٪ نسبت به باند ابهام و خطای استاندارد هدف. */
function evaluateDomain(plan, d) {
  const values = reversedValues(plan, d);
  const norm = NORMS.domains[d];
  const s = tStats(values, norm.mean, norm.sd, RULES.zCrit, RULES.minSd);
  let decided = false;
  let reason = 'pending';
  if (s.n >= RULES.minItemsBeforeDecision) {
    if (s.ciHigh < RULES.bandLow) { decided = true; reason = 'below-band'; }
    else if (s.ciLow > RULES.bandHigh) { decided = true; reason = 'above-band'; }
    else if (s.tSe <= RULES.targetStandardError) { decided = true; reason = 'precision'; }
  }
  return { decided, reason, stats: s };
}

/** پس از هر پاسخ، وضعیت حوزه را به‌روز می‌کند (افزودن سؤال اضافه یا پایان). */
function advance(plan, d) {
  const dom = plan.domains[d];
  if (dom.status !== 'active') return;
  const n = domainAnswered(plan, d).length;
  if (n >= dom.order.length) {
    const ev = evaluateDomain(plan, d);
    dom.status = 'done';
    dom.decided = ev.decided;
    dom.reason = ev.decided ? ev.reason : 'bank-exhausted';
    return;
  }
  if (n >= dom.limit) {
    const ev = evaluateDomain(plan, d);
    if (ev.decided) {
      dom.status = 'done';
      dom.decided = true;
      dom.reason = ev.reason;
    } else {
      dom.limit = Math.min(dom.limit + RULES.extensionBatch, dom.order.length);
      dom.reason = 'extended';
    }
  }
}

/** آیا اکنون باید یک سؤال کنترل اعتبار پرسیده شود؟ */
function dueValidityId(plan) {
  const v = plan.validity;
  if (v.next >= v.order.length) return null;
  const allDone = DOMAIN_ORDER.every((d) => plan.domains[d].status === 'done');
  const due = RULES.validityPositions[v.next];
  if (allDone || (due !== undefined && testAnsweredCount(plan) >= due)) return v.order[v.next];
  return null;
}

/** شناسه‌ی آیتم بعدی (بدون تغییر وضعیت). */
function nextItemId(plan) {
  const vid = dueValidityId(plan);
  if (vid) return vid;
  let best = null;
  let bestCount = Infinity;
  for (const d of DOMAIN_ORDER) {
    const dom = plan.domains[d];
    if (dom.status !== 'active') continue;
    const unanswered = dom.order.find((id) => !plan.answers[id]);
    if (!unanswered) continue;
    const count = domainAnswered(plan, d).length;
    if (count < bestCount) {
      best = unanswered;
      bestCount = count;
    }
  }
  return best;
}

/** آیتم را برای پاسخ‌دهنده «عرضه» می‌کند؛ اگر آیتمی فعال است همان را برمی‌گرداند. null یعنی تمام. */
function serveNext(plan, now = Date.now()) {
  if (plan.current) return plan.current.itemId;
  const id = nextItemId(plan);
  if (!id) return null;
  plan.current = { itemId: id, servedAt: now };
  return id;
}

/** ثبت پاسخ؛ فقط برای آیتم فعلی و مقدار ۱..۵ صحیح است. */
function submitAnswer(plan, { itemId, value, now = Date.now() }) {
  if (!plan.current || plan.current.itemId !== itemId) {
    throw new AnswerError('ITEM_MISMATCH', 'پاسخ خارج از ترتیب ارسال شد.');
  }
  const v = Number(value);
  if (!Number.isInteger(v) || v < SCALE_MIN || v > SCALE_MAX) {
    throw new AnswerError('INVALID_VALUE', 'مقدار پاسخ نامعتبر است.');
  }
  const rt = Math.max(0, now - plan.current.servedAt);
  plan.seq += 1;
  plan.answers[itemId] = { v, rt, seq: plan.seq };
  const item = itemMap(plan.includeReview).get(itemId);
  plan.current = null;
  if (isValidityId(itemId)) {
    plan.validity.next += 1;
  } else {
    advance(plan, item.domain);
  }
  return { rt, domain: item.domain, validity: isValidityId(itemId) };
}

function isComplete(plan) {
  return DOMAIN_ORDER.every((d) => plan.domains[d].status === 'done') && plan.validity.next >= plan.validity.order.length;
}

module.exports = {
  createPlan, serveNext, submitAnswer, isComplete, nextItemId, advance, evaluateDomain,
  reversedValues, testAnsweredCount, itemMap, DOMAIN_ORDER, SCALE_MIN, SCALE_MAX, AnswerError,
};
