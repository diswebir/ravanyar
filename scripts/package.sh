#!/usr/bin/env bash
# Builds ONE installable archive for cPanel "Setup Node.js App" (no SSH needed on the host).
# Output: installation/ravansanj-v<version>-cpanel-installable.zip
# The archive contains production dependencies only, and no storage/ secrets or tests.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(node -p "require('$ROOT/package.json').version")"
OUT_DIR="$ROOT/installation"
ARCHIVE="ravansanj-v${VERSION}-cpanel-installable.zip"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

command -v zip >/dev/null || { echo "zip is required to build the archive." >&2; exit 1; }
command -v unzip >/dev/null || { echo "unzip is required to verify the archive." >&2; exit 1; }

STAGE="$TMP/stage"
mkdir -p "$STAGE"
cp -a "$ROOT/server.js" "$ROOT/package.json" "$ROOT/package-lock.json" "$STAGE/"
cp -a "$ROOT/src" "$ROOT/lib" "$ROOT/data" "$ROOT/public" "$ROOT/licenses" "$ROOT/docs" "$STAGE/"
cp -a "$ROOT/README.md" "$ROOT/README.fa.md" "$ROOT/THIRD_PARTY_NOTICES.md" "$ROOT/DELIVERY_STATUS_FA.md" "$STAGE/"
cp "$ROOT/cpanel/README-install-fa.md" "$STAGE/INSTALL-FA.md"

(cd "$STAGE" && npm ci --omit=dev --no-audit --no-fund >/dev/null)
rm -rf "$STAGE/node_modules/.cache" 2>/dev/null || true

mkdir -p "$OUT_DIR"
rm -f "$OUT_DIR"/ravansanj-*.zip
(cd "$STAGE" && zip -X -qr "$OUT_DIR/$ARCHIVE" .)
unzip -tq "$OUT_DIR/$ARCHIVE"

LISTING="$(unzip -Z1 "$OUT_DIR/$ARCHIVE")"
# Only project-level folders are checked; dependencies may ship their own test folders.
if printf '%s\n' "$LISTING" | grep -Eq '^(storage|tests|scripts|\.git|\.env)(/|$)'; then
  echo "Archive contains files that must not be shipped." >&2
  exit 1
fi

echo "Created: $OUT_DIR/$ARCHIVE"
ls -lh "$OUT_DIR/$ARCHIVE"
