/**
 * scoring.js — نمره‌دهی، دقت اندازه‌گیری و هشدارهای اعتبار (NEO-FFI)
 *
 * اصول:
 *  - هیچ ادعای هنجاری بدون داده هنجار: نمره‌ها «شدت نسبی» روی دامنه ۰ تا ۱۰۰ هستند
 *    (نه صدک جمعیتی). گزارش این موضوع را صریحاً بیان می‌کند.
 *  - اطمینان هر عامل = دقت برآورد میانگین پاسخ‌های همین فرد:
 *        SE = max(SD, SD_FLOOR) / sqrt(n)        confidence = min(1, SE_TARGET / SE)
 *    هرچه پاسخ‌ها پراکنده‌تر یا تعدادشان کمتر باشد، دقت کمتر و سوال بیشتری لازم است.
 *  - پاسخ‌های یکنواخت (مثلاً همه «بی‌طرف») اطمینان کاذب نمی‌سازند (SD_FLOOR).
 */
'use strict';

/** دقت هدف روی مقیاس ۰–۴ (SE ≤ 0.25 ⇔ اطمینان ۱٫۰) */
const SE_TARGET = 0.25;
/** کف انحراف معیار: جلوگیری از اطمینان کاذب برای پاسخ‌های یکنواخت */
const SD_FLOOR = 0.8;

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((s, x) => s + x, 0) / arr.length;
}

/** واریانس نمونه (n-1) */
function variance(arr) {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  return arr.reduce((s, x) => s + (x - m) * (x - m), 0) / (arr.length - 1);
}

/**
 * وضعیت دقت یک عامل از پاسخ‌های کلیدگذاری‌شده (0..4)
 * @returns {{n:number, mean:number, sd:number, se:number|null, confidence:number}}
 */
function precision(keyed) {
  const n = keyed.length;
  if (n < 2) return { n, mean: n ? keyed[0] : 0, sd: 0, se: null, confidence: 0 };
  const sd = Math.sqrt(variance(keyed));
  const se = Math.max(sd, SD_FLOOR) / Math.sqrt(n);
  const confidence = Math.min(1, SE_TARGET / se);
  return { n, mean: mean(keyed), sd, se, confidence: Math.round(confidence * 1000) / 1000 };
}

/** اطمینان 0..1 (سازگار با نام قبلی) */
function computeConfidence(keyed) {
  return precision(keyed).confidence;
}

/**
 * وضعیت همه عامل‌ها برای موتور انطباق‌پذیر
 * @param {Array} factors [{id}]
 * @param {Array} plan برنامه سوالات ({factor_id, item_id, kind, reverse})
 * @param {Object} answerByItem {item_id: value}
 * @param {{min_per_factor:number, confidence_threshold:number}} cfg
 * @returns {Object} {factorId: {n, confidence, reliable}}
 */
function computeFactorStates(factors, plan, answerByItem, cfg) {
  const states = {};
  for (const f of factors) {
    const keyed = [];
    for (const e of plan) {
      if (e.kind !== 'standard' || e.factor_id !== f.id) continue;
      if (!(e.item_id in answerByItem)) continue;
      const v = answerByItem[e.item_id];
      keyed.push(e.reverse ? 4 - v : v);
    }
    const p = precision(keyed);
    states[f.id] = {
      n: p.n,
      confidence: p.confidence,
      reliable: p.n >= cfg.min_per_factor && p.confidence >= cfg.confidence_threshold,
    };
  }
  return states;
}

/** تبدیل میانگین خام (۰..۴) به شدت نسبی (۰..۱۰۰) — نه صدک جمعیتی */
function toRelative(meanRaw) {
  return Math.round((meanRaw / 4) * 100 * 10) / 10;
}

/** برچسب سطح نسبی (ثابت‌های سه‌تایی دامنه) */
function levelOf(relative) {
  if (relative <= 33.3) return { level: 'low', label: 'پایین' };
  if (relative <= 66.6) return { level: 'mid', label: 'متوسط' };
  return { level: 'high', label: 'بالا' };
}

/**
 * نمره‌دهی کامل یک جلسه
 * @param {object} params {
 *   factors: [{id, code, name}],
 *   answers: [{item_id, factor_id, kind, value, reverse, check, expected, relatedFactor}],
 * }
 */
