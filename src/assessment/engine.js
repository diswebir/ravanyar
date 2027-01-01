'use strict';
const {
  DOMAIN_ORDER,
  DOMAINS,
  FACETS,
  FACET_ORDER,
  BANK,
  ATTENTION_ITEMS,
  CONSISTENCY_PAIRS,
  BY_CODE,
  NEO_BY_CODE,
  ATT_BY_CODE,
  domainBandOf,
  facetBandOf,
} = require('./items');
const { summarizeEvents } = require('../services/proctor');

function hashSeed(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || 'ravan-clinic');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rng) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// تولید ترتیب قطعی و ضدتقلب ۲۴۰ سؤال + ۶ سؤال کنترل توجه
function buildSequence(seed, orderMode = 'interleaved') {
  let neoSeq;
  if (orderMode === 'sequential') {
    neoSeq = BANK.map((it) => it.code);
  } else {
    const rng = mulberry32(hashSeed(seed));
    // درهم‌سازی درون هر خرده‌مقیاس و چیدمان دوره‌ای با پرش تصادفی تا هیچ دو سؤال متوالی از یک خرده‌مقیاس نباشند
    const buckets = {};
    for (const code of FACET_ORDER) {
      buckets[code] = shuffle(BANK.filter((it) => it.facet === code).map((it) => it.code), rng);
    }
    neoSeq = [];
    let lastFacet = null;
    for (let round = 0; round < 8; round++) {
      let roundFacets = shuffle(FACET_ORDER, rng);
      if (lastFacet && roundFacets[0] === lastFacet) {
        [roundFacets[0], roundFacets[1]] = [roundFacets[1], roundFacets[0]];
      }
      for (const f of roundFacets) {
        neoSeq.push(buckets[f][round]);
        lastFacet = f;
      }
    }
  }

  // درج ۶ سؤال کنترل توجه در جایگاه‌های ثابت (بدون به‌هم‌زدن پوشش ۲۴۰ سؤال)
  const attSorted = ATTENTION_ITEMS.slice().sort((a, b) => a.atAfter - b.atAfter);
  const full = [];
  let attIdx = 0;
  for (let i = 0; i < neoSeq.length; i++) {
    full.push(neoSeq[i]);
    const neoCount = i + 1;
    if (attIdx < attSorted.length && neoCount === attSorted[attIdx].atAfter) {
      full.push(attSorted[attIdx].code);
      attIdx++;
    }
  }
  while (attIdx < attSorted.length) {
    full.push(attSorted[attIdx].code);
    attIdx++;
  }
  return full;
}

function nextQuestion(answeredSet, seed, orderMode = 'interleaved') {
  const seq = buildSequence(seed, orderMode);
  const answered = answeredSet instanceof Set ? answeredSet : new Set(answeredSet || []);
  for (let i = 0; i < seq.length; i++) {
    const code = seq[i];
    if (!answered.has(code)) {
      const it = BY_CODE.get(code);
      return {
        index: i + 1,
        total: seq.length,
        code: it.code,
        kind: it.kind,
        text: it.text,
      };
    }
  }
  return null;
}

function keyedScore(item, rawChoice) {
  return item.reverse ? (4 - rawChoice) : rawChoice;
}

