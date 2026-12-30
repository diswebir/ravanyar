/**
 * examEngine.js — موتور انطباق‌پذیر آزمون
 *
 * ۱. buildPlan: برای هر عامل بانک کامل (تا max_per_factor، پیش‌فرض ۵۰) به ترتیب تصادفی
 *    در یک برنامه ثابت قرار می‌گیرد؛ عوامل round-robin پخش می‌شوند تا
 *    هرگز دو سوال یک عامل پشت‌سرهم نباشد. سوال‌های اعتبارسنجی هر N سوال درج می‌شوند.
 * ۲. nextQuestion (زمان اجرا): سوال‌ها به ترتیب برنامه داده می‌شوند، با دو قاعده:
 *    - عاملی که «قابل‌اعتماد» شده (n ≥ min_per_factor و دقت ≥ آستانه) دیگر پرسیده نمی‌شود
 *      (پرش انطباقی)؛ بنابراین ذخایر تا رسیدن به دقت هدف استفاده می‌شوند.
 *    - سوال هم‌عامل آخرین پاسخ داده‌شده، رد می‌شود (بدون پشت‌سرهم).
 * ۳. پایان: وقتی سوال نمایش‌دادنی نماند (همه عامل‌ها دقت لازم را دارند یا بانک تمام شد).
 */
'use strict';

const VALIDATION_EVERY = 10;

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function validationEntry(v) {
  return {
    factor_id: null,
    item_id: v.id,
    kind: 'validation',
    check: v.check,
    expected: v.expected,
    relatedFactor: v.relatedFactor || null,
  };
}

/**
 * ساخت برنامه کامل سوالات
 * @param {{max_per_factor:number, total_max:number}} test
 * @param {Array<{id:number}>} factors
 * @param {Array<{id:number, factor_id:number, keying:string}>} items سوالات استاندارد فعال
 * @param {Array<{id:number, check:string, expected:number|null, relatedFactor:string|null}>} validationItems
 */
function buildPlan(test, factors, items, validationItems) {
  const perFactor = new Map(factors.map((f) => [f.id, []]));
  for (const it of items) {
    if (perFactor.has(it.factor_id)) perFactor.get(it.factor_id).push(it);
  }
  const cap = test.max_per_factor || 50;
  const queues = new Map();
  for (const f of factors) {
    queues.set(f.id, shuffle(perFactor.get(f.id)).slice(0, cap));
  }

  const order = shuffle(factors.map((f) => f.id));
  const totalMax = test.total_max || 9999;
  const standard = [];
  let last = null;
  let cursor = 0;

  while (standard.length < totalMax) {
    let chosen = null;
    for (let k = 0; k < order.length; k++) {
      const idx = (cursor + k) % order.length;
      const fid = order[idx];
      if (fid === last || !queues.get(fid).length) continue;
      chosen = { fid, idx };
      break;
    }
    if (!chosen) break; // فقط یک عامل باقی مانده؛ برای رعایت قاعده متوقف می‌شویم
    const it = queues.get(chosen.fid).shift();
    standard.push({ factor_id: chosen.fid, item_id: it.id, kind: 'standard', reverse: it.keying === 'reverse' });
    last = chosen.fid;
    cursor = (chosen.idx + 1) % order.length;
  }

  // درج سوالات اعتبارسنجی هر N سوال استاندارد
  const vals = (validationItems || []).slice();
  const plan = [];
  standard.forEach((entry, i) => {
    plan.push(entry);
    if ((i + 1) % VALIDATION_EVERY === 0 && vals.length) plan.push(validationEntry(vals.shift()));
  });
  while (vals.length) plan.push(validationEntry(vals.shift()));
  return plan;
}

/**
 * سوال بعدی بر اساس پاسخ‌های ثبت‌شده
 * @param {Array} plan برنامه کامل
 * @param {Set<number>} answeredIds شناسه سوال‌های پاسخ‌داده‌شده
 * @param {Object} states وضعیت هر عامل {factorId: {reliable:boolean}}
 * @returns {Object|null} ورودی برنامه یا null (پایان)
 */
/**
 * سوال بعدی را از برنامه انتخاب می‌کند.
 * @param {Array} plan برنامه کامل جلسه (به ترتیب)
 * @param {Set<number>} answeredIds شناسه سوال‌های پاسخ‌داده‌شده
 * @param {Object} states وضعیت دقت هر عامل ({reliable})
 * @param {number|null} lastItemId آخرین سوالی که «واقعاً» پرسیده شد (ترتیب پاسخ‌ها)
 */
function nextQuestion(plan, answeredIds, states, lastItemId) {
  let lastFactor = null;
  if (lastItemId !== undefined && lastItemId !== null) {
    const lastEntry = plan.find((e) => e.item_id === lastItemId);
    lastFactor = lastEntry && lastEntry.kind === 'standard' ? lastEntry.factor_id : null;
  } else {
    // بدون اطلاع از ترتیب واقعی: آخرین عامل در ترتیب برنامه (تقریب)
    for (const e of plan) {
      if (e.kind === 'standard' && answeredIds.has(e.item_id)) lastFactor = e.factor_id;
    }
  }
  // کاندیدای پشتیبان: اگر همه عامل‌های ناقص به‌خاطر قاعده «بدون پشت‌سرهم» مسدود باشند،
  // یک سوال ذخیره (reserve) از عامل قابل‌اعتماد دیگر درج می‌شود تا عامل ناقص به دقت برسد.
  let filler = null;
  let blocked = false; // آیا عاملی ناقص مانده که فقط به‌خاطر قاعده پشت‌سرهم مسدود است؟
  for (const entry of plan) {
    if (answeredIds.has(entry.item_id)) continue;
    if (entry.kind === 'validation') return entry;
    const st = states[entry.factor_id];
    if (st && st.reliable) {
      if (!filler && entry.factor_id !== lastFactor) filler = entry;
      continue; // پرش انطباقی: عامل به دقت هدف رسیده است
    }
    if (entry.factor_id === lastFactor) { blocked = true; continue; } // هرگز دو سوال پشت‌سرهم از یک عامل
    return entry;
  }
  return blocked ? filler : null;
}

module.exports = { shuffle, buildPlan, nextQuestion, VALIDATION_EVERY };
