'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const STORAGE_DIR = process.env.RC_STORAGE_DIR
  ? path.resolve(process.env.RC_STORAGE_DIR)
  : path.join(ROOT, 'storage');

const PATHS = {
  root: ROOT,
  storage: STORAGE_DIR,
  config: path.join(STORAGE_DIR, 'config.json'),
  lock: path.join(STORAGE_DIR, 'installed.lock'),
  installKey: path.join(STORAGE_DIR, 'install-key.txt'),
  htaccess: path.join(STORAGE_DIR, '.htaccess'),
  sqliteDefault: path.join(STORAGE_DIR, 'ravan-clinic.sqlite'),
};

const DEFAULT_CLINIC = {
  name: 'کلینیک تخصصی روان‌شناسی و مشاوره',
  phone: '',
  address: '',
  tokenTtlHours: 72,
  defaultProctorMode: 'standard',
  completionMessage: 'پاسخ‌های شما با موفقیت ثبت شد. نتیجه توسط روان‌شناس کلینیک بررسی و در جلسه مشاوره با شما در میان گذاشته می‌شود.',
};

let runtimeFallbackSecret = null;

function ensureStorage() {
  fs.mkdirSync(PATHS.storage, { recursive: true });
  if (!fs.existsSync(PATHS.htaccess)) {
    fs.writeFileSync(
      PATHS.htaccess,
      'Require all denied\n<IfModule !mod_authz_core.c>\n  Order allow,deny\n  Deny from all\n</IfModule>\n',
      'utf8'
    );
  }
}

function isInstalled() {
  return fs.existsSync(PATHS.lock) && fs.existsSync(PATHS.config);
}

function readConfigFile() {
  if (!fs.existsSync(PATHS.config)) return {};
  try {
    return JSON.parse(fs.readFileSync(PATHS.config, 'utf8'));
  } catch (_) {
    return {};
  }
}

function writeConfigFile(data) {
  ensureStorage();
  const tmp = `${PATHS.config}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, PATHS.config);
}

const pkg = require('../package.json');

function markInstalled() {
  ensureStorage();
  fs.writeFileSync(PATHS.lock, JSON.stringify({ installedAt: new Date().toISOString(), version: pkg.version }, null, 2), { mode: 0o600 });
}

function ensureInstallKey() {
  ensureStorage();
  if (!fs.existsSync(PATHS.installKey)) {
    const key = crypto.randomBytes(9).toString('hex').toUpperCase().match(/.{1,6}/g).join('-');
    fs.writeFileSync(PATHS.installKey, key + '\n', { mode: 0o600 });
  }
  return fs.readFileSync(PATHS.installKey, 'utf8').trim();
}

function removeInstallKey() {
  try { fs.unlinkSync(PATHS.installKey); } catch (_) { /* already removed */ }
}

function resolveSqlitePath(rawPath) {
  const s = String(rawPath || '').trim();
  if (!s) return PATHS.sqliteDefault;
  if (path.isAbsolute(s)) return s;
  const norm = s.replace(/\\/g, '/');
  if (norm.startsWith('storage/')) {
    return path.resolve(PATHS.storage, norm.slice('storage/'.length));
  }
  return path.resolve(ROOT, s);
}

function loadConfig() {
  const f = readConfigFile();
  const env = process.env;
  const fdb = f.db || {};
  if (!f.sessionSecret && !env.SESSION_SECRET && !runtimeFallbackSecret) {
    runtimeFallbackSecret = crypto.randomBytes(48).toString('hex');
  }
  const baseUrl = String(env.BASE_URL || f.baseUrl || '').trim().replace(/\/+$/, '');
  const driver = String(env.DB_DRIVER || fdb.driver || 'mysql').toLowerCase() === 'sqlite' ? 'sqlite' : 'mysql';
  return {
    clinicName: f.clinicName || DEFAULT_CLINIC.name,
    baseUrl,
    timezone: env.APP_TIMEZONE || f.timezone || 'Asia/Tehran',
    sessionSecret: env.SESSION_SECRET || f.sessionSecret || runtimeFallbackSecret,
    tokenSecret: env.TOKEN_SECRET || f.tokenSecret || f.sessionSecret || runtimeFallbackSecret,
    cookieSecure: env.COOKIE_SECURE !== undefined
      ? env.COOKIE_SECURE === '1'
      : baseUrl.startsWith('https://'),
    trustProxy: env.TRUST_PROXY !== undefined ? env.TRUST_PROXY === '1' : true,
    db: {
      driver,
      sqlitePath: resolveSqlitePath(env.SQLITE_PATH || fdb.sqlitePath),
      host: env.DB_HOST || fdb.host || '127.0.0.1',
      port: Number(env.DB_PORT || fdb.port || 3306),
      user: env.DB_USER || fdb.user || '',
      password: env.DB_PASSWORD !== undefined ? env.DB_PASSWORD : (fdb.password || ''),
      database: env.DB_NAME || fdb.database || '',
      connectionLimit: Number(env.DB_POOL || 8),
    },
  };
}

module.exports = {
  ROOT,
  PATHS,
  DEFAULT_CLINIC,
  ensureStorage,
  isInstalled,
  readConfigFile,
  writeConfigFile,
  markInstalled,
  ensureInstallKey,
  removeInstallKey,
  resolveSqlitePath,
  loadConfig,
};
