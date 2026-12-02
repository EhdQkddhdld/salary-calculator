#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "[1/2] Building web PWA..."
(cd "$ROOT_DIR/web" && npm run build)

echo "[2/2] Syncing web/dist -> android/app/src/main/assets/web..."
rm -rf "$ROOT_DIR/android/app/src/main/assets/web"
mkdir -p "$ROOT_DIR/android/app/src/main/assets/web"
cp -r "$ROOT_DIR/web/dist/"* "$ROOT_DIR/android/app/src/main/assets/web/"

echo "Done! Offline fallback bundle synced."
