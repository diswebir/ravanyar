'use strict';
/**
 * ابزارهای قالب‌سازی. قاعده‌ی کلی: هر مقدار پویا باید با esc() عبور کند.
 * همه‌ی توابع این فایل، رشته‌ی HTML امن برمی‌گردانند.
 */

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function esc(value) {
  return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

const dateFmt = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Tehran',
});
const dateTimeFmt = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tehran',
});

function toDate(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function fmtDate(value) {
  const d = toDate(value);
  return d ? dateFmt.format(d) : '—';
}

function fmtDateTime(value) {
  const d = toDate(value);
  return d ? dateTimeFmt.format(d) : '—';
}

function fmtNumber(value, digits = 0) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return Number(value).toLocaleString('fa-IR', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

function badge(text, tone = 'neutral') {
  return `<span class="badge badge-${esc(tone)}">${esc(text)}</span>`;
}

function alert(text, tone = 'info') {
  const role = tone === 'danger' || tone === 'warning' ? 'alert' : 'status';
  return `<div class="alert alert-${esc(tone)}" role="${role}">${esc(text)}</div>`;
}

function empty(text) {
  return `<div class="empty">${esc(text)}</div>`;
}

/** نوار پیشرفت؛ value در بازه‌ی ۰ تا ۱۰۰ */
function meter(value, label = '') {
  const v = value === null || value === undefined ? 0 : Math.max(0, Math.min(100, Math.round(value)));
  return `<div class="meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${v}" aria-label="${esc(label)}"><span class="meter-fill" style="width:${v}%"></span></div>`;
}

function statCard(label, value, hint = '', tone = 'teal') {
  return `<div class="stat stat-${esc(tone)}"><div class="stat-label">${esc(label)}</div><div class="stat-value">${esc(value)}</div>${hint ? `<div class="stat-hint">${esc(hint)}</div>` : ''}</div>`;
}

function csrfField(token) {
  return `<input type="hidden" name="_csrf" value="${esc(token)}">`;
}

module.exports = {
  esc,
  fmtDate,
  fmtDateTime,
  fmtNumber,
  badge,
  alert,
  empty,
  meter,
  statCard,
  csrfField,
};
