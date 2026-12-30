/**
 * config.js — بارگذاری تنظیمات از فایل .env (بدون وابستگی خارجی)
 *
 * قالب هر خط: KEY=value  |  KEY="value با فاصله و # و \" escape"  |  KEY='literal'
 * مقادیر داخل "..." مطابق JSON خوانده می‌شوند تا رمز عبور با هر کاراکتری ایمن باشد.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ENV_PATH = path.join(ROOT, '.env');
const INSTALL_FLAG = path.join(ROOT, '.neosaas_installed');

/** تجزیه‌گر .env */
function parseEnv(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
      try { val = JSON.parse(val); } catch (_) { val = val.slice(1, -1); }
    } else if (val.startsWith("'") && val.endsWith("'") && val.length >= 2) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

/** مقدار فایل .env فقط برای متغیرهایی که در محیط (cPanel) تعریف نشده‌اند */
if (fs.existsSync(ENV_PATH)) {
  const parsed = parseEnv(fs.readFileSync(ENV_PATH, 'utf8'));
  for (const [k, v] of Object.entries(parsed)) {
    if (!(k in process.env)) process.env[k] = v;
  }
}

const config = {
  nodeEnv: process.env.NODE_ENV || 'production',
  port: parseInt(process.env.PORT || '7000', 10),
  siteName: process.env.SITE_NAME || 'NEOSAAS',
  appSecret: process.env.APP_SECRET || '',
  sessionTtl: parseInt(process.env.SESSION_TTL || String(12 * 3600 * 1000), 10),
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASS || '',
    database: process.env.DB_NAME || 'neosaas',
  },
  get installed() {
    return process.env.NEOSAAS_INSTALLED === '1' || fs.existsSync(INSTALL_FLAG);
  },
};

function isInstalled() {
  return config.installed;
}

function markInstalled() {
  fs.writeFileSync(INSTALL_FLAG, String(Date.now()));
  process.env.NEOSAAS_INSTALLED = '1';
}

/** نوشتن مقادیر .env با quoting امن (JSON) */
function writeEnv(values) {
  const lines = [
    '# NEOSAAS — تولیدشده توسط جادوگر نصب. این فایل را محرمانه نگه دارید.',
    ...Object.entries(values).map(([k, v]) => `${k}=${JSON.stringify(String(v))}`),
    '',
  ];
  fs.writeFileSync(ENV_PATH, lines.join('\n'), { mode: 0o600 });
}

module.exports = config;
module.exports.isInstalled = isInstalled;
module.exports.markInstalled = markInstalled;
module.exports.writeEnv = writeEnv;
module.exports.parseEnv = parseEnv;
module.exports.ROOT = ROOT;
