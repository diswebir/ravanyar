'use strict';
/**
 * تنظیمات برنامه.
 * منبع اصلی: storage/config.json (توسط ویزارد نصب ساخته می‌شود؛ مقادیر JSON و امن در برابر هر کاراکتری).
 * فایل .env اختیاری است و فقط برای تنظیم دستی به کار می‌رود؛ متغیرهای محیطی بالاترین اولویت را دارند.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const STORAGE = process.env.XSES_STORAGE || path.join(ROOT, 'storage');
const CONFIG_PATH = path.join(STORAGE, 'config.json');
const LOCK_PATH = path.join(STORAGE, 'installed.lock');
const ENV_PATH = path.join(ROOT, '.env');

let envLoaded = false;
/** بارگذاری اختیاری .env (در صورت وجود). امن برای چند بار فراخوانی. */
function loadEnv() {
  if (envLoaded) return;
  envLoaded = true;
  if (fs.existsSync(ENV_PATH)) {
    require('dotenv').config({ path: ENV_PATH });
  }
}

function readFileConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch (e) {
    return {};
  }
}

function bool(v, def) {
  if (v === undefined || v === null || v === '') return def;
  return v === true || v === '1' || v === 'true';
}

function config() {
  loadEnv();
  const f = readFileConfig();
  const fdb = f.db || {};
  const env = process.env;
  return {
    root: ROOT,
    storage: STORAGE,
    configPath: CONFIG_PATH,
    lockPath: LOCK_PATH,
    port: Number(env.PORT || 3000),
    appUrl: (env.APP_URL || f.appUrl || '').replace(/\/$/, ''),
    sessionSecret: env.SESSION_SECRET || f.sessionSecret || '',
    timezone: env.APP_TIMEZONE || f.timezone || 'Asia/Tehran',
    trustProxy: bool(env.TRUST_PROXY, f.trustProxy !== false),
    isProduction: env.NODE_ENV === 'production',
    db: {
      host: env.DB_HOST || fdb.host || '127.0.0.1',
      port: Number(env.DB_PORT || fdb.port || 3306),
      database: env.DB_NAME || fdb.database || '',
      user: env.DB_USER || fdb.user || '',
      password: env.DB_PASSWORD !== undefined ? env.DB_PASSWORD : (fdb.password || ''),
    },
  };
}

function isInstalled() {
  return fs.existsSync(LOCK_PATH);
}

function readConfigFile() {
  return readFileConfig();
}

/** نوشتن اتمیک config.json با دسترسی ۰۶۰۰. */
function writeConfigFile(obj) {
  fs.mkdirSync(STORAGE, { recursive: true });
  const tmp = CONFIG_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, CONFIG_PATH);
}

module.exports = {
  config, isInstalled, readConfigFile, writeConfigFile, loadEnv,
  ROOT, STORAGE, CONFIG_PATH, LOCK_PATH, ENV_PATH,
};