function median(nums) {
  if (!nums.length) return 0;
  const s = nums.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

function scoreAssessment(responses, proctorEvents = [], opts = {}) {
  const facetScores = {};
  for (const f of FACETS) {
    facetScores[f.code] = { sum: 0, count: 0 };
  }

  const keyedByCode = new Map();
  const neoResponses = [];
  const attResponses = [];
  const dist = [0, 0, 0, 0, 0];
  let maxRun = 0;
  let curRun = 0;
  let prevChoice = null;

  for (const r of responses || []) {
    const choice = Number(r.choice);
    if (!Number.isInteger(choice) || choice < 0 || choice > 4) continue;
    if (NEO_BY_CODE.has(r.item_code)) {
      const item = NEO_BY_CODE.get(r.item_code);
      const val = keyedScore(item, choice);
      facetScores[item.facet].sum += val;
      facetScores[item.facet].count += 1;
      keyedByCode.set(item.code, val);
      neoResponses.push({ ...r, choice, keyed: val });
      dist[choice] += 1;
      curRun = choice === prevChoice ? curRun + 1 : 1;
      prevChoice = choice;
      if (curRun > maxRun) maxRun = curRun;
    } else if (ATT_BY_CODE.has(r.item_code)) {
      attResponses.push({ ...r, choice });
    }
  }

  const facets = FACETS.map((f) => {
    const st = facetScores[f.code];
    const score = st.sum;
    const pct = Math.round((score / 32) * 100);
    const band = facetBandOf(score);
    const narrative = (band.key === 'high' || band.key === 'very_high')
      ? f.high
      : (band.key === 'low' || band.key === 'very_low')
        ? f.low
        : 'در محدوده متعادل قرار دارد؛ بسته به موقعیت، رفتار منعطفی نشان می‌دهد.';
    return {
      code: f.code,
      domain: f.domain,
      name: f.name,
      short: f.short,
      score,
      maxScore: 32,
      answered: st.count,
      mean: st.count ? Number((score / st.count).toFixed(2)) : 0,
      pct,
      bandKey: band.key,
      bandLabel: band.label,
      bandColor: band.color,
      narrative,
    };
  });

  const domains = DOMAIN_ORDER.map((dc) => {
    const d = DOMAINS[dc];
    const fs = facets.filter((f) => f.domain === dc);
    const score = fs.reduce((acc, f) => acc + f.score, 0);
    const band = domainBandOf(dc, score);
    const pct = Math.round((score / d.maxScore) * 100);
    return {
      code: dc,
      name: d.name,
      short: d.short,
      en: d.en,
      color: d.color,
      softBg: d.softBg,
      desc: d.desc,
      score,
      maxScore: d.maxScore,
      pct,
      bandKey: band.key,
      bandLabel: band.label,
      bandColor: band.color,
      bandRange: band.pdfRange,
      bands: d.bands,
      interpretation: d.interpretations[band.key],
      facets: fs.map((f) => f.code),
    };
  });

  // ---- اعتبارسنجی چندشاخصی و ضدتقلب ----
  const flags = [];
  const attFailed = attResponses.filter((r) => r.choice !== ATT_BY_CODE.get(r.item_code).expected).length;
  if (attFailed >= 3) {
    flags.push({ level: 'invalid', code: 'ATT', text: `${attFailed} از ${attResponses.length} سؤال کنترل توجه اشتباه پاسخ داده شده‌اند (نشانه بی‌دقتی جدی یا پاسخ تصادفی).` });
  } else if (attFailed >= 1) {
    flags.push({ level: 'caution', code: 'ATT', text: `${attFailed} از ${attResponses.length} سؤال کنترل توجه اشتباه پاسخ داده شده است.` });
  }

  let pairCount = 0;
  let pairDiffSum = 0;
  let pairMismatch = 0;
  for (const [c1, c2] of CONSISTENCY_PAIRS) {
    if (keyedByCode.has(c1) && keyedByCode.has(c2)) {
      const diff = Math.abs(keyedByCode.get(c1) - keyedByCode.get(c2));
      pairCount += 1;
      pairDiffSum += diff;
      if (diff >= 3) pairMismatch += 1;
    }
  }
  const avgPairDiff = pairCount ? Number((pairDiffSum / pairCount).toFixed(2)) : 0;
  if (pairMismatch >= 6 || avgPairDiff >= 2.2) {
    flags.push({ level: 'invalid', code: 'CON', text: `ناسازگاری بالای پاسخ‌ها در ${pairMismatch} جفت سؤال هم‌راستا (میانگین اختلاف ${avgPairDiff}).` });
  } else if (pairMismatch >= 4 || avgPairDiff >= 1.75) {
    flags.push({ level: 'caution', code: 'CON', text: `ناسازگاری متوسط در ${pairMismatch} جفت سؤال هم‌راستا؛ پاسخ‌دهی بهتر است با مراجع بررسی شود.` });
  }

  const rts = neoResponses.map((r) => Number(r.rt_ms)).filter((v) => Number.isFinite(v) && v >= 0);
  const fastCount = rts.filter((ms) => ms < 1000).length;
  const veryFastCount = rts.filter((ms) => ms < 600).length;
  const fastRatio = rts.length ? fastCount / rts.length : 0;
  const medianRtMs = Math.round(median(rts));
  // Bug #7: حذف وقفه‌های طولانی بالای ۳ دقیقه از میانگین و مدت کل فعال تا یک تماس تلفنی کل آمار را خراب نکند
  const activeRts = rts.filter((ms) => ms <= 180000);
  const avgRtMs = activeRts.length ? Math.round(activeRts.reduce((a, b) => a + b, 0) / activeRts.length) : medianRtMs;
  const totalSec = activeRts.length ? Math.round(activeRts.reduce((a, b) => a + b, 0) / 1000) : 0;
  const longPauses = rts.length - activeRts.length;

  if (fastRatio > 0.35 || veryFastCount > 35) {
    flags.push({ level: 'invalid', code: 'RT', text: `بخش بزرگی از پاسخ‌ها (${Math.round(fastRatio * 100)}٪) در کمتر از ۱ ثانیه ثبت شده‌اند.` });
  } else if (fastRatio > 0.15) {
    flags.push({ level: 'caution', code: 'RT', text: `${Math.round(fastRatio * 100)}٪ از پاسخ‌ها بسیار سریع (کمتر از ۱ ثانیه) ثبت شده‌اند.` });
  }

  const rtHistogram = [
    { label: '< ۱ ثانیه', count: rts.filter((x) => x < 1000).length },
    { label: '۱–۲ ثانیه', count: rts.filter((x) => x >= 1000 && x < 2000).length },
    { label: '۲–۴ ثانیه', count: rts.filter((x) => x >= 2000 && x < 4000).length },
    { label: '۴–۷ ثانیه', count: rts.filter((x) => x >= 4000 && x < 7000).length },
    { label: '۷–۱۲ ثانیه', count: rts.filter((x) => x >= 7000 && x < 12000).length },
    { label: '> ۱۲ ثانیه', count: rts.filter((x) => x >= 12000).length },
  ];

  if (maxRun >= 20) {
    flags.push({ level: 'invalid', code: 'STR', text: `پاسخ‌دهی یکنواخت (حداکثر ${maxRun} پاسخ یکسان پشت‌سرهم).` });
  } else if (maxRun >= 12) {
    flags.push({ level: 'caution', code: 'STR', text: `تکرار یک گزینه به تعداد ${maxRun} بار پشت‌سرهم.` });
  }

  const nTotal = neoResponses.length || 1;
  const agreeRatio = (dist[3] + dist[4]) / nTotal;
  const disagreeRatio = (dist[0] + dist[1]) / nTotal;
  const neutralRatio = dist[2] / nTotal;
  const extremeRatio = (dist[0] + dist[4]) / nTotal;

  if (agreeRatio > 0.85 || disagreeRatio > 0.85) {
    flags.push({ level: 'caution', code: 'ACQ', text: `سوگیری شدید در جهت موافقت/مخالفت (${Math.round(Math.max(agreeRatio, disagreeRatio) * 100)}٪ پاسخ‌ها در یک سو).` });
  }
  if (neutralRatio > 0.65) {
    flags.push({ level: 'caution', code: 'NEU', text: `استفاده بیش از حد از گزینه خنثی «نظری ندارم» (${Math.round(neutralRatio * 100)}٪).` });
  }

  const proctor = summarizeEvents(proctorEvents);
  const strict = opts.proctorMode === 'strict';
  if (proctor.score >= (strict ? 18 : 28) || proctor.multiTabs >= 2) {
    flags.push({ level: 'invalid', code: 'PRC', text: `رویدادهای ضدتقلب بالا (${proctor.tabSwitches} خروج از تب، ${proctor.copyAttempts} تلاش کپی، امتیاز ریسک ${proctor.score}).` });
  } else if (proctor.score >= (strict ? 8 : 14) || proctor.tabSwitches >= 4) {
    flags.push({ level: 'caution', code: 'PRC', text: `چند رویداد پایش محیط ثبت شد (${proctor.tabSwitches} خروج از تب، امتیاز ریسک ${proctor.score}).` });
  }

  const status = flags.some((f) => f.level === 'invalid')
    ? 'invalid'
    : flags.some((f) => f.level === 'caution')
      ? 'caution'
      : 'valid';

  // ---- خلاصه اجرایی و نکات برجسته ----
  const prominent = facets
    .slice()
    .sort((a, b) => Math.abs(b.score - 16) - Math.abs(a.score - 16))
    .slice(0, 6);
  const highs = facets.filter((f) => f.score >= 22).sort((a, b) => b.score - a.score).slice(0, 5);
  const lows = facets.filter((f) => f.score <= 10).sort((a, b) => a.score - b.score).slice(0, 5);

  const talkingPoints = [];
  const dBy = Object.fromEntries(domains.map((d) => [d.code, d]));
  if (dBy.N.bandKey === 'high' || dBy.N.bandKey === 'very_high') {
    talkingPoints.push('بررسی راهکارهای مدیریت استرس، تنظیم هیجان و حمایت‌های محیطی در شرایط فشار.');
  }
  if (dBy.A.bandKey === 'low' || dBy.A.bandKey === 'very_low') {
    talkingPoints.push('گفت‌وگو درباره سبک حل تعارض، صراحت در برابر همدلی و انتظارات از اعتماد متقابل.');
  }
  if (dBy.A.bandKey === 'very_high') {
    talkingPoints.push('اطمینان از مهارت مرزبندی سالم و نه گفتن در روابط نزدیک و محیط کار.');
  }
  if (dBy.C.bandKey === 'very_high') {
    talkingPoints.push('بررسی انعطاف‌پذیری در برابر کمال‌گرایی و مدیریت انتظارات از خود و اطرافیان.');
  }
  if (dBy.C.bandKey === 'low' || dBy.C.bandKey === 'very_low') {
    talkingPoints.push('تعیین راهکارهای عملی برای برنامه‌ریزی، پیگیری اهداف و تقسیم مسئولیت‌ها.');
  }
  if (dBy.E.bandKey === 'very_low' || dBy.E.bandKey === 'very_high') {
    talkingPoints.push('هماهنگی میزان تعامل اجتماعی، زمان خلوت و سطح فعالیت روزانه با سبک زندگی.');
  }
  if (!talkingPoints.length) {
    talkingPoints.push('نیم‌رخ کلی متعادل است؛ بررسی خرده‌مقیاس‌های برجسته برای شناخت عمیق‌تر توصیه می‌شود.');
  }

  return {
    version: '1.0',
    scoredAt: new Date().toISOString(),
    normSource: 'pdf-table-user',
    totalNeoAnswered: neoResponses.length,
    totalAttentionAnswered: attResponses.length,
    complete: neoResponses.length === BANK.length,
    durationSec: totalSec,
    domains,
    facets,
    highlights: { prominent, highs, lows },
    talkingPoints,
    validity: {
      status,
      flags,
      attentionTotal: attResponses.length,
      attentionFailed: attFailed,
      consistencyPairs: pairCount,
      consistencyMismatch: pairMismatch,
      consistencyAvgDiff: avgPairDiff,
      maxStraightRun: maxRun,
      fastCount,
      veryFastCount,
      fastRatio: Number(fastRatio.toFixed(3)),
      medianRtMs,
      avgRtMs,
      longPauses,
      agreeRatio: Number(agreeRatio.toFixed(3)),
      disagreeRatio: Number(disagreeRatio.toFixed(3)),
      neutralRatio: Number(neutralRatio.toFixed(3)),
      extremeRatio: Number(extremeRatio.toFixed(3)),
      responseDist: dist,
      rtHistogram,
      proctor,
    },
  };
}

module.exports = {
  hashSeed,
  mulberry32,
  buildSequence,
  nextQuestion,
  keyedScore,
  scoreAssessment,
};
