#!/usr/bin/env bash
# package.sh — Packages both Lambda functions as deployment ZIPs.
#
# Usage:
#   bash scripts/package.sh
#
# Output:
#   dist/jose-encryptor.zip
#   dist/jose-decryptor.zip

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST_DIR="$REPO_ROOT/dist"

mkdir -p "$DIST_DIR"

echo "📦 Packaging jose-encryptor..."
cd "$REPO_ROOT/packages/jose-encryptor"
npm ci --omit=dev --silent
zip -r "$DIST_DIR/jose-encryptor.zip" src/ node_modules/ --quiet
echo "   ✅ dist/jose-encryptor.zip created ($(du -sh "$DIST_DIR/jose-encryptor.zip" | cut -f1))"

echo "📦 Packaging jose-decryptor..."
cd "$REPO_ROOT/packages/jose-decryptor"
npm ci --omit=dev --silent
zip -r "$DIST_DIR/jose-decryptor.zip" src/ node_modules/ --quiet
echo "   ✅ dist/jose-decryptor.zip created ($(du -sh "$DIST_DIR/jose-decryptor.zip" | cut -f1))"

echo ""
echo "🎉 Packaging complete. Files in dist/:"
ls -lh "$DIST_DIR"/*.zip
