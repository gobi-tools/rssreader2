#!/usr/bin/env bash
#
# Build the Linux ARM64 desktop bundles on an x86_64 host using Docker
# buildx + QEMU user emulation.
#
# Usage:
#   ./scripts/release-desktop-linux-arm64.sh              # version from desktop/package.json
#   ./scripts/release-desktop-linux-arm64.sh 0.0.45       # explicit release version
#
# Output:
#   release/desktop/linux/arm64/<version>/
#     rssfolio-linux-<version>-arm64.{deb,rpm,AppImage,pkg.tar.zst,tar.gz}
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

OUT_DIR="$ROOT/release/desktop/linux/arm64/$VERSION"
RELEASE_PREFIX="rssfolio-linux-${VERSION}-arm64"
PRODUCT_NAME="$(node -p "require('./desktop/src-tauri/tauri.conf.json').productName")"

if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: docker is required for ARM64 cross-builds." >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "ERROR: Docker daemon is not reachable." >&2
  exit 1
fi

# QEMU binfmt registration does not always survive a reboot. Register it
# on demand instead of requiring a manual setup step.
if [ ! -e /proc/sys/fs/binfmt_misc/qemu-aarch64 ]; then
  echo "Registering ARM64 QEMU binfmt handlers ..."
  docker run --privileged --rm tonistiigi/binfmt --install arm64
  if [ ! -e /proc/sys/fs/binfmt_misc/qemu-aarch64 ]; then
    echo "ERROR: ARM64 binfmt registration failed." >&2
    exit 1
  fi
fi

# The stock qemu-aarch64 binfmt magic requires ELF header padding bytes
# 8-15 to be zero, but AppImage runtimes put "AI\x02" there. Add a handler
# with a permissive mask so Tauri's linuxdeploy-plugin-appimage can run.
if [ ! -e /proc/sys/fs/binfmt_misc/qemu-aarch64-flex ]; then
  echo "Registering AppImage-compatible ARM64 binfmt handler ..."
  BINFMT_TMP="$(mktemp -d)"
  trap 'rm -rf "$BINFMT_TMP"' EXIT

  if ! docker image inspect tonistiigi/binfmt:latest >/dev/null 2>&1; then
    docker pull tonistiigi/binfmt:latest >/dev/null
  fi
  CID="$(docker create tonistiigi/binfmt:latest)"
  docker cp "$CID:/usr/bin/qemu-aarch64" "$BINFMT_TMP/qemu-aarch64"
  docker rm "$CID" >/dev/null
  chmod 755 "$BINFMT_TMP/qemu-aarch64"

  cat > "$BINFMT_TMP/register.sh" <<'REGISTER_EOF'
#!/bin/sh
set -e
LINE=':qemu-aarch64-flex:M::\x7f\x45\x4c\x46\x02\x01\x01\x00\x00\x00\x00\x00\x00\x00\x00\x00\x02\x00\xb7\x00:\xff\xff\xff\xff\xff\xff\xff\x00\x00\x00\x00\x00\x00\x00\x00\x00\xfe\xff\xff\xff:/usr/bin/qemu-aarch64:POCF'
printf '%s\n' "$LINE" > /host-binfmt/register
REGISTER_EOF

  docker run --rm --privileged --platform linux/amd64 \
    -v /proc/sys/fs/binfmt_misc:/host-binfmt \
    -v "$BINFMT_TMP/qemu-aarch64:/usr/bin/qemu-aarch64:ro" \
    -v "$BINFMT_TMP/register.sh:/register.sh:ro" \
    alpine:3.22 /bin/sh /register.sh

  rm -rf "$BINFMT_TMP"
  trap - EXIT
  if [ ! -e /proc/sys/fs/binfmt_misc/qemu-aarch64-flex ]; then
    echo "ERROR: AppImage-compatible ARM64 binfmt registration failed." >&2
    exit 1
  fi
