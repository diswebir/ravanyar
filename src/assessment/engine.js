'use strict';
/**
 * موتور انتخاب تطبیقی سؤال (بدون وابستگی به پایگاه‌داده).
 *
 * اصول:
 *  1. هر آزمون‌شونده یک «بذر» (seed) تصادفی دارد و ترتیب سؤال‌ها فقط از روی
 *     بذر و پاسخ‌های ثبت‌شده محاسبه می‌شود. بنابراین اگر کاربر صفحه را رفرش کند
 *     یا بعداً برگردد، همان سؤال بعدی بازتولید می‌شود.
 *  2. برای هر حوزه ابتدا ۲۰ سؤال (با سهمیه‌ی جنبه‌ها) انتخاب می‌شود. اگر پس از
 *     ۲۰ پاسخ، جهت حوزه روشن نباشد، سؤال‌های بیشتر از انبار ۵۰تایی اضافه می‌شود
 *     تا فاصله‌ی اطمینان به دقت هدف برسد یا سقف ۵۰ سؤال پر شود.
 *  3. سؤال‌های یک حوزه پشت‌سرهم نمی‌آیند (حداکثر maxRun پشت‌سرهم) و جنبه‌ها
 *     به‌صورت متوازن پرسیده می‌شوند.
 */
const crypto = require('crypto');
const { DOMAINS, ATTENTION_ITEMS, buildBank } = require('./items');
const CFG = require('./config');

const BANK = buildBank();
const BY_ID = new Map(BANK.map((item) => [item.id, item]));
const ATTENTION_BY_ID = new Map(ATTENTION_ITEMS.map((a) => [a.id, a]));

/** عدد تصادفی قطعی در بازه‌ی [0,1) از روی یک رشته */
function unit(text) {
  return crypto.createHash('sha256').update(text).digest().readUInt32BE(0) / 4294967296;
}

function seededShuffle(list, key) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(unit(`${key}|${i}`) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** توزیع سهمیه‌ی سؤال اولیه بین جنبه‌ها (روش بزرگ‌ترین باقی‌مانده) */
function facetQuotas(domain, total) {
  const sizes = domain.facets.map((f) => ({ code: f.code, size: f.items.length }));
  const all = sizes.reduce((s, x) => s + x.size, 0);
  const raw = sizes.map((x) => ({ code: x.code, base: Math.floor((total * x.size) / all), frac: (total * x.size) / all - Math.floor((total * x.size) / all) }));
  let remaining = total - raw.reduce((s, x) => s + x.base, 0);
  [...raw].sort((a, b) => b.frac - a.frac).forEach((x) => {
    if (remaining > 0) { x.base += 1; remaining -= 1; }
  });
  return Object.fromEntries(raw.map((x) => [x.code, x.base]));
}

const planCache = new Map();

/**
 * نقشه‌ی ثابت هر آزمون: برای هر حوزه، صف سؤال‌های اولیه و ذخیره.
 */
function buildPlan(seed) {
  if (planCache.has(seed)) return planCache.get(seed);
  const domains = {};
  for (const domain of DOMAINS) {
    const quotas = facetQuotas(domain, CFG.initialPerDomain);
    const initial = [];
    const reserve = [];
    for (const facet of domain.facets) {
      const items = BANK.filter((i) => i.facet === facet.code);
      const pairs = items.filter((i) => i.pairId);
      const others = seededShuffle(items.filter((i) => !i.pairId), `${seed}|${facet.code}`);
      const quota = quotas[facet.code];
      const takenPairs = pairs.slice(0, Math.min(quota, pairs.length));
      const needOthers = quota - takenPairs.length;
      initial.push(...takenPairs, ...others.slice(0, needOthers));
      reserve.push(...others.slice(needOthers), ...pairs.slice(takenPairs.length));
    }
    domains[domain.code] = {
      initial: seededShuffle(initial, `${seed}|init|${domain.code}`).map((i) => i.id),
      reserve: seededShuffle(reserve, `${seed}|res|${domain.code}`).map((i) => i.id),
    };
  }
  const plan = { seed, domains };
  if (planCache.size > 500) planCache.clear();
  planCache.set(seed, plan);
  return plan;
}

/** نمره‌ی بازشده (پس از اعمال جهت سؤال) روی مقیاس ۱ تا ۵ */
function recodedValue(item, value) {
  return item.key === 1 ? value : 6 - value;
}

function meanAndHalfWidth(values) {
  const n = values.length;
  const mean = values.reduce((s, x) => s + x, 0) / n;
  const variance = n > 1 ? values.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1) : 0;
  const se = Math.sqrt(variance / n);
  return { n, mean, sd: Math.sqrt(variance), halfWidth: CFG.z * se };
}

/**
 * وضعیت تصمیم یک حوزه:
 *  pending      : هنوز به ۲۰ پاسخ اولیه نرسیده
 *  precise      : دقت هدف حاصل شده
 *  clear_high   : بازه‌ی اطمینان کاملاً بالای ناحیه‌ی خنثی است
 *  clear_low    : بازه‌ی اطمینان کاملاً پایین ناحیه‌ی خنثی است
 *  max_reached  : به سقف سؤال رسیده ولی دقت کافی نیست
 *  open         : هنوز نامشخص؛ سؤال بیشتر لازم است
 */
