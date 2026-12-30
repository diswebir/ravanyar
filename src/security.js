'use strict';
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('hex');
}

function hashPassword(pw) {
  return bcrypt.hashSync(String(pw), 12);
}

function verifyPassword(pw, hash) {
  try {
    return bcrypt.compareSync(String(pw), hash);
  } catch (e) {
    return false;
  }
}

// سیاست رمز: حداقل ۱۰ کاراکتر و غیر صرفاً عددی
function passwordError(pw) {
  const s = String(pw || '');
  if (s.length < 10) return 'رمز عبور باید حداقل ۱۰ کاراکتر باشد.';
  if (s.length > 200) return 'رمز عبور بیش از حد طولانی است.';
  if (/^\d+$/.test(s)) return 'رمز عبور نمی‌تواند فقط از عدد تشکیل شود.';
  return null;
}

function ensureCsrf(req) {
  if (!req.session.csrf) req.session.csrf = randomToken(24);
  return req.session.csrf;
}

// مقایسه زمان‌ثابت؛ اگر توکنی در سشن نباشد همیشه رد می‌شود
function csrfOk(req) {
  const sent = req.body && req.body._csrf;
  const real = req.session && req.session.csrf;
  if (typeof sent !== 'string' || typeof real !== 'string' || !real) return false;
  const a = Buffer.from(sent);
  const b = Buffer.from(real);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function checkCsrf(req, res, next) {
  if (!csrfOk(req)) {
    return res.status(403).render('error', {
      title: 'خطای امنیتی',
      message: 'نشست شما منقضی شده یا فرم نامعتبر است. صفحه را دوباره باز کنید.',
    });
  }
  next();
}

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; " +
    "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  next();
}

module.exports = { randomToken, hashPassword, verifyPassword, passwordError, ensureCsrf, csrfOk, checkCsrf, securityHeaders };
