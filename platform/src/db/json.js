/**
 * json.js — خواندن ستون‌های JSON
 * mysql2 ستون‌های نوع JSON را از قبل به شیء تبدیل می‌کند؛ ولی برای سازگاری با
 * ستون‌های TEXT و داده‌های قدیمی، رشته هم پذیرفته می‌شود.
 */
'use strict';

function parseJsonCol(value, fallback = null) {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'object') return value; // قبلاً توسط mysql2 تجزیه شده
  try {
    return JSON.parse(value);
  } catch (_) {
    return fallback;
  }
}

module.exports = { parseJsonCol };