function decide(stats) {
  if (stats.n < CFG.initialPerDomain) return 'pending';
  if (stats.halfWidth <= CFG.precisionHalfWidth) return 'precise';
  if (stats.mean - stats.halfWidth > CFG.neutralHigh) return 'clear_high';
  if (stats.mean + stats.halfWidth < CFG.neutralLow) return 'clear_low';
  if (stats.n >= CFG.maxPerDomain) return 'max_reached';
  return 'open';
}

const DECIDED = new Set(['precise', 'clear_high', 'clear_low', 'max_reached']);

/**
 * سؤال بعدی را برمی‌گرداند یا null (آزمون تمام شده است).
 * @param {{seed:string, answers:Array<{itemId:number, value:number}>}} input
 *        answers به ترتیب ثبت‌شدن
 * @returns {null|{kind:'item'|'attention', itemId:number, domain?:string}}
 */
function nextStep({ seed, answers }) {
  const plan = buildPlan(seed);
  const answeredIds = new Set(answers.map((a) => a.itemId));
  const domainAnswers = answers.filter((a) => BY_ID.has(a.itemId));

  // کنترل توجه طبق برنامه
  for (const step of CFG.attentionSchedule) {
    if (domainAnswers.length >= step.afterAnswers && !answeredIds.has(step.itemId)) {
      return { kind: 'attention', itemId: step.itemId };
    }
  }

  // وضعیت هر حوزه
  const codes = DOMAINS.map((d) => d.code);
  const state = {};
  for (const code of codes) {
    const mine = domainAnswers.filter((a) => BY_ID.get(a.itemId).domain === code);
    const recs = mine.map((a) => recodedValue(BY_ID.get(a.itemId), a.value));
    const stats = recs.length ? meanAndHalfWidth(recs) : { n: 0, mean: 0, halfWidth: Infinity };
    const facetCount = {};
    mine.forEach((a) => {
      const f = BY_ID.get(a.itemId).facet;
      facetCount[f] = (facetCount[f] || 0) + 1;
    });
    const remaining = [...plan.domains[code].initial, ...plan.domains[code].reserve].filter((id) => !answeredIds.has(id));
    const pendingInitial = plan.domains[code].initial.filter((id) => !answeredIds.has(id));
    state[code] = {
      n: stats.n,
      decision: decide(stats),
      facetCount,
      remaining,
      pendingInitial,
      available: remaining.length > 0 && stats.n < CFG.maxPerDomain,
    };
  }

  const needy = codes.filter((c) => state[c].available && !DECIDED.has(state[c].decision));
  const filler = codes.filter((c) => state[c].available && DECIDED.has(state[c].decision));

  if (needy.length === 0) {
    // آزمون تمام می‌شود، اما کنترل‌های توجه باید همه پاسخ داده شوند
    const pendingAttention = ATTENTION_ITEMS.find((a) => !answeredIds.has(a.id));
    return pendingAttention ? { kind: 'attention', itemId: pendingAttention.id } : null;
  }

  // طول دنباله‌ی پشت‌سرهم از یک حوزه
  let runDomain = null;
  let runLength = 0;
  for (let i = domainAnswers.length - 1; i >= 0; i -= 1) {
    const d = BY_ID.get(domainAnswers[i].itemId).domain;
    if (runDomain === null) { runDomain = d; runLength = 1; } else if (d === runDomain) runLength += 1; else break;
  }

  let pool = needy;
  if (runLength >= CFG.maxRun && runDomain) {
    const others = needy.filter((c) => c !== runDomain);
    // حوزه‌ای که قبلاً تعیین شده را هم برای شکستن دنباله می‌توان پرسید
    const fill = filler.filter((c) => c !== runDomain);
    if (others.length) {
      pool = others;
    } else if (fill.length) {
      pool = fill;
    } else {
      // هیچ حوزه‌ی دیگری باقی نمانده؛ سؤال سوم پشت‌سرهم از یک حوزه پرسیده نمی‌شود.
      // آزمون همین‌جا تمام می‌شود و آن حوزه با دقت ناکامل گزارش می‌شود.
      const pendingAttention = ATTENTION_ITEMS.find((a) => !answeredIds.has(a.id));
      return pendingAttention ? { kind: 'attention', itemId: pendingAttention.id } : null;
    }
  }

  const key = `${seed}|${answers.length}`;
  const domain = [...pool].sort((a, b) => (state[a].n - state[b].n) || (unit(`${key}|${a}`) - unit(`${key}|${b}`)))[0];
  const st = state[domain];

  // از میان سؤال‌های اولیه (در صورت وجود)، سؤالی را انتخاب کن که جنبه‌اش کمتر پرسیده شده
  const queue = st.pendingInitial.length ? st.pendingInitial : st.remaining;
  let best = null;
  for (const id of queue) {
    const facet = BY_ID.get(id).facet;
    const count = st.facetCount[facet] || 0;
    if (!best || count < best.count) best = { id, count };
  }
  return { kind: 'item', itemId: best.id, domain };
}

/** آیا آیتم متعلق به بانک سؤال‌های حوزه‌هاست؟ */
function isDomainItem(itemId) {
  return BY_ID.has(itemId);
}

module.exports = {
  BANK,
  BY_ID,
  ATTENTION_BY_ID,
  buildPlan,
  nextStep,
  decide,
  recodedValue,
  meanAndHalfWidth,
  isDomainItem,
  CFG,
};
