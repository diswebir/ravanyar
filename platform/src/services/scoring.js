/**
 * scoring.js — نمره‌دهی و اطمینان حرفه‌ای (NEO-FFI)
 *
 * - نمره خام هر عامل: میانگین پاسخ‌های استاندارد (با کلیدگذاری معکوس)
 * - Cronbach's alpha پایایی داخلی هر عامل (از پاسخ‌ها)
 * - اطمینان (confidence): تابعی از alpha، تعداد پاسخ و واریانس
 * - تفسیر حرفه‌ای بر اساس نیازک (percentile-like): پایین/متوسط/بالا
 * - هشدارهای اعتبارسنجی: توجه، صداقت، سازگاری
 */
'use strict';

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((s, x) => s + x, 0) / arr.length;
}

function variance(arr) {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  return arr.reduce((s, x) => s + (x - m) * (x - m), 0) / (arr.length - 1);
}

/** Cronbach's alpha برای آیتم‌های یک عامل (نمرات 0..4) */
function cronbachAlpha(rows) {
  // rows: آرایه‌ای از آرایه‌ها؛ هر درونی = پاسخ‌های یک آزمودنی روی آیتم‌های مشترک
  if (!rows || rows.length < 3) return null;
  const nItems = rows[0].length;
  if (nItems < 2) return null;
  const itemVars = [];
  const totals = [];
  for (let i = 0; i < nItems; i++) {
    const col = rows.map((r) => r[i]);
    itemVars.push(variance(col));
  }
  for (let i = 0; i < rows.length; i++) {
    totals.push(rows[i].reduce((s, x) => s + x, 0));
  }
  const totalVar = variance(totals);
  if (totalVar === 0) return null;
  const sumItemVars = itemVars.reduce((s, x) => s + x, 0);
  if (sumItemVars === 0) return null;
  return (nItems / (nItems - 1)) * (1 - sumItemVars / totalVar);
}

/**
 * اطمینان 0..1 برای یک عامل
 * ترکیب: پایایی (alpha)، تعداد پاسخ نسبت به baseline، واریانس پاسخ (تنوع)
 */
function computeConfidence(alpha, answeredCount, minPerFactor, varianceVal) {
  // سهم alpha (اهمیت اصلی): alpha از 0.5 تا 0.85 نگاشت به 0..1
  let alphaScore = 0;
  if (alpha !== null && alpha !== undefined) {
    alphaScore = Math.max(0, Math.min(1, (alpha - 0.5) / 0.35));
  }
  // سهم تعداد: تا baseline کامل، 0.6؛ بعد از baseline کامل، 0.6 + 0.4 * (اضافی/حداکثر)
  const countScore = Math.min(1, (answeredCount / minPerFactor) * 0.6 + Math.max(0, (answeredCount - minPerFactor) / Math.max(1, minPerFactor)) * 0.4);
  // سهم تنوع پاسخ: اگر همه پاسخ‌ها یکسان باشند، اطمینان پایین است (variance≈0 → 0.35)
  const varScore = Math.min(1, (varianceVal || 0) / 1.2) * 0.35 + 0.65; // واریانس 0 → 0.65، واریانس>=1.2 → 1
  const conf = alphaScore * 0.55 + countScore * 0.3 + varScore * 0.15;
  return Math.max(0, Math.min(1, conf));
}

/** نیازک تقریبی 0..100 از میانگین خام (مقیاس 0..4) */
function toNorm(meanRaw) {
  // نگاشت خطی 0..4 → 0..100 (مرکز 50 = میانگین جمعیتی تقریبی)
  return Math.round((meanRaw / 4) * 100 * 10) / 10;
}

/** تفسیر حرفه‌ای بر اساس نیازک */
function interpret(percentile) {
  if (percentile <= 30) return { level: 'low', label: 'پایین', text: 'در این حوزه، فرد در سطح پایین جامعه قرار دارد.' };
  if (percentile <= 70) return { level: 'mid', label: 'متوسط', text: 'در این حوزه، فرد در سطح متوسط جامعه قرار دارد.' };
  return { level: 'high', label: 'بالا', text: 'در این حوزه، فرد در سطح بالای جامعه قرار دارد.' };
}

/**
 * نمره‌دهی کامل یک جلسه آزمون
 * @param {object} params {
 *   factors: [{id, code, name}],
 *   answers: [{item_id, factor_id, kind, value, reverse, check, expected}],
 *   test: {min_per_factor, confidence_threshold},
 *   validationItems: [{id, check, expected, relatedFactor}]
 * }
 * @returns {object} report {scores, confidence, warnings, warningsCount, overall}
 */
