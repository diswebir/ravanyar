'use strict';
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');

const MIN_PASSWORD = 10;
const MAX_PASSWORD = 200;

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

/** توکن دعوت (QR) فقط به‌صورت هش در پایگاه‌داده ذخیره می‌شود */
function hashToken(raw) {
  return crypto.createHash('sha256').update(String(raw)).digest('hex');
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** برش و پاک‌سازی ورودی متنی؛ کاراکترهای کنترلی حذف می‌شوند */
function clean(value, max = 200) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);
}

function isEmail(value) {
  return value.length <= 190 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

/** ارقام فارسی و عربی را به لاتین تبدیل می‌کند تا سن و شماره درست خوانده شوند */
function normalizeDigits(value) {
  const fa = '۰۱۲۳۴۵۶۷۸۹';
  const ar = '٠١٢٣٤٥٦٧٨٩';
  return String(value).replace(/[۰-۹٠-٩]/g, (d) => {
    const i = fa.indexOf(d);
    return i >= 0 ? String(i) : String(ar.indexOf(d));
  });
}

function passwordProblem(password, email = '') {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    return 'رمز عبور باید حداقل ۱۰ نویسه باشد.';
  }
  if (password.length > MAX_PASSWORD) return 'رمز عبور بیش‌ازحد طولانی است.';
  if (email && password.toLowerCase() === email.toLowerCase()) return 'رمز عبور نباید با ایمیل یکسان باشد.';
  if (/^(.)\1+$/.test(password)) return 'رمز عبور نباید فقط یک نویسه تکراری باشد.';
  return null;
}

/** زمینه‌ی CSRF برای هر نشست. توکن هنگام نخستین نیاز ساخته می‌شود. */
function csrfToken(req) {
  if (!req.session) return '';
  if (!req.session.csrf) req.session.csrf = randomToken(32);
  return req.session.csrf;
}

/** میان‌افزار بررسی CSRF برای همه‌ی درخواست‌های تغییردهنده */
function csrfProtection(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const sent = (req.body && req.body._csrf) || req.get('x-csrf-token') || '';
  const expected = req.session && req.session.csrf;
  if (!expected || !sent || !safeEqual(sent, expected)) {
    return res.status(403).type('html').send(
      '<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><title>درخواست نامعتبر</title>' +
      '<body style="font-family:sans-serif;padding:24px">درخواست نامعتبر است یا نشست منقضی شده است. صفحه را تازه‌سازی کنید و دوباره تلاش کنید.</body></html>',
    );
  }
  return next();
}

const limiterDefaults = {
  standardHeaders: 'draft-7',
  legacyHeaders: false,
};

function tooMany(message) {
  return (req, res) => res.status(429).type('html').send(
    `<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><title>محدودیت</title><body style="font-family:sans-serif;padding:24px">${message}</body></html>`,
  );
}

const limiters = {
  login: rateLimit({ ...limiterDefaults, windowMs: 15 * 60 * 1000, limit: 10, handler: tooMany('تعداد تلاش‌های ورود زیاد است. ۱۵ دقیقه بعد دوباره امتحان کنید.') }),
  install: rateLimit({ ...limiterDefaults, windowMs: 15 * 60 * 1000, limit: 8, handler: tooMany('تعداد تلاش‌های نصب زیاد است. کمی بعد دوباره امتحان کنید.') }),
  join: rateLimit({ ...limiterDefaults, windowMs: 15 * 60 * 1000, limit: 40, handler: tooMany('درخواست‌های زیاد. کمی بعد دوباره امتحان کنید.') }),
  answer: rateLimit({ ...limiterDefaults, windowMs: 60 * 1000, limit: 120, handler: tooMany('سرعت ارسال پاسخ‌ها بیش‌ازحد است.') }),
};

module.exports = {
  MIN_PASSWORD,
  randomToken,
  hashToken,
  safeEqual,
  clean,
  isEmail,
  normalizeDigits,
  passwordProblem,
  csrfToken,
  csrfProtection,
  limiters,
};
