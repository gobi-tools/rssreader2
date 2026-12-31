#!/usr/bin/env bash
#
# Build the Windows x64 desktop bundles on Linux using Docker + cargo-xwin.
# No Windows account, VM, or emulation is required to build the NSIS installer.
#
# Usage:
#   ./scripts/release-desktop-windows.sh              # version from desktop/package.json
#   ./scripts/release-desktop-windows.sh 0.0.45       # explicit release version
#
# Output:
#   release/desktop/windows/<version>/
#     rssfolio-windows-<version>-x86_64-setup.exe,
#     rssfolio-windows-<version>-x86_64-portable.exe, SHA256SUMS
#
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VERSION="${1:-$(node -p "require('./desktop/package.json').version")}"
if ! [[ "$VERSION" =~ ^[0-9]+(\.[0-9]+){2}([-+][0-9A-Za-z.-]+)?$ ]]; then
  echo "ERROR: version must be a semver like 0.0.45 or 1.2.3-rc1 (got: $VERSION)" >&2
  exit 1
fi

OUT_DIR="$ROOT/release/desktop/windows/$VERSION"
RELEASE_PREFIX="rssfolio-windows-${VERSION}-x86_64"

if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: docker is required for Windows cross-builds." >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "ERROR: Docker daemon is not reachable." >&2
  exit 1
fi

echo "Building desktop Windows release ${VERSION} ..."
rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR"

docker buildx build \
  --platform linux/amd64 \
  --build-arg VERSION="$VERSION" \
  --target export \
  --output "type=local,dest=$OUT_DIR" \
  -f desktop/Dockerfile.windows \
  .

shopt -s nullglob
INSTALLERS=("$OUT_DIR"/*-setup.exe)
PORTABLES=("$OUT_DIR"/rssfolio-desktop.exe)
shopt -u nullglob

if [ "${#INSTALLERS[@]}" -ne 1 ] || [ "${#PORTABLES[@]}" -ne 1 ]; then
  echo "ERROR: expected one NSIS installer and one portable executable in $OUT_DIR" >&2
  find "$OUT_DIR" -maxdepth 1 -type f -printf '  %f\n' | sort >&2
  exit 1
fi

mv -f "${INSTALLERS[0]}" "$OUT_DIR/${RELEASE_PREFIX}-setup.exe"
mv -f "${PORTABLES[0]}" "$OUT_DIR/${RELEASE_PREFIX}-portable.exe"

(
  cd "$OUT_DIR"
  find . -maxdepth 1 -type f ! -name 'SHA256SUMS' -print0 \
    | sort -z \
    | xargs -0 sha256sum > SHA256SUMS
)

echo
echo "Desktop Windows release ready: release/desktop/windows/${VERSION}/"
find "$OUT_DIR" -maxdepth 1 -type f -printf '  %f\n' | sort
