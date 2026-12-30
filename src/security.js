'use strict';
const crypto = require('crypto');
const { config } = require('./config');

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function randomHex(bytes = 16) {
  return crypto.randomBytes(bytes).toString('hex');
}

function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

function secretOrThrow() {
  const s = config().sessionSecret;
  if (!s || s.length < 16) throw new Error('SESSION_SECRET تنظیم نشده است. ویزارد نصب را اجرا کنید.');
  return s;
}

/** کلید رمزنگاری AES-256 از روی SESSION_SECRET مشتق می‌شود. */
function encKey() {
  return crypto.createHash('sha256').update('xses-enc:' + secretOrThrow()).digest();
}

function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ct].map((b) => b.toString('base64url')).join('.');
}

function decrypt(blob) {
  const [ivB, tagB, ctB] = String(blob).split('.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encKey(), Buffer.from(ivB, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ctB, 'base64url')), decipher.final()]).toString('utf8');
}

function ipHash(ip) {
  return sha256('ip:' + (ip || '') + ':' + secretOrThrow()).slice(0, 64);
}

/** مقایسه‌ی امن دو رشته‌ی هم‌طول. */
function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  if (x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
}

module.exports = { randomToken, randomHex, sha256, encrypt, decrypt, ipHash, safeEqual, secretOrThrow };
