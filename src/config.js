'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/** مسیرهای فایل‌های حساس و پایدار (همه داخل پوشه‌ی storage، خارج از دسترس عمومی) */
function storagePaths(rootDir, storageOverride) {
  const storage = storageOverride || path.join(rootDir, 'storage');
  return {
    storage,
    config: path.join(storage, 'config.json'),
    secret: path.join(storage, 'session-secret'),
    setupToken: path.join(storage, 'setup-token.txt'),
  };
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

/** فایل اتصال پایگاه‌داده. اگر ناقص باشد null برمی‌گرداند. */
function readDbConfig(file) {
  if (!fs.existsSync(file)) return null;
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return null;
  }
  if (!data || !data.host || !data.user || !data.database) return null;
  return {
    host: String(data.host),
    port: Number(data.port) || 3306,
    user: String(data.user),
    password: String(data.password || ''),
    database: String(data.database),
  };
}

/** نوشتن اتمیک فایل اتصال (ابتدا فایل موقت سپس تغییرنام) */
function writeDbConfig(file, cfg) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** کلید نشست: از متغیر محیطی، یا فایل ماندگار (ساخته‌شده‌ی بار اول) */
function getOrCreateSecret(file, envSecret) {
  if (envSecret && envSecret.length >= 32) return envSecret;
  if (fs.existsSync(file)) {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing.length >= 64) return existing;
  }
  ensureDir(path.dirname(file));
  const secret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

/**
 * توکن راه‌اندازی: فقط تا زمان نصب وجود دارد و از طریق File Manager
 * کنترل‌پنل cPanel خوانده می‌شود. این جلوی نصب توسط غریبه‌ها را می‌گیرد.
 */
function getOrCreateSetupToken(file) {
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  ensureDir(path.dirname(file));
  const token = crypto.randomBytes(9).toString('hex').toUpperCase().match(/.{1,6}/g).join('-');
  fs.writeFileSync(file, token, { mode: 0o600 });
  return token;
}

function removeSetupToken(file) {
  try { fs.unlinkSync(file); } catch (_) { /* قبلاً حذف شده */ }
}

module.exports = {
  storagePaths,
  readDbConfig,
  writeDbConfig,
  getOrCreateSecret,
  getOrCreateSetupToken,
  removeSetupToken,
};
