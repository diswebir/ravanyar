'use strict';
// خروجی CSV امن برای Excel: escape کامل و خنثی‌سازی فرمول (CSV injection)
const FORMULA_START = /^[=+\-@\t\r]/;

function cell(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (FORMULA_START.test(s)) s = `'${s}`; // مقدار متنی که با = یا + شروع شود، اجرا نمی‌شود
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(headers, rows) {
  const lines = [headers.map(cell).join(',')];
  for (const r of rows) lines.push(r.map(cell).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

module.exports = { cell, toCsv };
