#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR/web"
npm run typecheck
npm test
npm run build

TARGET_DIR="$ROOT_DIR/android/app/src/main/assets/web"
rm -rf "$TARGET_DIR"
mkdir -p "$TARGET_DIR"
cp -R "$ROOT_DIR/web/dist/." "$TARGET_DIR/"

if [ "${FIXED_BUNDLE:-false}" = "true" ]; then
  python3 - "$TARGET_DIR/index.html" << 'PY'
import re, sys
from pathlib import Path
p = Path(sys.argv[1])
html = p.read_text(encoding='utf-8')
html = re.sub(r'<link[^>]+cdn\.jsdelivr\.net[^>]*>\s*', '', html)
p.write_text(html, encoding='utf-8')
PY
fi

echo "Synced web/dist -> $TARGET_DIR"
