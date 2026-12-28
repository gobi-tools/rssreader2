#!/usr/bin/env bash
#
# Build the Tauri desktop app and copy its versioned Linux bundles into
# release/desktop/<version>/.
#
# Usage:
#   ./scripts/release-desktop.sh              # version from desktop/package.json
#   ./scripts/release-desktop.sh 0.2.0        # explicit version label
#
# Output:
#   release/desktop/<version>/
#     *.deb, *.rpm, *.AppImage, *.tar.gz, PKGBUILD, .SRCINFO, SHA256SUMS
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VERSION="${1:-$(node -p "require('./desktop/package.json').version")}"
OUT_DIR="$ROOT/release/desktop/$VERSION"
BUNDLE_DIR="$ROOT/desktop/src-tauri/target/release/bundle"

echo "Building desktop release ${VERSION} ..."
cd "$ROOT/desktop"
npm run typecheck
npm run build

mkdir -p "$OUT_DIR"
# Copy the generated Linux bundle artifacts, not the whole target tree.
find "$BUNDLE_DIR" -type f \( \
  -name '*.deb' -o \
  -name '*.rpm' -o \
  -name '*.AppImage' -o \
  -name '*.tar.gz' -o \
  -name 'PKGBUILD' -o \
  -name '.SRCINFO' \
\) -print0 | while IFS= read -r -d '' file; do
  cp -a "$file" "$OUT_DIR/"
done

chmod +x "$OUT_DIR"/*.AppImage 2>/dev/null || true

(
  cd "$OUT_DIR"
  find . -maxdepth 1 -type f ! -name 'SHA256SUMS' -print0 \
    | sort -z \
    | xargs -0 sha256sum > SHA256SUMS
)

echo
echo "Desktop release ready: release/desktop/${VERSION}/"
find "$OUT_DIR" -maxdepth 1 -type f -printf '  %f\n' | sort
