'use strict';

/**
 * تقویم جلالی (هجری شمسی)
 * الگوریتم تبدیل بر اساس پیاده‌سازی استاندارد (jalaali-js)، بدون وابستگی خارجی.
 */

function div(a, b) {
  return ~~(a / b);
}
function mod(a, b) {
  return a - ~~(a / b) * b;
}

function jalCal(jy, withoutLeap) {
  const breaks = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
  const bl = breaks.length;
  const gy = jy + 621;
  let leapJ = -14;
  let jp = breaks[0];
  if (jy < jp || jy >= breaks[bl - 1]) throw new Error('Invalid Jalaali year ' + jy);
  let jump = 0;
  for (let i = 1; i < bl; i += 1) {
    const jm = breaks[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  let n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  if (!withoutLeap) {
    if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
    let leap = mod(mod(n + 1, 33) - 1, 4);
    if (leap === -1) leap = 4;
  }
  return { leap: 0, gy: gy, march: march };
}

function j2d(jy, jm, jd) {
  const r = jalCal(jy, true);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

function d2j(jdn) {
  let gy = d2g(jdn).gy;
  let jy = gy - 621;
  const r = jalCal(jy, false);
  let jdn1f = g2d(gy, 3, r.march);
  let k = jdn - jdn1f;
  let jm;
  let jd;
  if (k >= 0) {
    if (k <= 185) {
      jm = 1 + div(k, 31);
      jd = mod(k, 31) + 1;
      return { jy, jm, jd };
    }
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }
  jm = 7 + div(k, 30);
  jd = mod(k, 30) + 1;
  return { jy, jm, jd };
}

function g2d(gy, gm, gd) {
  let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

function d2g(jdn) {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];

/**
 * منطقه زمانی نمایش: تهران (UTC+03:30، بدون DST از ۱۴۰۱).
 * همه زمان‌ها در پایگاه‌داده UTC ذخیره می‌شوند؛ هاست ممکن است UTC یا هر منطقه دیگری
 * باشد، بنابراین نمایش نباید به ساعت محلی سرور وابسته باشد.
 */
const DISPLAY_TZ = 'Asia/Tehran';
const tehranFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: DISPLAY_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** ورودی را به Date تبدیل می‌کند؛ رشته‌های بدون منطقهٔ زمانی (فرمت DB) UTC فرض می‌شوند */
function toInstant(input) {
  if (input instanceof Date) return input;
  if (typeof input === 'string') {
    const s = input.trim();
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) {
      return new Date(s.replace(' ', 'T') + 'Z');
    }
    return new Date(s);
  }
  return new Date(input);
}

/** اجزای تاریخ/ساعت میلادی به وقت تهران */
function tehranParts(input) {
  const date = toInstant(input);
  if (isNaN(date.getTime())) return null;
  const p = {};
  for (const part of tehranFmt.formatToParts(date)) p[part.type] = part.value;
  const hour = Number(p.hour) % 24; // بعضی موتورها ساعت نیمه‌شب را 24 می‌دهند
  return { gy: Number(p.year), gm: Number(p.month), gd: Number(p.day), hour, minute: Number(p.minute) };
}

/** تبدیل زمان به {jy, jm, jd, monthName} بر اساس تاریخ تهران */
function toJalali(input) {
  if (input === null || input === undefined || input === '') return null;
  const t = tehranParts(input);
  if (!t) return null;
  const j = d2j(g2d(t.gy, t.gm, t.gd));
  return { ...j, monthName: MONTHS[j.jm - 1] };
}

/** رشته تاریخ شمسی؛ مثال: ۱۴۰۴/۰۹/۲۲ */
function faDigits(str, opts = {}) {
  if (opts.latinDigits) return String(str);
  return String(str).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

const pad2 = (n) => String(n).padStart(2, '0');

function formatJalali(input, opts = {}) {
  const j = toJalali(input);
  if (!j) return '—';
  if (opts.long) return faDigits(`${j.jd} ${j.monthName} ${j.jy}`, opts);
  if (opts.time) {
    const t = tehranParts(input);
    return faDigits(`${j.jy}/${pad2(j.jm)}/${pad2(j.jd)} ساعت ${pad2(t.hour)}:${pad2(t.minute)}`, opts);
  }
  return faDigits(`${j.jy}/${pad2(j.jm)}/${pad2(j.jd)}`, opts);
}

/** رشته تاریخ و ساعت شمسی (برای گزارش‌ها) به وقت تهران */
function formatJalaliDateTime(input, opts = {}) {
  const j = toJalali(input);
  if (!j) return '—';
  const t = tehranParts(input);
  return faDigits(`${j.jy}/${pad2(j.jm)}/${pad2(j.jd)} - ${pad2(t.hour)}:${pad2(t.minute)}`, opts);
}

/** سن از تاریخ تولد */
function ageFrom(jalaliOrGregorian) {
  const d = new Date(jalaliOrGregorian);
  if (isNaN(d.getTime())) return null;
  const diff = Date.now() - d.getTime();
  return Math.floor(diff / (365.25 * 24 * 3600 * 1000));
}

/** تاریخ میلادی وقت تهران به فرم YYYY-MM-DD (برای گروه‌بندی روزانه) */
function tehranDate(input = new Date()) {
  const t = tehranParts(input);
  if (!t) return null;
  return `${t.gy}-${pad2(t.gm)}-${pad2(t.gd)}`;
}

/** انحراف ثابت تهران از UTC بر حسب دقیقه (+۰۳:۳۰؛ بدون DST از ۱۴۰۱) */
const TEHRAN_OFFSET_MINUTES = 210;

module.exports = {
  tehranDate,
  TEHRAN_OFFSET_MINUTES, toJalali, formatJalali, formatJalaliDateTime, ageFrom, MONTHS };