fi

echo "Building desktop ARM64 release ${VERSION} ..."
rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR"

docker buildx build \
  --platform linux/arm64 \
  --build-arg VERSION="$VERSION" \
  --target export \
  --output "type=local,dest=$OUT_DIR" \
  -f desktop/Dockerfile.arm64 \
  .

rename_glob() {
  local pattern="$1" target="$2"
  local matches=()
  while IFS= read -r -d '' match; do
    matches+=("$match")
  done < <(find "$OUT_DIR" -maxdepth 1 -type f -name "$pattern" -print0)

  if [ "${#matches[@]}" -eq 1 ]; then
    mv -f "${matches[0]}" "$OUT_DIR/$target"
  else
    echo "WARN: expected exactly one artifact matching '$pattern' in $OUT_DIR, found ${#matches[@]}" >&2
  fi
}

# Tauri's pacman output is an AUR-style source bundle. Package the ARM64
# tarball into a .pkg.tar.zst on the host with cross-arch metadata.
shopt -s nullglob
TARBALLS=("$OUT_DIR/${PRODUCT_NAME}_${VERSION}_"*.tar.gz)
shopt -u nullglob
TARBALL_SOURCE=""
if [ "${#TARBALLS[@]}" -eq 1 ]; then
  TARBALL_SOURCE="$(basename "${TARBALLS[0]}")"
fi

if command -v makepkg >/dev/null 2>&1 \
  && [ "${#TARBALLS[@]}" -eq 1 ] \
  && [ -f "$OUT_DIR/PKGBUILD" ] \
  && [ -f "$OUT_DIR/.SRCINFO" ]; then
  PACMAN_DIR="$(mktemp -d)"
  trap 'rm -rf "$PACMAN_DIR"' EXIT
  cp -a "$OUT_DIR/PKGBUILD" "$OUT_DIR/.SRCINFO" "${TARBALLS[0]}" "$PACMAN_DIR/"
  (
    cd "$PACMAN_DIR"
    CARCH=aarch64 makepkg --nodeps --force >/dev/null
  )
  cp -a "$PACMAN_DIR"/*.pkg.tar.zst "$OUT_DIR/${RELEASE_PREFIX}.pkg.tar.zst"
  rm -rf "$PACMAN_DIR"
  trap - EXIT
else
  echo "Note: makepkg not available or pacman bundle missing; skipped .pkg.tar.zst." >&2
fi

rename_glob "${PRODUCT_NAME}_${VERSION}_*.deb" "${RELEASE_PREFIX}.deb"
rename_glob "${PRODUCT_NAME}-${VERSION}-*.rpm" "${RELEASE_PREFIX}.rpm"
rename_glob "${PRODUCT_NAME}_${VERSION}_*.AppImage" "${RELEASE_PREFIX}.AppImage"
TARBALL_TARGET="${RELEASE_PREFIX}.tar.gz"
rename_glob "${PRODUCT_NAME}_${VERSION}_*.tar.gz" "$TARBALL_TARGET"
if [ -n "$TARBALL_SOURCE" ] && [ -f "$OUT_DIR/PKGBUILD" ] && [ -f "$OUT_DIR/.SRCINFO" ]; then
  sed -i "s|${TARBALL_SOURCE}|${TARBALL_TARGET}|g" "$OUT_DIR/PKGBUILD" "$OUT_DIR/.SRCINFO"
fi

chmod +x "$OUT_DIR"/*.AppImage 2>/dev/null || true

(
  cd "$OUT_DIR"
  find . -maxdepth 1 -type f ! -name 'SHA256SUMS' -print0 \
    | sort -z \
    | xargs -0 sha256sum > SHA256SUMS
)

echo
echo "Desktop ARM64 release ready: release/desktop/linux/arm64/${VERSION}/"
find "$OUT_DIR" -maxdepth 1 -type f -printf '  %f\n' | sort
