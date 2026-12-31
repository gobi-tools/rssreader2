#!/usr/bin/env bash
#
# Build the Tauri desktop app and copy its versioned Linux x86_64 bundles into
# release/desktop/linux/x86_64/<version>/.
#
# Usage:
#   ./scripts/release-desktop-linux-x86_64.sh              # version from desktop/package.json
#   ./scripts/release-desktop-linux-x86_64.sh 0.2.0        # explicit release version
#
# The version is injected into the Tauri build, so the bundle filenames and
# package metadata match the release directory.
#
# Output:
#   release/desktop/linux/x86_64/<version>/
#     rssfolio-linux-<version>-x86_64.{deb,rpm,AppImage,pkg.tar.zst,tar.gz}
#     PKGBUILD, .SRCINFO, SHA256SUMS
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VERSION="${1:-$(node -p "require('./desktop/package.json').version")}"
if ! [[ "$VERSION" =~ ^[0-9]+(\.[0-9]+){2}([-+][0-9A-Za-z.-]+)?$ ]]; then
  echo "ERROR: version must be a semver like 0.0.45 or 1.2.3-rc1 (got: $VERSION)" >&2
  exit 1
fi

OUT_DIR="$ROOT/release/desktop/linux/x86_64/$VERSION"
RELEASE_PREFIX="rssfolio-linux-${VERSION}-x86_64"
BUNDLE_DIR="$ROOT/desktop/src-tauri/target/release/bundle"
PRODUCT_NAME="$(node -p "require('./desktop/src-tauri/tauri.conf.json').productName")"

echo "Building desktop release ${VERSION} ..."
cd "$ROOT/desktop"
npm run typecheck
CI=true npx tauri build --config "{\"version\":\"${VERSION}\"}"

cd "$ROOT"
rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR"

copy_artifact() {
  if [ -f "$1" ]; then
    cp -a "$1" "$OUT_DIR/"
  else
    echo "WARN: expected bundle not found: $1" >&2
  fi
}

rename_artifact() {
  if [ -f "$1" ]; then
    mv -f "$1" "$2"
  fi
}

copy_artifact "$BUNDLE_DIR/deb/${PRODUCT_NAME}_${VERSION}_amd64.deb"
copy_artifact "$BUNDLE_DIR/rpm/${PRODUCT_NAME}-${VERSION}-1.x86_64.rpm"
copy_artifact "$BUNDLE_DIR/appimage/${PRODUCT_NAME}_${VERSION}_amd64.AppImage"
copy_artifact "$BUNDLE_DIR/pacman/${PRODUCT_NAME}_${VERSION}_x86_64.tar.gz"
copy_artifact "$BUNDLE_DIR/pacman/PKGBUILD"
copy_artifact "$BUNDLE_DIR/pacman/.SRCINFO"

chmod +x "$OUT_DIR"/*.AppImage 2>/dev/null || true

# Tauri's pacman output is an AUR-style source bundle (PKGBUILD + tarball),
# not an installable pacman package. Build it with makepkg so the release
# also contains a .pkg.tar.zst that `pacman -U` can install directly.
if command -v makepkg >/dev/null 2>&1 \
  && [ -f "$OUT_DIR/PKGBUILD" ] \
  && [ -f "$OUT_DIR/.SRCINFO" ] \
  && [ -f "$OUT_DIR/${PRODUCT_NAME}_${VERSION}_x86_64.tar.gz" ]; then
  PACMAN_DIR="$(mktemp -d)"
  trap 'rm -rf "$PACMAN_DIR"' EXIT
  cp -a "$OUT_DIR/PKGBUILD" "$OUT_DIR/.SRCINFO" "$OUT_DIR/${PRODUCT_NAME}_${VERSION}_x86_64.tar.gz" "$PACMAN_DIR/"
  (
    cd "$PACMAN_DIR"
    makepkg --nodeps --force >/dev/null
  )
  cp -a "$PACMAN_DIR"/*.pkg.tar.zst "$OUT_DIR/${RELEASE_PREFIX}.pkg.tar.zst"
  rm -rf "$PACMAN_DIR"
  trap - EXIT
else
  echo "Note: makepkg not available or pacman bundle missing; skipped .pkg.tar.zst." >&2
fi

TARBALL_SOURCE="${PRODUCT_NAME}_${VERSION}_x86_64.tar.gz"
TARBALL_TARGET="${RELEASE_PREFIX}.tar.gz"
rename_artifact "$OUT_DIR/${PRODUCT_NAME}_${VERSION}_amd64.deb" "$OUT_DIR/${RELEASE_PREFIX}.deb"
rename_artifact "$OUT_DIR/${PRODUCT_NAME}-${VERSION}-1.x86_64.rpm" "$OUT_DIR/${RELEASE_PREFIX}.rpm"
rename_artifact "$OUT_DIR/${PRODUCT_NAME}_${VERSION}_amd64.AppImage" "$OUT_DIR/${RELEASE_PREFIX}.AppImage"
rename_artifact "$OUT_DIR/$TARBALL_SOURCE" "$OUT_DIR/$TARBALL_TARGET"
if [ -f "$OUT_DIR/$TARBALL_TARGET" ] && [ -f "$OUT_DIR/PKGBUILD" ] && [ -f "$OUT_DIR/.SRCINFO" ]; then
  sed -i "s|${TARBALL_SOURCE}|${TARBALL_TARGET}|g" "$OUT_DIR/PKGBUILD" "$OUT_DIR/.SRCINFO"
fi

(
  cd "$OUT_DIR"
  find . -maxdepth 1 -type f ! -name 'SHA256SUMS' -print0 \
    | sort -z \
    | xargs -0 sha256sum > SHA256SUMS
)

echo
echo "Desktop x86_64 release ready: release/desktop/linux/x86_64/${VERSION}/"
find "$OUT_DIR" -maxdepth 1 -type f -printf '  %f\n' | sort
