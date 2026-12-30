'use strict';
/** کاتالوگ آزمون‌ها. هر بسته‌ی فروش فهرستی از کدهای این کاتالوگ را در اختیار دارد. */
const CATALOG = Object.freeze({
  'neo-long': Object.freeze({
    code: 'neo-long',
    title: 'فرم بلند شخصیت (نئو-سبک)',
    summary: 'پنج حوزه و سی جنبه با انبار ۲۵۰ سؤال. تعداد سؤال‌ها به‌صورت تطبیقی تعیین می‌شود.',
    estimatedMinutes: '۱۵ تا ۲۵ دقیقه',
  }),
});

function getAssessment(code) {
  return CATALOG[code] || null;
}

function listAssessments() {
  return Object.values(CATALOG);
}

function parseCodes(text) {
  return String(text || '').split(',').map((s) => s.trim()).filter((s) => CATALOG[s]);
}

module.exports = { CATALOG, getAssessment, listAssessments, parseCodes };
