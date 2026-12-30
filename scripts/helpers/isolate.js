'use strict';
/**
 * scripts/helpers/isolate.js — جدا کردن پوشه داده از پروژه برای اسکریپت‌های بررسی.
 * اگر RAZI_DATA_DIR از بیرون ست نشده باشد، یک پوشه موقت می‌سازد تا data/ واقعی
 * (دیتای کارآموز/مرکز) پاک یا آلوده نشود؛ در پایان هم پاک می‌شود.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = function isolate(name) {
  if (process.env.RAZI_DATA_DIR) return process.env.RAZI_DATA_DIR;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), name + '-'));
  process.env.RAZI_DATA_DIR = dir;
  process.env.RAZI_TMP_DATA = '1';
  process.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* بی‌ضرر */ } });
  return dir;
};
