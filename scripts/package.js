#!/usr/bin/env node
'use strict';
/**
 * ساخت بسته‌های تحویل:
 *   installation/ravansanj-cpanel-install.zip  ← برای آپلود روی cPanel (شامل node_modules تولیدی)
 *   installation/ravansanj-full-source.zip     ← سورس کامل برای توسعه (بدون node_modules)
 *
 * پیش‌نیاز: npm ci یا npm install (برای بسته‌ی cPanel) و ابزار zip.
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'installation');
const dist = path.join(root, 'dist');
const installStage = path.join(dist, 'cpanel-install');
const sourceStage = path.join(dist, 'source');
const installZip = path.join(outDir, 'ravansanj-cpanel-install.zip');
const sourceZip = path.join(outDir, 'ravansanj-full-source.zip');

const RUNTIME_FILES = ['server.js', 'package.json', 'package-lock.json', 'README.md', 'LICENSE', 'AGENTS.md', '.htaccess'];
const RUNTIME_DIRS = ['src', 'public'];
const DOC_FILES = ['docs/BLUEPRINT.md', 'docs/SECURITY.md'];
const SOURCE_EXTRA_DIRS = ['tests', 'scripts', 'docs'];
const SOURCE_EXTRA_FILES = ['.gitignore'];

function copyFile(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

function copyDir(from, to) {
  fs.cpSync(from, to, {
    recursive: true,
    filter: (src) => !/[\\/](node_modules|storage|dist|installation)([\\/]|$)/.test(src)
      && !/(session-secret|config\.json|setup-token\.txt)$/.test(src),
  });
}

function zipDir(stageDir, zipPath) {
  if (fs.existsSync(zipPath)) fs.rmSync(zipPath);
  cp.execFileSync('zip', ['-qr', zipPath, '.'], { cwd: stageDir, stdio: 'inherit' });
}

function assertNoSecrets(stageDir) {
  const bad = [];
  (function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      const stat = fs.statSync(full);
      if (stat.isDirectory()) walk(full);
      else if (/^(config\.json|session-secret|setup-token\.txt)$/.test(name)) bad.push(full);
    }
  }(stageDir));
  if (bad.length) throw new Error(`فایل‌های حساس در بسته دیده شد: ${bad.join(', ')}`);
}

function build() {
  if (!fs.existsSync(path.join(root, 'node_modules'))) {
    throw new Error('node_modules پیدا نشد. ابتدا `npm ci` را اجرا کنید تا بسته‌ی cPanel وابستگی‌ها را داشته باشد.');
  }
  fs.rmSync(dist, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  // ---- بسته‌ی cPanel ----
  fs.mkdirSync(installStage, { recursive: true });
  for (const f of RUNTIME_FILES) copyFile(path.join(root, f), path.join(installStage, f));
  for (const d of RUNTIME_DIRS) copyDir(path.join(root, d), path.join(installStage, d));
  for (const f of DOC_FILES) copyFile(path.join(root, f), path.join(installStage, f));
  copyFile(path.join(root, 'public/fonts/OFL-Vazirmatn.txt'), path.join(installStage, 'public/fonts/OFL-Vazirmatn.txt'));
  fs.mkdirSync(path.join(installStage, 'storage'), { recursive: true, mode: 0o700 });
  fs.cpSync(path.join(root, 'node_modules'), path.join(installStage, 'node_modules'), { recursive: true });
  assertNoSecrets(installStage);
  zipDir(installStage, installZip);

  // ---- سورس کامل ----
  fs.mkdirSync(sourceStage, { recursive: true });
  for (const f of [...RUNTIME_FILES, ...SOURCE_EXTRA_FILES]) {
    if (fs.existsSync(path.join(root, f))) copyFile(path.join(root, f), path.join(sourceStage, f));
  }
  for (const d of [...RUNTIME_DIRS, ...SOURCE_EXTRA_DIRS]) copyDir(path.join(root, d), path.join(sourceStage, d));
  fs.mkdirSync(path.join(sourceStage, 'storage'), { recursive: true });
  fs.writeFileSync(path.join(sourceStage, 'storage', '.gitkeep'), '');
  assertNoSecrets(sourceStage);
  zipDir(sourceStage, sourceZip);

  fs.rmSync(dist, { recursive: true, force: true });
  return { installZip, sourceZip };
}

if (require.main === module) {
  const { installZip: a, sourceZip: b } = build();
  const size = (p) => `${(fs.statSync(p).size / 1024 / 1024).toFixed(2)} MB`;
  console.log(`${path.relative(root, a)} (${size(a)})`);
  console.log(`${path.relative(root, b)} (${size(b)})`);
}

module.exports = { build };
