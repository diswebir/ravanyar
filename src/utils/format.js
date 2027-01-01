'use strict';

const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

function faNum(val, decimals = null) {
  if (val === null || val === undefined || val === '') return '—';
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  const s = decimals !== null ? n.toFixed(decimals) : String(n);
  return s.replace(/\d/g, (d) => FA_DIGITS[d]).replace('.', '٫');
}

function makeFmt(timezone = 'Asia/Tehran') {
  const dateFmt = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    timeZone: timezone,
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const dateTimeFmt = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    timeZone: timezone,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  function toDate(v) {
    if (!v) return null;
    const d = v instanceof Date ? v : new Date(String(v));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return {
    date: (v) => { const d = toDate(v); return d ? dateFmt.format(d) : '—'; },
    dateTime: (v) => { const d = toDate(v); return d ? dateTimeFmt.format(d) : '—'; },
    num: faNum,
    durationSec: (sec) => {
      if (!Number.isFinite(sec) || sec <= 0) return '—';
      const m = Math.floor(sec / 60);
      const s = Math.round(sec % 60);
      return m > 0 ? `${faNum(m)} دقیقه و ${faNum(s)} ثانیه` : `${faNum(s)} ثانیه`;
    },
    msToSec: (ms) => (Number.isFinite(ms) ? `${faNum((ms / 1000).toFixed(1))} ثانیه` : '—'),
  };
}

const ROLE_LABEL = {
  admin: 'مدیر کلینیک',
  psychologist: 'روان‌شناس / متخصص',
  secretary: 'منشی',
};

const STATUS_LABEL = {
  pending: 'در انتظار شروع',
  in_progress: 'در حال انجام',
  completed: 'تکمیل شده',
  expired: 'منقضی شده',
  cancelled: 'لغو شده',
  active: 'فعال',
  disabled: 'غیرفعال',
  archived: 'بایگانی',
};

const GENDER_LABEL = {
  female: 'زن',
  male: 'مرد',
  other: 'سایر',
};

const VALIDITY_LABEL = {
  valid: 'معتبر و قابل استناد',
  caution: 'نیازمند بررسی متخصص',
  invalid: 'نامعتبر / مشکوک به پاسخ‌دهی غیرواقعی',
};

const BAND_LABEL = {
  very_low: 'بسیار پایین',
  low: 'پایین',
  average: 'متوسط',
  high: 'بالا',
  very_high: 'خیلی بالا',
};

const PROCTOR_EVENT_LABEL = {
  visibility_hidden: 'خروج از تب آزمون',
  window_blur: 'از دست دادن فوکوس پنجره',
  fullscreen_exit: 'خروج از حالت تمام‌صفحه',
  copy_attempt: 'تلاش برای کپی متن',
  cut_attempt: 'تلاش برای برش متن',
  paste_attempt: 'تلاش برای چسباندن متن',
  context_menu: 'کلیک راست روی صفحه',
  devtools_shortcut: 'فشردن کلید ابزار توسعه‌دهنده',
  devtools_resize: 'تغییر مشکوک ابعاد صفحه (احتمال DevTools)',
  multi_tab: 'باز کردن لینک در تب دیگر',
  idle_gap: 'توقف طولانی روی یک سؤال',
  rapid_answer: 'پاسخ بسیار سریع',
  answer_revised: 'بازنگری و تغییر پاسخ قبلی',
};

const AUDIT_LABEL = {
  'auth.login': 'ورود به سامانه',
  'auth.login_failed': 'تلاش ناموفق ورود',
  'auth.logout': 'خروج از سامانه',
  'auth.password_change': 'تغییر رمز عبور',
  'client.create': 'ثبت مراجع جدید',
  'client.update': 'ویرایش پرونده مراجع',
  'client.delete': 'حذف کامل پرونده مراجع',
  'couple.create': 'ایجاد پرونده زوج (پیش از ازدواج)',
  'couple.note': 'ثبت یادداشت بالینی زوج',
  'couple.lock': 'تأیید و قفل گزارش زوج',
  'couple.delete': 'حذف پرونده زوج',
  'assessment.create': 'صدور لینک و QR آزمون',
  'assessment.regenerate': 'بازتولید QR و ابطال لینک قبلی',
  'assessment.cancel': 'لغو لینک آزمون',
  'assessment.complete': 'تکمیل آزمون توسط مراجع',
  'assessment.note': 'ثبت یادداشت بالینی گزارش',
  'assessment.lock': 'تأیید و قفل گزارش',
  'staff.create': 'افزودن کاربر کلینیک',
  'staff.status': 'تغییر وضعیت کاربر',
  'staff.password': 'بازنشانی رمز کاربر',
  'settings.update': 'ویرایش تنظیمات کلینیک',
  'export.csv': 'دریافت خروجی CSV',
  'backup.download': 'دریافت فایل پشتیبان کلینیک',
  'system.installed': 'نصب اولیه سامانه',
  'system.demo_imported': 'درون‌ریزی دیتای دمو',
};

function normalizeIranPhone(raw) {
  const digits = String(raw || '').replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+98')) return digits.slice(1);
  if (digits.startsWith('0098')) return digits.slice(2);
  if (digits.startsWith('98') && digits.length >= 12) return digits;
  if (digits.startsWith('09') && digits.length === 11) return `98${digits.slice(1)}`;
  if (digits.startsWith('9') && digits.length === 10) return `98${digits}`;
  return digits.replace(/^\+/, '');
}

const LIKERT = [
  { value: 0, code: 'الف', label: 'کاملاً مخالفم', short: 'کاملاً مخالفم' },
  { value: 1, code: 'ب', label: 'مخالفم', short: 'مخالفم' },
  { value: 2, code: 'ج', label: 'نظری ندارم', short: 'نظری ندارم' },
  { value: 3, code: 'د', label: 'موافقم', short: 'موافقم' },
  { value: 4, code: 'ه', label: 'کاملاً موافقم', short: 'کاملاً موافقم' },
];

module.exports = {
  faNum,
  makeFmt,
  ROLE_LABEL,
  STATUS_LABEL,
  GENDER_LABEL,
  VALIDITY_LABEL,
  BAND_LABEL,
  PROCTOR_EVENT_LABEL,
  AUDIT_LABEL,
  LIKERT,
  normalizeIranPhone,
};
