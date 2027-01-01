'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'installation');
const STAGE = path.join(ROOT, '_release_stage');
const ZIP_PATH = path.join(OUT_DIR, 'ravan-clinic-cpanel.zip');

const INCLUDE = [
  'server.js',
  'package.json',
  'package-lock.json',
  'README.md',
  'design-system',
  'src',
  'views',
  'public',
];

function copyRec(src, dest) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const name of fs.readdirSync(src)) copyRec(path.join(src, name), path.join(dest, name));
  } else {
    fs.copyFileSync(src, dest);
  }
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.rmSync(STAGE, { recursive: true, force: true });
fs.mkdirSync(STAGE, { recursive: true });
for (const item of INCLUDE) {
  const full = path.join(ROOT, item);
  if (fs.existsSync(full)) copyRec(full, path.join(STAGE, item));
}
fs.mkdirSync(path.join(STAGE, 'storage'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'storage', '.htaccess'), path.join(STAGE, 'storage', '.htaccess'));

if (fs.existsSync(ZIP_PATH)) fs.unlinkSync(ZIP_PATH);
execFileSync('powershell.exe', [
  '-NoProfile',
  '-Command',
  `Compress-Archive -Path '${STAGE}\\*' -DestinationPath '${ZIP_PATH}' -Force`,
], { stdio: 'inherit' });
fs.rmSync(STAGE, { recursive: true, force: true });

const mb = (fs.statSync(ZIP_PATH).size / 1024).toFixed(1);
console.log(`Built ${ZIP_PATH} (${mb} KB)`);
