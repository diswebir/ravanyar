'use strict';
/**
 * نمره‌گذاری نهایی، شاخص‌های اعتبار و ساخت داده‌ی گزارش.
 * هیچ وابستگی به DB ندارد.
 */
const { facets, domains } = require('../../data/neo_items');
const { tStats } = require('./stats');
const { itemMap, DOMAIN_ORDER, SCALE_MAX, SCALE_MIN, reversedValues } = require('./adaptive');
const RULES = require('../../data/rules.json');
const NORMS = require('../../data/norms.json');

const V = RULES.validity;

function round(x, d) {
  const p = 10 ** d;
  return Math.round(x * p) / p;
}

function mean(xs) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

/**
 * شاخص‌های اعتبار. هر پرچم: { code, level: 'questionable'|'invalid', label, detail }
 * - بی‌دقتی: پاسخ یکنواخت، تکرار طولانی، پاسخ خیلی سریع
 * - موافقت‌گرایی: موافقت با هر دو جهت گزاره‌ها (مثبت و منفی)
 * - تناقض در جنبه‌ها: هم گزاره‌های مثبت و هم منفی یک جنبه «بیشتر موافق» انتخاب شده‌اند
 * - کنترل‌های صریح: گزاره‌های غیرمحتمل و جفت‌های هم‌معنا با جهت مخالف
 * - رفتار صفحه: خروج زیاد از صفحه‌ی آزمون
 */
function validity(plan, tabSwitches = 0) {
  const im = itemMap(plan.includeReview);
  const all = Object.entries(plan.answers).map(([id, a]) => ({ id, ...a, item: im.get(id) }));
  const test = all.filter((e) => e.item.domain !== 'V');
  const flags = [];
  const add = (code, level, label, detail) => flags.push({ code, level, label, detail });

  // ---- بی‌دقتی ----
  const ordered = test.slice().sort((a, b) => a.seq - b.seq);
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const e of ordered) {
    run = e.v === prev ? run + 1 : 1;
    prev = e.v;
    longest = Math.max(longest, run);
  }
  const counts = {};
  for (const e of test) counts[e.v] = (counts[e.v] || 0) + 1;
  const modeCount = test.length ? Math.max(...Object.values(counts)) : 0;
  const uniformRatio = test.length ? modeCount / test.length : 0;
  const rts = test.map((e) => e.rt).sort((a, b) => a - b);
  const medianRt = rts.length ? rts[Math.floor(rts.length / 2)] : 0;
  const fastRatio = test.length ? test.filter((e) => e.rt < V.fastMs).length / test.length : 0;

  if (longest >= V.longRunInvalid) add('long-run', 'invalid', 'تکرار طولانی یک پاسخ', `${longest} پاسخ پشت‌سرهم یکسان`);
  else if (longest >= V.longRunQuestionable) add('long-run', 'questionable', 'تکرار طولانی یک پاسخ', `${longest} پاسخ پشت‌سرهم یکسان`);

  if (uniformRatio >= V.uniformRatioInvalid) add('uniform', 'invalid', 'الگوی یکنواخت پاسخ', `${Math.round(uniformRatio * 100)}٪ پاسخ‌ها یک عدد بوده‌اند`);
  else if (uniformRatio >= V.uniformRatioQuestionable) add('uniform', 'questionable', 'الگوی یکنواخت پاسخ', `${Math.round(uniformRatio * 100)}٪ پاسخ‌ها یک عدد بوده‌اند`);

  if (fastRatio >= V.fastRatioInvalid) add('too-fast', 'invalid', 'پاسخ‌های بسیار سریع', `${Math.round(fastRatio * 100)}٪ پاسخ‌ها زیر یک ثانیه`);
  else if (fastRatio >= V.fastRatioQuestionable) add('too-fast', 'questionable', 'پاسخ‌های بسیار سریع', `${Math.round(fastRatio * 100)}٪ پاسخ‌ها زیر یک ثانیه`);

  // ---- موافقت‌گرایی و تناقض ----
  const pos = test.filter((e) => e.item.key === 1).map((e) => e.v);
  const neg = test.filter((e) => e.item.key === -1).map((e) => e.v);
  const posMean = mean(pos);
  const negMean = mean(neg);
  if (posMean !== null && negMean !== null) {
    if (posMean >= V.acquiescenceMeanInvalid && negMean >= V.acquiescenceMeanInvalid) {
      add('acquiescence', 'invalid', 'موافقت با همه‌ی گزاره‌ها', `میانگین گزاره‌های مثبت ${round(posMean, 2)} و منفی ${round(negMean, 2)}`);
    } else if (posMean >= V.acquiescenceMean && negMean >= V.acquiescenceMean) {
      add('acquiescence', 'questionable', 'موافقت با همه‌ی گزاره‌ها', `میانگین گزاره‌های مثبت ${round(posMean, 2)} و منفی ${round(negMean, 2)}`);
    }
  }

  let contradictions = 0;
  for (const f of Object.keys(facets)) {
    const p = test.filter((e) => e.item.facet === f && e.item.key === 1).map((e) => e.v);
    const n = test.filter((e) => e.item.facet === f && e.item.key === -1).map((e) => e.v);
    if (p.length >= 2 && n.length >= 2 && mean(p) >= 4 && mean(n) >= 4) contradictions += 1;
  }
  if (contradictions >= V.contradictionsInvalid) add('contradictions', 'invalid', 'تناقض در جنبه‌ها', `${contradictions} جنبه با پاسخ‌های متناقض`);
  else if (contradictions >= V.contradictionsQuestionable) add('contradictions', 'questionable', 'تناقض در جنبه‌ها', `${contradictions} جنبه با پاسخ‌های متناقض`);

  // ---- کنترل‌های صریح ----
  const infreq = all.filter((e) => e.item.kind === 'infrequency');
  const infreqFails = infreq.filter((e) => e.v >= 4).length;
  if (infreqFails >= V.infrequencyInvalid) add('infrequency', 'invalid', 'موافقت با گزاره‌های غیرمحتمل', `${infreqFails} از ${infreq.length} گزاره`);
  else if (infreqFails >= V.infrequencyQuestionable) add('infrequency', 'questionable', 'موافقت با گزاره‌های غیرمحتمل', `${infreqFails} از ${infreq.length} گزاره`);

  const pairs = {};
  for (const e of all) {
    if (e.item.kind === 'consistency') (pairs[e.item.pair] = pairs[e.item.pair] || []).push(e.v);
  }
  let inconsistent = 0;
  let pairsAnswered = 0;
  for (const vs of Object.values(pairs)) {
    if (vs.length === 2) {
      pairsAnswered += 1;
      if (Math.abs(vs[0] + vs[1] - (SCALE_MAX + SCALE_MIN)) >= 4) inconsistent += 1;
    }
  }
  if (inconsistent >= V.inconsistentPairsInvalid) add('inconsistent', 'invalid', 'ناسازگاری در گزاره‌های هم‌معنا', `${inconsistent} از ${pairsAnswered} جفت`);
  else if (inconsistent >= V.inconsistentPairsQuestionable) add('inconsistent', 'questionable', 'ناسازگاری در گزاره‌های هم‌معنا', `${inconsistent} از ${pairsAnswered} جفت`);

  // ---- رفتار صفحه ----
  if (tabSwitches >= V.tabSwitchInvalid) add('tab-switching', 'invalid', 'خروج زیاد از صفحه‌ی آزمون', `${tabSwitches} بار`);
  else if (tabSwitches >= V.tabSwitchQuestionable) add('tab-switching', 'questionable', 'خروج از صفحه‌ی آزمون', `${tabSwitches} بار`);

  const status = flags.some((f) => f.level === 'invalid') ? 'invalid' : flags.length ? 'questionable' : 'valid';
  return {
    status,
    flags,
    metrics: {
      longestRun: longest,
      uniformRatio: round(uniformRatio, 3),
      fastRatio: round(fastRatio, 3),
      medianResponseMs: medianRt,
      posMean: posMean === null ? null : round(posMean, 2),
      negMean: negMean === null ? null : round(negMean, 2),
      contradictions,
      infrequencyFails: infreqFails,
      infrequencyAsked: infreq.length,
      inconsistentPairs: inconsistent,
      pairsAnswered,
      tabSwitches,
    },
  };
}

