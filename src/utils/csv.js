'use strict';

function csvCell(val) {
  let s = val === null || val === undefined ? '' : String(val);
  // جلوگیری از CSV / Formula Injection در Excel
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCsv(headers, rows) {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvCell).join(','));
  }
  return '\uFEFF' + lines.join('\r\n');
}

module.exports = { csvCell, toCsv };
