#!/usr/bin/env bash
# ساخت دو فایل ZIP:
#   1) xses-full-source-vX.zip        — کد کامل پروژه (بدون node_modules، .env، storage و فایل‌های نصب)
#   2) xses-cpanel-install-vX.zip     — آماده‌ی آپلود در cPanel (با node_modules تولیدی برای production)
# خروجی در پوشه‌ی installion/ ساخته می‌شود (در Git نگه‌داری نمی‌شود).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(node -p "require('$ROOT/package.json').version")"
OUT="$ROOT/installion"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

FILES=(app.js package.json package-lock.json README.md INSTALL_CPANEL_FA.md .env.example agent.md docs migrations data src views public scripts tests)

rm -rf "$OUT"
mkdir -p "$OUT"

FULL="$STAGE/xses"
mkdir -p "$FULL/storage"
for f in "${FILES[@]}"; do cp -R "$ROOT/$f" "$FULL/"; done
# هیچ تنظیم، توکن یا قفل نصب نباید در بسته‌ها باشد
rm -f "$FULL/.env" "$FULL/storage/"*.json "$FULL/storage/"*.lock "$FULL/storage/"*.txt 2>/dev/null || true
find "$FULL" -name "*.log" -delete
touch "$FULL/storage/.gitkeep"
(cd "$STAGE" && zip -qr "$OUT/xses-full-source-v$VERSION.zip" xses)

CPSTAGE="$STAGE/cpanel"
mkdir -p "$CPSTAGE"
cp -R "$FULL" "$CPSTAGE/xses"
(cd "$CPSTAGE/xses" && npm ci --omit=dev --no-audit --no-fund >/dev/null 2>&1)
rm -rf "$CPSTAGE/xses/scripts" "$CPSTAGE/xses/tests"
(cd "$CPSTAGE" && zip -qr "$OUT/xses-cpanel-install-v$VERSION.zip" xses)

ls -lh "$OUT"
for z in "$OUT"/*.zip; do echo "== $z"; unzip -l "$z" | grep -E "\.env$|storage/[^.]|install-token|installed.lock|config.json" || echo "   (بدون فایل‌های حساس)"; done
