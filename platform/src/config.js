/**
 * config.js — loader تنظیمات از فایل .env
 */
'use strict';

const fs = require('fs');
const path = require('path');

const envPath = path.join(__dirname, '..', '.env');

// parser ساده برای .env (بدون وابستگی اضافی)
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

const config = {
  env: process.env.NODE_ENV || 'production',
  port: parseInt(process.env.PORT || '7000', 10),
  siteName: process.env.SITE_NAME || 'NEOSAAS',
  appSecret: process.env.APP_SECRET || '',
  sessionTtl: parseInt(process.env.SESSION_TTL || '86400000', 10),
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASS || '',
    database: process.env.DB_NAME || 'neosaas',
  },
  // فلگ نصب: پس از اتمام installer به true می‌شود (پویا بررسی می‌شود)
  get installed() {
    return process.env.NEOSAAS_INSTALLED === '1' ||
      fs.existsSync(path.join(__dirname, '..', '.neosaas_installed'));
  },
};

/** بررسی زنده وضعیت نصب */
function isInstalled() {
  return config.installed;
}

/** علامت‌گذاری نصب موفق */
function markInstalled() {
  fs.writeFileSync(path.join(__dirname, '..', '.neosaas_installed'), String(Date.now()));
  process.env.NEOSAAS_INSTALLED = '1';
}

module.exports = config;
module.exports.isInstalled = isInstalled;
module.exports.markInstalled = markInstalled;
