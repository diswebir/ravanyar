/**
 * examEngine.js — موتور انطباق‌پذیر هوشمند آزمون
 *
 * منطق:
 * 1. برنامه کامل از ابتدا ساخته می‌شود: baseline (min_per_factor از هر پارامتر)
 *    + جای ذخیره (تا max_per_factor) به‌صورت round-robin بین پارامترها
 *    → هرگز دو سوال از یک پارامتر پشت‌سرهم قرار نمی‌گیرد
 * 2. سوالات validation در بازه‌های متناوب درج می‌شوند
 * 3. سازگاری در زمان اجرا: بعد از هر پاسخ، اطمینان هر پارامتر محاسبه می‌شود؛
 *    پارامترهایی که به آستانه اطمینان رسیده‌اند، سوالات باقی‌مانده‌شان رد می‌شوند
 *    (پرش انطباقی) — قاعده «بدون پشت‌سرهم» در نمایش رعایت می‌شود
 * 4. پایان: وقتی هیچ سوال نمایش‌دادنی نماند (یا سقف total_max)
 */
'use strict';

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * ساخت برنامه کامل سوالات (baseline + ذخایر + validation)
 * @param {object} test { min_per_factor, max_per_factor, reserve_additional, total_max, confidence_threshold }
 * @param {Array} factors [{id, ...}]
 * @param {Array} items سوالات استاندارد [{id, factor_id, keying}]
 * @param {Array} validationItems [{id, check, expected, relatedFactor}]
 */
function buildPlan(test, factors, items, validationItems) {
  const perFactor = {};
  for (const f of factors) perFactor[f.id] = [];

  for (const it of items) {
    if (it.factor_id in perFactor) perFactor[it.factor_id].push(it);
  }

  // baseline + ذخایر: برای هر پارامتر، تا سقف max_per_factor (ولی baseline حداقل min)
  const pools = {};
  const target = {};
  for (const f of factors) {
    const pool = shuffle(perFactor[f.id]);
    const baseline = Math.min(test.min_per_factor, pool.length);
    const withReserve = Math.min(
      baseline + (test.reserve_additional || 0),
      test.max_per_factor || pool.length,
      pool.length
    );
    target[f.id] = withReserve;
    pools[f.id] = pool.slice(0, withReserve);
  }

  // پخش round-roban با چرخش اشاره‌گر (هیچ دو سوال هم‌پارامتر پشت‌سرهم نیست)
  const factorOrder = shuffle(factors.map((f) => f.id));
  const planSteps = [];
  let lastFactor = null;
  let cursor = 0;
  let totalGuard = 0;
  const totalMax = test.total_max || 999;

  while (totalGuard < totalMax * 2) {
    let pushed = false;
    for (let k = 0; k < factorOrder.length; k++) {
      const idx = (cursor + k) % factorOrder.length;
      const fid = factorOrder[idx];
      if (!pools[fid] || !pools[fid].length) continue;
      if (fid === lastFactor) continue; // عدم پشت‌سرهم‌پرسش
      const it = pools[fid].shift();
      planSteps.push({
        factor_id: fid,
        item_id: it.id,
        kind: 'standard',
        reverse: it.keying === 'reverse',
      });
      lastFactor = fid;
      cursor = (idx + 1) % factorOrder.length;
      pushed = true;
      totalGuard++;
      break;
    }
    if (!pushed) {
      // فقط وقتی یک پارامتر باقی مانده باشد — برای رعایت قاعده، متوقف می‌شویم
      break;
    }
    if (planSteps.length >= totalMax) break;
  }

  // درج سوالات validation هر N سوال
  const withVal = insertValidationItems(planSteps, validationItems || [], 10);
  return withVal;
}

/**
 * درج سوالات validation در بازه‌های متناوب
 */
function insertValidationItems(plan, validationItems, everyN = 10) {
  if (!plan.length) return plan.slice();
  const result = [];
  let vi = 0;
  for (let i = 0; i < plan.length; i++) {
    result.push(plan[i]);
    if ((i + 1) % everyN === 0 && vi < validationItems.length) {
      const v = validationItems[vi];
      result.push({
        factor_id: null,
        item_id: v.id,
        kind: 'validation',
        check: v.check,
        expected: v.expected,
        relatedFactor: v.relatedFactor,
      });
      vi++;
    }
  }
  while (vi < validationItems.length) {
    const v = validationItems[vi];
    result.push({
      factor_id: null,
      item_id: v.id,
      kind: 'validation',
      check: v.check,
      expected: v.expected,
      relatedFactor: v.relatedFactor,
    });
    vi++;
  }
  return result;
}

/**
 * انتخاب سوال بعدی در زمان اجرا (پرش انطباقی + قاعده بدون پشت‌سرهم)
 *
 * @param {Array} plan برنامه کامل
 * @param {Set} answeredItemIds شناسه پاسخ‌داده‌شده‌ها
 * @param {string|null} lastFactor پارامتر آخرین سوال نمایش‌داده‌شده
 * @param {object} confidences اطمینان فعلی هر پارامتر {factorId: 0..1}
 * @param {object} test تنظیمات آزمون
 * @param {Array} factors عوامل
 * @returns {object|null} ورودی بعدی برنامه یا null (پایان آزمون)
 */
function getNextQuestion(plan, answeredItemIds, lastFactor, confidences, test, factors) {
  const factorById = {};
  for (const f of factors) factorById[f.id] = f;

  for (const entry of plan) {
    if (answeredItemIds.has(entry.item_id)) continue;

    if (entry.kind === 'validation') {
      return entry; // سوالات اعتبارسنجی همیشه نمایش داده می‌شوند
    }

    // پرش انطباقی: پارامتری که به اطمینان رسیده و حداقل baseline را دارد
    const conf = confidences[entry.factor_id];
    if (
      conf !== undefined &&
      conf >= (test.confidence_threshold || 0.75) &&
      hasMinAnswered(answeredItemIds, plan, entry.factor_id, test)
    ) {
      continue;
    }

    // قاعده بدون پشت‌سرهم
    if (lastFactor !== null && entry.factor_id === lastFactor) {
      continue;
    }

    return entry;
  }
  return null; // هیچ سوال نمایش‌دادنی نماند → پایان
}

function hasMinAnswered(answeredItemIds, plan, factorId, test) {
  let n = 0;
  for (const e of plan) {
    if (e.factor_id === factorId && e.kind === 'standard' && answeredItemIds.has(e.item_id)) n++;
  }
  return n >= (test.min_per_factor || 20);
}

module.exports = {
  shuffle,
  buildPlan,
  insertValidationItems,
  getNextQuestion,
  hasMinAnswered,
};