function scoreSession(params) {
  const { factors, answers } = params;
  const std = answers.filter((a) => a.kind === 'standard');
  const val = answers.filter((a) => a.kind === 'validation');

  const scores = {};
  const confidence = {};
  let answeredTotal = 0;

  for (const f of factors) {
    const rows = std.filter((a) => a.factor_id === f.id);
    const keyed = rows.map((a) => (a.reverse ? 4 - a.value : a.value));
    const p = precision(keyed);
    answeredTotal += keyed.length;
    confidence[f.id] = p.confidence;
    if (!keyed.length) {
      scores[f.id] = { raw: null, relative: null, answered: 0, level: null, label: '—', sd: null };
      continue;
    }
    const rel = toRelative(p.mean);
    scores[f.id] = {
      raw: Math.round(p.mean * 100) / 100,
      relative: rel,
      norm: rel, // سازگاری با نماهای قدیمی
      answered: keyed.length,
      sd: Math.round(p.sd * 100) / 100,
      ...levelOf(rel),
    };
  }

  // ---------- هشدارهای اعتبار ----------
  const warnings = [];
  const addWarning = (code, factor, text) => warnings.push({ code, factor: factor || null, text });

  // ۱) توجه: سوال دستوری باید دقیقاً پاسخ مشخص‌شده را داشته باشد
  for (const a of val.filter((x) => x.check === 'attention' || x.check === 'attention2')) {
    if (a.expected !== null && a.expected !== undefined && a.value !== a.expected) {
      addWarning('attention', null, 'پاسخ به سوال کنترل توجه با دستور همخوانی نداشت.');
    }
  }

  // ۲) مطلوبیت اجتماعی: موافقت قوی با گزاره‌ای که تقریباً هیچ انسانی آن را ندارد
  for (const a of val.filter((x) => x.check === 'honesty')) {
    if (a.value >= 3) addWarning('social_desirability', null, 'الگوی پاسخ نشان‌دهنده ارائه تصویری بیش از حد ایده‌آل از خود است.');
  }

  // ۳) سازگاری: دو گزاره هم‌معنی باید پاسخ نزدیک داشته باشند
  const ca = val.find((x) => x.check === 'consistency_a');
  const cb = val.find((x) => x.check === 'consistency_b');
  if (ca && cb && Math.abs(ca.value - cb.value) >= 2) {
    addWarning('consistency', 'A', 'پاسخ به دو سوال هم‌معنی ناسازگار است (احتمال بی‌دقتی یا پاسخ تصادفی).');
  }

  // ۴) الگوی یکنواخت: همه پاسخ‌های یک عامل یکسان (پاسخ‌دهی خط‌صاف)
  for (const f of factors) {
    const keyed = std.filter((a) => a.factor_id === f.id).map((a) => (a.reverse ? 4 - a.value : a.value));
    if (keyed.length >= 15 && variance(keyed) === 0) {
      addWarning('uniform', f.code, `همه پاسخ‌های عامل ${f.name} یکسان است (الگوی خط‌صاف).`);
    }
  }

  const warningsCount = warnings.length;
  const validity = warningsCount === 0
    ? { status: 'valid', label: 'معتبر' }
    : warningsCount === 1
      ? { status: 'questionable', label: 'نیازمند بررسی' }
      : { status: 'invalid', label: 'نامعتبر — تفسیر با احتیاط' };

  const rels = Object.values(scores).map((s) => s.relative).filter((x) => x !== null);
  const overall = rels.length ? Math.round(mean(rels) * 10) / 10 : null;
  const confs = Object.values(confidence);
  const overallConfidence = confs.length ? Math.round(mean(confs) * 1000) / 1000 : 0;

  return {
    scores,
    confidence,
    warnings,
    warningsCount,
    validity,
    overall,
    overallConfidence,
    answeredTotal,
  };
}

/** توضیح روش‌شناختی که در گزارش نمایش داده می‌شود */
const METHOD_NOTE = 'نمره‌ها «شدت نسبی» روی دامنه ۰ تا ۱۰۰ هستند و صدک هنجاری جمعیت نیستند. '
  + 'اطمینان هر عامل دقت برآورد میانگین پاسخ‌های همین فرد است. این بانک سوال پیش از کاربرد بالینی باید توسط روان‌سنج اعتباریابی و هنجاریابی شود.';

module.exports = {
  METHOD_NOTE,
  SE_TARGET,
  SD_FLOOR,
  mean,
  variance,
  precision,
  computeConfidence,
  computeFactorStates,
  toRelative,
  levelOf,
  scoreSession,
};
