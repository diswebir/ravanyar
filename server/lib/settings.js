'use strict';
/**
 * server/lib/settings.js — تنظیمات مرکز: یک‌سازسازی و اعتبارسنجی متمرکز.
 *
 * دو نکته مهم (ایرادهای واقعی که قبلاً وجود داشت):
 *  ۱) به‌روزرسانی جزئی: اگر کلاینت فقط یک کلید را بفرستد، بقیه کلیدها باید
 *     از تنظیمات فعلی حفظ شوند (وگرنه مثلاً strict_anti_cheat بی‌صدا false می‌شد).
 *  ۲) مقادیر نامعتبر باید اصلاح/رد شوند، نه اینکه NaN در دیتابیس ذخیره شود.
 */
const U = require('./util');
const V = require('./validate');
const DATA = require('../data');

/** کدهای فرم مجاز از تعریف آزمون */
function formCodes() {
  try {
    return (DATA.defs().forms || []).map((f) => f.code);
  } catch (e) {
    return [];
  }
}

const LIMITS = {
  min_item_ms: [250, 5000],   // حداقل زمان پاسخ (میلی‌ثانیه) — زیر ۲۵۰ عملاً بی‌اثر است
  exam_minutes: [10, 180],    // مدت آزمون (دقیقه)
};
// فقط کلیدهایی که واقعاً در کد مصرف می‌شوند (MVP: بدون سوئیچ مرده)
const BOOLS = ['strict_anti_cheat', 'require_fullscreen', 'show_report_to_client'];

/**
 * تبدیل ورودی به عدد، با تحمل ارقام فارسی/عربی و جداکننده هزارگان.
 * هر چیز دیگر (متن قاطی، آبجکت، بولین) NaN می‌دهد تا به خطای ۴۲۲ برسد —
 * نه اینکه بی‌صدا ۰ یا NaN داخل دیتابیس بنشیند.
 */
function toNum(src) {
  if (typeof src === 'number') return Number.isFinite(src) ? src : NaN;
  if (typeof src !== 'string') return NaN;
  const t = U.denum(src).replace(/[\s٬,_]/g, '');
  return /^-?\d+(\.\d+)?$/.test(t) && t !== '' ? Number(t) : NaN;
}

/**
 * sanitize(next, prev) → آبجکت تنظیمات سالم و کامل.
 * @param {object} next تغییرات درخواستی (ممکن است ناقص باشد)
 * @param {object} prev تنظیمات فعلی مرکز
 * @param {object} opts  { validateForm:true } → فرم ناشناخته رد می‌شود (نه جایگزینی بی‌صدا)
 */
function sanitize(next, prev, opts = {}) {
  const n = (next && typeof next === 'object') ? next : {};
  const p = (prev && typeof prev === 'object') ? prev : {};
  /** مقدار مؤثر: فقط مقدار «واقعاً ارسال‌شده» جای قبلی را می‌گیرد؛ null/undefined/'' = بدون تغییر */
  const val = (k, allowEmpty) => {
    const pick = (o) => {
      if (!(k in o) || o[k] === null || o[k] === undefined) return undefined;
      if (!allowEmpty && o[k] === '') return undefined; // رشته خالی = بدون تغییر (مگر allowEmpty)
      return o[k];
    };
    const a = pick(n);
    return a !== undefined ? a : pick(p);
  };
  const out = {};

  for (const k of BOOLS) {
    const v = val(k);
    out[k] = v === undefined ? (k === 'strict_anti_cheat' || k === 'require_fullscreen') : !!v;
  }

  // اعداد
  for (const k of Object.keys(LIMITS)) {
    const [lo, hi] = LIMITS[k];
    const src = val(k);
    if (src === undefined) {
      out[k] = k === 'min_item_ms' ? 900 : 45;
    } else {
      const v = toNum(src);
      if (!Number.isFinite(v)) { const e = new Error('مقدار «' + k + '» باید عدد باشد'); e.http = 422; e.code = 'E_VALIDATION'; e.field = k; throw e; }
      out[k] = Math.round(U.clamp(v, lo, hi));
    }
  }

  // فرم پیش‌فرض
  const allowed = formCodes();
  const form = String(val('default_form') || 'adaptive').slice(0, 30);
  if (allowed.length && !allowed.includes(form)) {
    if (opts.validateForm) {
      const e = new Error('فرم آزمون «' + form + '» شناخته‌شده نیست. مجاز: ' + allowed.join('، '));
      e.http = 422; e.code = 'E_VALIDATION'; e.field = 'default_form';
      throw e;
    }
    out.default_form = allowed.includes(p.default_form) ? p.default_form : allowed[0];
  } else {
    out.default_form = form;
  }

  // یادداشت داخلی مرکز (آزاد، کوتاه؛ رشته خالی = پاک‌کردن)
  const noteRaw = val('note', true);
  out.note = V.str(noteRaw === undefined ? '' : noteRaw, { max: 160 }) || '';
  return out;
}

/** کلیدهای قابل تغییر توسط خود مرکز (سوپر همه را می‌تواند) */
const CENTER_KEYS = ['strict_anti_cheat', 'require_fullscreen', 'default_form', 'min_item_ms', 'exam_minutes', 'show_report_to_client', 'note'];
function pickCenterKeys(x) {
  const o = (x && typeof x === 'object') ? x : {};
  const out = {};
  for (const k of CENTER_KEYS) if (k in o && o[k] !== null && o[k] !== undefined) out[k] = o[k];
  return out;
}

module.exports = { sanitize, pickCenterKeys, CENTER_KEYS, BOOLS, LIMITS, formCodes };
