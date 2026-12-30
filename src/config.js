'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ENV_FILE = path.join(ROOT, '.env');
const LOCK_FILE = path.join(ROOT, 'install.lock');

/** Parses KEY=VALUE lines. Values written by the installer are JSON strings (safe for quotes, # and spaces). */
function parseEnvText(text) {
  const out = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if (val.startsWith('"')) {
      try { val = JSON.parse(val); } catch (_) { val = val.replace(/^"|"$/g, ''); }
    }
    out[key] = val;
  }
  return out;
}

function readEnvFile() {
  if (!fs.existsSync(ENV_FILE)) return {};
  return parseEnvText(fs.readFileSync(ENV_FILE, 'utf8'));
}

/** Loads .env into process.env without overriding real environment variables (Passenger/cPanel wins). */
function loadEnv() {
  for (const [k, v] of Object.entries(readEnvFile())) {
    if (process.env[k] === undefined) process.env[k] = v;
  }
}

function config() {
  return {
    root: ROOT,
    port: Number(process.env.PORT) || 3000,
    baseUrl: (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, ''),
    siteName: process.env.SITE_NAME || 'پلتفرم آزمون‌های روان‌شناسی',
    db: {
      host: process.env.DB_HOST || '127.0.0.1',
      port: Number(process.env.DB_PORT) || 3306,
      name: process.env.DB_NAME || '',
      user: process.env.DB_USER || '',
      password: process.env.DB_PASSWORD || '',
    },
    encKey: process.env.ENCRYPTION_KEY || '',
  };
}

function isInstalled() {
  return fs.existsSync(LOCK_FILE);
}

module.exports = { config, loadEnv, readEnvFile, parseEnvText, ENV_FILE, LOCK_FILE, ROOT, isInstalled };
