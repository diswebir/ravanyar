'use strict';

/** Display helpers: Jalali dates in Tehran time, Persian numerals, and status labels. */

const TZ = 'Asia/Tehran';

const dateFormatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  timeZone: TZ,
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});
const dateTimeFormatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  timeZone: TZ,
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function toDate(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDate(value) {
  const d = toDate(value);
  return d ? dateFormatter.format(d) : '—';
}

function formatDateTime(value) {
  const d = toDate(value);
  return d ? dateTimeFormatter.format(d) : '—';
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString('fa-IR');
}

function formatScore(value) {
  return Number.isFinite(Number(value)) ? Number(value).toLocaleString('fa-IR') : '—';
}

const STATUS_LABELS = {
  pending: 'در انتظار شروع',
  started: 'در حال انجام',
  completed: 'تکمیل‌شده',
  revoked: 'لغوشده',
  expired: 'منقضی‌شده',
};

const STATUS_TONES = {
  pending: 'amber',
  started: 'blue',
  completed: 'green',
  revoked: 'red',
  expired: 'gray',
};

function statusLabel(status) {
  return STATUS_LABELS[status] || status;
}

function statusTone(status) {
  return STATUS_TONES[status] || 'gray';
}

/** Current UTC date as YYYY-MM-DD (used for plan expiry comparisons). */
function utcDateString(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

module.exports = {
  formatDate,
  formatDateTime,
  formatNumber,
  formatScore,
  statusLabel,
  statusTone,
  utcDateString,
};
