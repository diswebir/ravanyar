'use strict';
// سازنده نتیجه مصنوعی از طریق موتور واقعی نمره‌گذاری: برای هر خرده‌مقیاس، نمره هدف (۰..۳۲)
// میان ۸ سؤال پخش می‌شود و پاسخ خام با توجه به معکوس بودن سؤال ساخته می‌شود.
const { BANK, ATTENTION_ITEMS, FACETS } = require('../../src/assessment/items');
const { buildSequence, scoreAssessment } = require('../../src/assessment/engine');

// domainTargets: { N: 24, E: 16, ... } نمره پیش‌فرض هر خرده‌مقیاس آن عامل؛ facetTargets: { N2: 28 }
function synthResult(domainTargets = {}, facetTargets = {}, opts = {}) {
  const target = {};
  for (const f of FACETS) {
    const t = facetTargets[f.code] ?? domainTargets[f.domain] ?? 16;
    target[f.code] = Math.max(0, Math.min(32, Math.round(t)));
  }
  // مقدار کلیدی هر ۸ سؤال خرده‌مقیاس؛ جفت‌های «۲» (خنثی) به ۱ و ۳ شکسته می‌شوند تا جمع ثابت بماند
  // و پاسخ‌نامه مصنوعی به‌خاطر خنثی‌گویی ساختگی «نیازمند احتیاط» نشود (opts.neutral برای آزمودن همان حالت)
  const keyedFor = {};
  for (const f of FACETS) {
    const base = Math.floor(target[f.code] / 8);
    const extra = target[f.code] % 8;
    const vals = Array.from({ length: 8 }, (_, k) => Math.min(4, base + (k < extra ? 1 : 0)));
    if (!opts.neutral) {
      const twos = vals.map((v, k) => (v === 2 ? k : -1)).filter((k) => k >= 0);
      for (let j = 0; j + 1 < twos.length; j += 2) { vals[twos[j]] = 1; vals[twos[j + 1]] = 3; }
    }
    keyedFor[f.code] = vals;
  }
  const used = {};
  const choiceFor = {};
  for (const it of BANK) {
    const k = used[it.facet] || 0;
    used[it.facet] = k + 1;
    const keyed = keyedFor[it.facet][k];
    choiceFor[it.code] = it.reverse ? 4 - keyed : keyed;
  }
  const attByCode = new Map(ATTENTION_ITEMS.map((a) => [a.code, a]));
  const seq = buildSequence(opts.seed || 'synth', 'interleaved');
  const responses = seq.map((code, idx) => {
    const att = attByCode.get(code);
    let choice = att ? att.expected : choiceFor[code];
    if (att && opts.failAttention && idx % 2 === 0) choice = (att.expected + 2) % 5;
    return { item_code: code, choice, rt_ms: opts.fast ? 300 : 3200 + (idx % 7) * 400 };
  });
  return scoreAssessment(responses, [], {});
}

// سطح نرم‌محور هر عامل ('vl'|'l'|'a'|'h'|'vh') → نمره هر خرده‌مقیاس = میانه باند هنجار عامل / ۶
const { DOMAINS } = require('../../src/assessment/items');
function bandTargets(spec) {
  const idx = { vl: 0, l: 1, a: 2, h: 3, vh: 4 };
  const out = {};
  for (const [c, k] of Object.entries(spec)) {
    const b = DOMAINS[c].bands[idx[k]];
    const hi = k === 'vh' ? Math.min(b.max, b.min + 20) : b.max;
    const lo = k === 'vl' ? Math.max(b.min, b.max - 20) : b.min;
    out[c] = ((lo + hi) / 2) / 6;
  }
  return out;
}
const synthByBand = (spec, facets = {}, opts = {}) => synthResult(bandTargets(spec), facets, opts);

module.exports = { synthResult, synthByBand, bandTargets };
