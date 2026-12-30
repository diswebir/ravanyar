'use strict';
/**
 * نمره‌گذاری و شاخص‌های اعتبار (تابع خالص).
 *
 * نکته‌ی علمی: این نمره‌ها «هنجار جمعیتی» ندارند. بنابراین باندهای
 * «پایین/متوسط/بالا» فقط بر پایه‌ی دامنه‌ی ۰ تا ۱۰۰ همین مقیاس است و
 * مقایسه با جامعه‌ی واقعی نیست.
 */
const { DOMAINS, buildBank } = require('./items');
const engine = require('./engine');

const { CFG, BY_ID, ATTENTION_BY_ID, decide, recodedValue, meanAndHalfWidth } = engine;
const BANK = buildBank();

const DECISION_LABEL = {
  precise: 'به دقت هدف رسید',
  clear_high: 'جهت روشن (بالا)',
  clear_low: 'جهت روشن (پایین)',
  max_reached: 'به سقف سؤال رسید؛ دقت کامل نیست',
  open: 'ناکامل؛ سؤال بیشتر لازم بود',
  pending: 'ناکامل',
};

function band(score) {
  if (score <= 40) return 'پایین';
  if (score <= 60) return 'میانه';
  return 'بالا';
}

function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * @param {{seed:string, answers:Array<{itemId:number,value:number,latencyMs?:number|null}>, integrityEvents?:number}} input
 */
function scoreAttempt({ seed, answers, integrityEvents = 0 }) {
  const domainAnswers = answers.filter((a) => BY_ID.has(a.itemId));
  const attentionAnswers = answers.filter((a) => ATTENTION_BY_ID.has(a.itemId));

  const domains = DOMAINS.map((domain) => {
    const mine = domainAnswers.filter((a) => BY_ID.get(a.itemId).domain === domain.code);
    const recs = mine.map((a) => recodedValue(BY_ID.get(a.itemId), a.value));
    const stats = recs.length ? meanAndHalfWidth(recs) : { n: 0, mean: null, halfWidth: null };
    const decision = recs.length ? decide(stats) : 'pending';
    const score = stats.mean === null ? null : (stats.mean - 1) * 25;
    const halfWidth = stats.halfWidth === null ? null : stats.halfWidth * 25;

    const facets = domain.facets.map((facet) => {
      const fr = mine
        .filter((a) => BY_ID.get(a.itemId).facet === facet.code)
        .map((a) => recodedValue(BY_ID.get(a.itemId), a.value));
      const fScore = fr.length ? ((fr.reduce((s, x) => s + x, 0) / fr.length) - 1) * 25 : null;
      return { code: facet.code, name: facet.name, n: fr.length, score: fScore, band: fScore === null ? null : band(fScore) };
    });

    return {
      code: domain.code,
      name: domain.name,
      n: recs.length,
      score,
      halfWidth,
      band: score === null ? null : band(score),
      decision,
      decisionLabel: DECISION_LABEL[decision],
      complete: decision !== 'open' && decision !== 'pending',
      facets,
    };
  });

  // کنترل توجه
  const attention = {
    total: attentionAnswers.length,
    passed: attentionAnswers.filter((a) => a.value === ATTENTION_BY_ID.get(a.itemId).expected).length,
  };
  attention.failed = attention.total - attention.passed;

  // سازگاری جفت‌ها
  const byPair = new Map();
  for (const item of BANK) {
    if (!item.pairId) continue;
    if (!byPair.has(item.pairId)) byPair.set(item.pairId, []);
    byPair.get(item.pairId).push(item.id);
  }
  const valueOf = new Map(domainAnswers.map((a) => [a.itemId, a.value]));
  let checked = 0;
  let consistent = 0;
  for (const ids of byPair.values()) {
    if (ids.length !== 2 || !valueOf.has(ids[0]) || !valueOf.has(ids[1])) continue;
    checked += 1;
    const r0 = recodedValue(BY_ID.get(ids[0]), valueOf.get(ids[0]));
    const r1 = recodedValue(BY_ID.get(ids[1]), valueOf.get(ids[1]));
    if (Math.abs(r0 - r1) <= CFG.consistencyTolerance) consistent += 1;
  }
  const consistency = { checked, consistent, rate: checked ? consistent / checked : null };

  // طولانی‌ترین دنباله‌ی پاسخ یکسان
  let longestRun = 0;
  let run = 0;
  let prev = null;
  for (const a of domainAnswers) {
    run = a.value === prev ? run + 1 : 1;
    prev = a.value;
    longestRun = Math.max(longestRun, run);
  }

  // زمان پاسخ
  const latencies = domainAnswers.map((a) => a.latencyMs).filter((x) => Number.isFinite(x) && x > 0);
  const medianLatencyMs = median(latencies);

  // پرچم‌ها: هدف، شفافیت است؛ هیچ پرچمی «تقلب قطعی» نیست.
  const flags = [];
  const v = CFG.validity;
  if (attention.failed >= 1) flags.push({ code: 'attention', text: `${attention.failed} سؤال کنترل توجه درست پاسخ داده نشد` });
  if (consistency.checked >= v.minConsistencyChecked && consistency.rate < v.minConsistencyRate) {
    flags.push({ code: 'inconsistent', text: 'پاسخ‌های متناقض در جفت‌های سازگاری زیاد است' });
  }
  if (longestRun >= v.straightLineRun) flags.push({ code: 'straight', text: `${longestRun} پاسخ پشت‌سرهم یکسان` });
  if (medianLatencyMs !== null && medianLatencyMs < v.fastMedianMs) flags.push({ code: 'fast', text: 'میانگین زمان پاسخ بسیار کوتاه است' });
  if (integrityEvents >= v.focusLossEvents) flags.push({ code: 'focus', text: `${integrityEvents} بار خروج از صفحه‌ی آزمون ثبت شد` });

  let level = 'valid';
  if (flags.length === 1) level = 'review';
  if (flags.length >= 2 || attention.failed >= 2) level = 'low';

  const levelLabel = { valid: 'قابل اتکا', review: 'نیاز به بررسی متخصص', low: 'اعتبار پایین؛ تفسیر با احتیاط' }[level];

  return {
    seed,
    totalAnswers: answers.length,
    domainAnswers: domainAnswers.length,
    domains,
    allDomainsComplete: domains.every((d) => d.complete),
    validity: {
      level,
      levelLabel,
      flags,
      attention,
      consistency,
      longestRun,
      medianLatencyMs,
      integrityEvents,
    },
  };
}

module.exports = { scoreAttempt, band, DECISION_LABEL };
