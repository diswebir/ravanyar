'use strict';
/** رمزگذاری متقارن (AES-256-GCM) با کلید مشتق‌شده از کلید نشست. برای نگه‌داری لینک دعوت فعال. */
const crypto = require('crypto');

let key = null;

function init(secret) {
  key = crypto.createHash('sha256').update(`ravansanj-box:${secret}`).digest();
}

function encrypt(text) {
  if (!key) throw new Error('کلید رمزگذاری مقداردهی نشده است');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString('base64url')).join('.');
}

function decrypt(payload) {
  if (!key) throw new Error('کلید رمزگذاری مقداردهی نشده است');
  const [ivB, tagB, encB] = String(payload).split('.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(encB, 'base64url')), decipher.final()]).toString('utf8');
}

module.exports = { init, encrypt, decrypt };
