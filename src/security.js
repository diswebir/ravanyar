'use strict';
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const config = require('./config');

const BCRYPT_ROUNDS = 12;

function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('hex');
}

function sha256(val) {
  return crypto.createHash('sha256').update(String(val)).digest('hex');
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  if (ba.length !== bb.length || ba.length === 0) return false;
  return crypto.timingSafeEqual(ba, bb);
}

// رمزنگاری AES-256-GCM برای نگه‌داری موقت لینک QR دعوت (تا تا قبل از اتمام قابل چاپ/مشاهده باشد)
function deriveKey() {
  return crypto.createHash('sha256').update(config.loadConfig().tokenSecret).digest();
}

function encryptText(plain) {
  if (!plain) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(), iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${enc.toString('base64')}`;
}

function decryptText(payload) {
  if (!payload || typeof payload !== 'string') return null;
  const parts = payload.split('.');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'base64');
    const tag = Buffer.from(parts[1], 'base64');
    const data = Buffer.from(parts[2], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch (_) {
    return null;
  }
}

async function hashPassword(pw) {
  return bcrypt.hash(String(pw), BCRYPT_ROUNDS);
}

async function verifyPassword(pw, hash) {
  try {
    return await bcrypt.compare(String(pw), String(hash || ''));
  } catch (_) {
    return false;
  }
}

function passwordError(pw) {
  const s = String(pw || '');
  if (s.length < 10) return 'رمز عبور باید حداقل ۱۰ کاراکتر باشد.';
  if (s.length > 200) return 'رمز عبور بیش از حد طولانی است.';
  if (/^\d+$/.test(s)) return 'رمز عبور نمی‌تواند فقط از عدد تشکیل شود.';
  if (/^(123456|password|admin12345|qwerty)/i.test(s)) return 'رمز عبور انتخاب‌شده بیش از حد ساده و رایج است.';
  return null;
}

function hashIp(ip) {
  if (!ip) return null;
  return sha256(`${config.loadConfig().tokenSecret}:ip:${ip}`);
}

function ensureCsrf(req) {
  if (!req.session) return '';
  if (!req.session.csrf) req.session.csrf = randomToken(24);
  return req.session.csrf;
}

function checkCsrf(req, res, next) {
  const sent = (req.body && req.body._csrf) || req.get('x-csrf-token');
  const real = req.session && req.session.csrf;
  if (!sent || !real || !safeEqual(sent, real)) {
    return res.status(403).render('error', {
      title: 'خطای امنیتی',
      message: 'نشست شما منقضی شده یا درخواست معتبر نیست. صفحه را بازآوری کرده و دوباره تلاش کنید.',
    });
  }
  next();
}

module.exports = {
  randomToken,
  sha256,
  safeEqual,
  encryptText,
  decryptText,
  hashPassword,
  verifyPassword,
  passwordError,
  hashIp,
  ensureCsrf,
  checkCsrf,
};
