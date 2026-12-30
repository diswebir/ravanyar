'use strict';
// قالب‌بندی تاریخ شمسی و برچسب‌های فارسی

const ROLE_LABEL = { superadmin: 'مدیر کل', owner: 'مالک مرکز', secretary: 'منشی' };
const STATUS_LABEL = {
  pending: 'منتظر ورود',
  in_progress: 'در حال آزمون',
  completed: 'تکمیل شده',
  expired: 'منقضی',
  active: 'فعال',
  suspended: 'تعلیق',
  disabled: 'غیرفعال',
  valid: 'معتبر',
  review: 'نیازمند بررسی',
  invalid: 'نامعتبر',
  cancelled: 'لغو شده',
};
const GENDER_LABEL = { female: 'زن', male: 'مرد', other: 'سایر' };
const AUDIT_LABEL = {
  'auth.login': 'ورود موفق',
  'auth.login_failed': 'تلاش ورود ناموفق',
  'account.password': 'تغییر رمز عبور',
  'package.create': 'ایجاد بسته',
  'center.create': 'ایجاد مرکز',
  'center.package': 'تغییر یا تمدید بسته مرکز',
  'center.status': 'تغییر وضعیت مرکز',
  'center.owner_password': 'تغییر رمز مالک مرکز',
  'center.update': 'ویرایش مشخصات مرکز',
  'staff.create': 'ایجاد منشی',
  'staff.status': 'تغییر وضعیت منشی',
  'staff.password': 'تغییر رمز منشی',
  'patient.create': 'ثبت مراجعه',
  'patient.delete': 'حذف مراجعه و داده‌های او',
  'assessment.create': 'ساخت آزمون',
  'assessment.regenerate': 'ساخت QR جدید',
  'assessment.cancel': 'لغو آزمون',
  'assessment.complete': 'تکمیل آزمون',
  'export.csv': 'خروجی CSV نتایج',
};

function safeTz(tz) {
  try {
    new Intl.DateTimeFormat('fa-IR', { timeZone: tz });
    return tz;
  } catch (e) {
    return 'UTC';
  }
}

function makeFmt(tz) {
  const zone = safeTz(tz);
  const dOpts = { year: 'numeric', month: 'long', day: 'numeric', timeZone: zone };
  const dtOpts = { ...dOpts, hour: '2-digit', minute: '2-digit' };
  const d = new Intl.DateTimeFormat('fa-IR-u-ca-persian', dOpts);
  const dt = new Intl.DateTimeFormat('fa-IR-u-ca-persian', dtOpts);
  const valid = (v) => v && !Number.isNaN(new Date(v).getTime());
  return {
    date: (v) => (valid(v) ? d.format(new Date(v)) : '—'),
    dateTime: (v) => (valid(v) ? dt.format(new Date(v)) : '—'),
  };
}

module.exports = { ROLE_LABEL, STATUS_LABEL, GENDER_LABEL, AUDIT_LABEL, makeFmt };