/** گزارش کامل برای نمایش و ذخیره. */
function buildReport(plan, { tabSwitches = 0 } = {}) {
  const im = itemMap(plan.includeReview);
  const domainsOut = {};
  for (const d of DOMAIN_ORDER) {
    const values = reversedValues(plan, d);
    const s = tStats(values, NORMS.domains[d].mean, NORMS.domains[d].sd, RULES.zCrit, RULES.minSd);
    const decided = !!plan.domains[d].decided;
    domainsOut[d] = {
      code: d,
      name_fa: domains[d].fa,
      name_en: domains[d].en,
      asked: values.length,
      decided,
      stopReason: plan.domains[d].reason,
      mean: s.mean === null ? null : round(s.mean, 2),
      t: s.t === null ? null : round(s.t, 1),
      ciLow: s.ciLow === null ? null : round(Math.max(20, s.ciLow), 1),
      ciHigh: s.ciHigh === null ? null : round(Math.min(80, s.ciHigh), 1),
      level: decided ? s.level : 'uncertain',
    };
  }
  const facetsOut = {};
  for (const [code, facet] of Object.entries(facets)) {
    if (facet.review && !plan.includeReview) continue;
    const ids = Object.keys(plan.answers).filter((id) => im.get(id) && im.get(id).facet === code);
    const values = ids.map((id) => (im.get(id).key === 1 ? plan.answers[id].v : SCALE_MAX + SCALE_MIN - plan.answers[id].v));
    const s = tStats(values, NORMS.facetDefault.mean, NORMS.facetDefault.sd, RULES.zCrit, RULES.minSd);
    facetsOut[code] = {
      code,
      domain: facet.domain,
      name_fa: facet.fa,
      name_en: facet.en,
      asked: values.length,
      mean: s.mean === null ? null : round(s.mean, 2),
      t: s.t === null ? null : round(s.t, 1),
      level: values.length >= 3 ? s.level : 'uncertain',
      reliable: values.length >= 3,
    };
  }
  const v = validity(plan, tabSwitches);
  const undecided = DOMAIN_ORDER.filter((d) => !plan.domains[d].decided);
  const testItems = Object.keys(plan.answers).filter((id) => !id.startsWith('V-')).length;
  return {
    engine: plan.version,
    norms: { version: NORMS.version, warning: NORMS.warning },
    totalAsked: testItems,
    domains: domainsOut,
    facets: facetsOut,
    validity: v,
    confidence: undecided.length ? 'partial' : 'complete',
    undecidedDomains: undecided,
    generatedAt: new Date().toISOString(),
  };
}

module.exports = { buildReport, validity, round };
