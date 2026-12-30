'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
// PSY_CONFIG_DIR برای تست‌ها و محیط‌های خاص؛ در حالت عادی پوشه config کنار پروژه است
const CONFIG_DIR = process.env.PSY_CONFIG_DIR || path.join(ROOT, 'config');
const CONFIG_FILE = path.join(CONFIG_DIR, 'app.json');
const LOCK_FILE = path.join(CONFIG_DIR, 'install.lock');
const DEFAULT_SITE = 'پلتفرم آزمون‌های روان‌شناسی';

let fallbackSecret = null; // قبل از نصب؛ بعد از نصب از فایل خوانده می‌شود

function ensureDir() {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
}

function isInstalled() {
  return fs.existsSync(LOCK_FILE) && fs.existsSync(CONFIG_FILE);
}

function readFile() {
  if (!fs.existsSync(CONFIG_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch (e) {
    return {};
  }
}

function loadConfig() {
  const file = readFile();
  const db = file.db || {};
  const env = process.env;
  if (!file.sessionSecret && !env.SESSION_SECRET && !fallbackSecret) {
    fallbackSecret = crypto.randomBytes(32).toString('hex');
  }
  return {
    siteName: file.siteName || DEFAULT_SITE,
    baseUrl: String(env.BASE_URL || file.baseUrl || '').replace(/\/$/, ''),
    timezone: file.timezone || 'Asia/Tehran',
    sessionSecret: env.SESSION_SECRET || file.sessionSecret || fallbackSecret,
    tokenTtlHours: Number(file.tokenTtlHours) || 72,
    db: {
      host: env.DB_HOST || db.host || 'localhost',
      port: Number(env.DB_PORT || db.port) || 3306,
      user: env.DB_USER || db.user,
      password: env.DB_PASSWORD !== undefined ? env.DB_PASSWORD : (db.password || ''),
      database: env.DB_NAME || db.database,
      connectionLimit: 10,
    },
  };
}

function saveConfig(cfg) {
  ensureDir();
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), { mode: 0o600 });
}

function markInstalled() {
  ensureDir();
  fs.writeFileSync(LOCK_FILE, new Date().toISOString());
}

module.exports = { ROOT, CONFIG_DIR, CONFIG_FILE, loadConfig, saveConfig, markInstalled, isInstalled };
