'use strict';

/** Input normalisation and validation helpers. Every function returns { value } or { error }. */

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

function toLatinDigits(input) {
  return String(input ?? '')
    .replace(/[۰-۹]/g, d => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, d => String(ARABIC_DIGITS.indexOf(d)));
}

/** Trims, converts Persian/Arabic digits, and removes zero-width characters. */
function cleanText(input, maxLength) {
  return toLatinDigits(input)
    .replace(/[\u200B-\u200F\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function requiredText(input, { label, max = 160 }) {
  const value = cleanText(input, max + 1);
  if (!value) return { error: `${label} را وارد کنید.` };
  if (value.length > max) return { error: `${label} نباید بیشتر از ${max} نویسه باشد.` };
  return { value };
}

function optionalMobile(input) {
  const raw = cleanText(input, 40);
  if (!raw) return { value: null };
  const compact = raw.replace(/[\s-]/g, '');
  if (!/^\+?\d{7,15}$/.test(compact)) return { error: 'شمارهٔ تماس معتبر نیست.' };
  return { value: compact };
}

function normalizeEmail(input) {
  return cleanText(input, 190).toLowerCase();
}

function validEmail(input) {
  const value = normalizeEmail(input);
  if (!value || value.length > 190 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return { error: 'ایمیل معتبر نیست.' };
  }
  return { value };
}

function validPassword(input, label = 'رمز عبور') {
  const value = String(input ?? '');
  if (value.length < 12) return { error: `${label} باید حداقل ۱۲ نویسه باشد.` };
  if (value.length > 200) return { error: `${label} بیش از حد طولانی است.` };
  return { value };
}

function optionalBirthYear(input, now = new Date()) {
  const raw = cleanText(input, 8);
  if (!raw) return { value: null };
  if (!/^\d{4}$/.test(raw)) return { error: 'سال تولد باید چهار رقم میلادی باشد.' };
  const year = Number(raw);
  const currentYear = now.getUTCFullYear();
  if (year < 1900 || year > currentYear) return { error: 'سال تولد معتبر نیست.' };
  return { value: year };
}

/** True when birth year indicates an adult (18+) at the given date. Null birth year is unknown. */
function isAdultByBirthYear(birthYear, now = new Date()) {
  if (!birthYear) return null;
  return now.getUTCFullYear() - Number(birthYear) >= 18;
}

function positiveInt(input, { label, min = 1, max = 1000000 }) {
  const raw = cleanText(input, 12);
  if (!/^\d+$/.test(raw)) return { error: `${label} باید عدد صحیح باشد.` };
  const value = Number(raw);
  if (value < min || value > max) return { error: `${label} باید بین ${min} و ${max} باشد.` };
  return { value };
}

/** Accepts YYYY-MM-DD and rejects impossible calendar dates. Empty means null. */
function optionalDate(input) {
  const raw = cleanText(input, 10);
  if (!raw) return { value: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { error: 'تاریخ معتبر نیست.' };
  const [y, m, d] = raw.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    return { error: 'تاریخ معتبر نیست.' };
  }
  return { value: raw };
}

/** https URL for production, or http://localhost (and 127.0.0.1) for local testing only. */
function isAllowedPublicUrl(value) {
  let url;
  try {
    url = new URL(String(value || ''));
  } catch {
    return false;
  }
  if (url.username || url.password || url.search || url.hash) return false;
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
}

const ROLE_LABELS = {
  superadmin: 'مدیر سامانه',
  admin: 'مدیر مرکز',
  psychologist: 'روان‌شناس',
  secretary: 'منشی',
};

module.exports = {
  toLatinDigits,
  cleanText,
  requiredText,
  optionalMobile,
  normalizeEmail,
  validEmail,
  validPassword,
  optionalBirthYear,
  isAdultByBirthYear,
  positiveInt,
  optionalDate,
  isAllowedPublicUrl,
  ROLE_LABELS,
};
