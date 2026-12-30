#!/usr/bin/env bash
# ساخت دو زیپ در پوشه installion/ (قابل commit؛ خروجی نهایی تحویلی):
#   1) psych-platform-installer-<ver>.zip : نسخه‌ی آماده نصب روی cPanel (با node_modules تولیدی، بدون تست و بدون داده‌ی محلی)
#   2) psych-platform-full-<ver>.zip      : سورس کامل شامل تست‌ها، بلوپرینت، پلن و agent.md
# قبل از ساخت، تست‌ها اجرا می‌شوند و در صورت خطا ساخت متوقف می‌شود.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
VER="$(node -p "require('./package.json').version")"
OUT="$ROOT/installion"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

echo "› اجرای تست‌ها"
node tests/run.js >/dev/null
echo "› تست‌ها سبز هستند"

rm -f "$OUT"/psych-platform-*.zip
mkdir -p "$OUT"

# کپی سورس بدون فایل‌های محلی، تولیدی و خروجی‌ها
copy_tree() {
  local dest="$1"; mkdir -p "$dest"
  (cd "$ROOT" && tar -cf - \
    --exclude=./.git --exclude=./installion --exclude=./release \
    --exclude=./config/app.json --exclude=./config/install.lock \
    --exclude=./node_modules --exclude=./.env --exclude=./.arena --exclude='*.log' .) | tar -C "$dest" -xf -
}

# ---- نسخه کامل ----
FULL="$STAGE/full/psych-platform"
copy_tree "$FULL"
(cd "$STAGE/full" && zip -qr "$OUT/psych-platform-full-$VER.zip" psych-platform)

# ---- نسخه نصب cPanel ----
INST="$STAGE/installer/psych-platform"
copy_tree "$INST"
rm -rf "$INST/tests" "$INST/scripts" "$INST/docs/PLAN.md" "$INST/agent.md"
mkdir -p "$INST/config"
touch "$INST/config/.keep"
(cd "$INST" && npm ci --omit=dev --no-audit --no-fund >/dev/null 2>&1)
cp "$ROOT/docs/SETUP-CPANEL.md" "$INST/docs/SETUP-CPANEL.md"
cat > "$INST/INSTALL-FA.txt" <<'TXT'
نصب روی cPanel (بدون SSH) — خلاصه
1) در cPanel → MySQL® Databases یک دیتابیس و یک کاربر بسازید؛ کاربر را با دسترسی ALL به دیتابیس وصل کنید.
2) این پوشه (psych-platform) را در File Manager خارج از public_html قرار دهید؛ مثلاً ~/psych-platform
3) Setup Node.js App را باز کنید: Node.js 18 یا بالاتر، Application root = psych-platform، Startup file = server.js
4) Start / Restart را بزنید و آدرس سایت را باز کنید؛ خودکار به /install می‌روید.
5) ویزارد را کامل کنید: تست اتصال MySQL، مشخصات دیتابیس، مدیر کل. «نصب» جداول را می‌سازد.
6) وارد /login شوید. مرحله بعد: بسته بسازید ← مرکز بسازید ← مالک مرکز منشی و مراجعه ثبت می‌کند.
جزئیات: docs/SETUP-CPANEL.md
TXT
(cd "$STAGE/installer" && zip -qr "$OUT/psych-platform-installer-$VER.zip" psych-platform)

echo "› خروجی:"
ls -lh "$OUT"