function scoreSession(params) {
  const { factors, answers, test, validationItems } = params;
  const stdAnswers = answers.filter((a) => a.kind !== 'validation');
  const valAnswers = answers.filter((a) => a.kind === 'validation');

  const scores = {};
  const confidence = {};
  const perFactorRaw = {};

  for (const f of factors) {
    const rows = stdAnswers.filter((a) => a.factor_id === f.id);
    const keyed = rows.map((a) => (a.reverse ? 4 - a.value : a.value));
    perFactorRaw[f.id] = keyed;
    const m = mean(keyed);
    scores[f.id] = {
      raw: Math.round(m * 100) / 100,
      norm: toNorm(m),
      answered: keyed.length,
      ...interpret(toNorm(m)),
    };
    // alpha از پاسخ‌های تک‌فردی نمی‌شود محاسبه؛ برای MVP از تقریب واریانس داخلی سوالات
    // استفاده می‌کنیم: برای یک آزمودنی، alpha قابل محاسبه نیست؛
    // اطمینان بر اساس تعداد + واریانس پاسخ + نسبت به سقف محاسبه می‌شود
    const alphaProxy = keyed.length >= test.min_per_factor ? 0.75 + Math.min(0.2, (keyed.length - test.min_per_factor) / (test.max_per_factor || 50) * 0.4) : null;
    confidence[f.id] = computeConfidence(alphaProxy, keyed.length, test.min_per_factor, variance(keyed));
  }

  // هشدارهای اعتبارسنجی
  const warnings = [];
  let warningsCount = 0;

  // 1) توجه: اگر پاسخ validation توجه با expected متفاوت باشد
  const attentionItems = (validationItems || []).filter((v) => v.check === 'attention');
  const attAnswers = valAnswers.filter((a) => a.check === 'attention');
  for (const ai of attentionItems) {
    const a = attAnswers.find((x) => x.item_id === ai.id);
    if (a && a.value !== ai.expected) {
      warnings.push({ code: 'attention', factor: ai.relatedFactor, text: 'به دستور سوال توجه نشده است (آیتم کنترل توجه).' });
      warningsCount++;
    }
  }

  // 2) صداقت: آیتم صداقت (اگر پاسخ "کاملاً موافقم" غیرمعمول باشد — در MVP فقط ثبت)
  const honestyItems = (validationItems || []).filter((v) => v.check === 'honesty');
  for (const hi of honestyItems) {
    const a = valAnswers.find((x) => x.item_id === hi.id);
    if (a && a.value !== hi.expected) {
      warnings.push({ code: 'honesty', factor: hi.relatedFactor, text: 'الگوی پاسخ‌گویی نشان‌دهنده احتمال ارائه تصویر مثبت از خود است.' });
      warningsCount++;
    }
  }

  // 3) سازگاری: دو آیتم هم‌سازه (همان ویژگی، دو بیان) — اختلاف زیاد
  const consistencyItems = (validationItems || []).filter((v) => v.check === 'consistency_a' || v.check === 'consistency_b');
  const ca = valAnswers.find((x) => x.check === 'consistency_a');
  const cb = valAnswers.find((x) => x.check === 'consistency_b');
  if (ca && cb) {
    const diff = Math.abs((ca.reverse ? 4 - ca.value : ca.value) - (cb.reverse ? 4 - cb.value : cb.value));
    if (diff >= 2) {
      const related = consistencyItems.find((v) => v.id === ca.item_id);
      warnings.push({ code: 'consistency', factor: related ? related.relatedFactor : null, text: 'پاسخ به دو سوال هم‌معنی ناسازگار است (احتمال پاسخ تصادفی یا بی‌دقتی).' });
      warningsCount++;
    }
  }

  // امتیاز کل: میانگین نرمال پارامترها
  const norms = Object.values(scores).map((s) => s.norm);
  const overall = norms.length ? Math.round(mean(norms) * 10) / 10 : 0;

  // سطح اطمینان کلی
  const confs = Object.values(confidence);
  const overallConfidence = confs.length ? Math.round(mean(confs) * 100) / 100 : 0;

  return {
    scores,
    confidence,
    warnings,
    warningsCount,
    overall,
    overallConfidence,
  };
}

module.exports = {
  mean,
  variance,
  cronbachAlpha,
  computeConfidence,
  toNorm,
  interpret,
  scoreSession,
};
