'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const STORAGE_DIR = process.env.RAVAN_STORAGE_DIR || path.join(ROOT, 'storage');

const paths = {
  root: ROOT,
  publicDir: path.join(ROOT, 'public'),
  storage: STORAGE_DIR,
  config: path.join(STORAGE_DIR, 'config.json'),
  sessionKey: path.join(STORAGE_DIR, 'session.key'),
  installKey: path.join(STORAGE_DIR, 'install.key'),
};

/**
 * Creates the private storage folder and secrets on first start.
 * Nothing in storage/ is ever served as a static file.
 */
function ensureStorage() {
  fs.mkdirSync(STORAGE_DIR, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(paths.sessionKey)) {
    fs.writeFileSync(paths.sessionKey, crypto.randomBytes(48).toString('hex'), { mode: 0o600, flag: 'wx' });
  }
  if (!fs.existsSync(paths.config) && !fs.existsSync(paths.installKey)) {
    fs.writeFileSync(paths.installKey, crypto.randomBytes(16).toString('hex'), { mode: 0o600, flag: 'wx' });
  }
}

function sessionSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32) return process.env.SESSION_SECRET;
  return fs.readFileSync(paths.sessionKey, 'utf8').trim();
}

/** Returns the saved configuration, null when not installed. Throws when the file is corrupt. */
function loadConfig() {
  if (!fs.existsSync(paths.config)) return null;
  return JSON.parse(fs.readFileSync(paths.config, 'utf8'));
}

function saveConfig(config) {
  fs.writeFileSync(paths.config, JSON.stringify(config, null, 2), { mode: 0o600, flag: 'wx' });
}

function readInstallKey() {
  try {
    return fs.readFileSync(paths.installKey, 'utf8').trim();
  } catch {
    return null;
  }
}

function removeInstallKey() {
  try {
    fs.unlinkSync(paths.installKey);
  } catch {
    /* already removed */
  }
}

module.exports = {
  paths,
  ensureStorage,
  sessionSecret,
  loadConfig,
  saveConfig,
  readInstallKey,
  removeInstallKey,
};
