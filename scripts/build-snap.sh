#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

HOST_ARCH="$(uname -m)"
case "$HOST_ARCH" in
  x86_64) DEFAULT_ARCH="amd64" ;;
  aarch64|arm64) DEFAULT_ARCH="arm64" ;;
  *)
    echo "Unsupported host architecture: $HOST_ARCH (supported: amd64, arm64)" >&2
    exit 1
    ;;
esac

TARGET_ARCH="${1:-$DEFAULT_ARCH}"
if [ "$TARGET_ARCH" != "amd64" ] && [ "$TARGET_ARCH" != "arm64" ]; then
  echo "Invalid target architecture: $TARGET_ARCH (expected amd64 or arm64)" >&2
  exit 1
fi

if [ "${SKIP_BUILD:-0}" != "1" ]; then
  echo "==> Building Gallery production bundles..."
  npm run build
fi

echo "==> Validating Snapcraft configuration and desktop assets..."
chmod +x snap/local/launch-gallery.sh
node scripts/validate-snap.mjs

case "$TARGET_ARCH" in
  amd64) FORGE_ARCH="x64" ;;
  arm64) FORGE_ARCH="arm64" ;;
esac

PACKAGED_DIR="out/Gallery-linux-${FORGE_ARCH}"
if [ "${SKIP_PACKAGE:-0}" != "1" ]; then
  echo "==> Packaging Electron application for linux/${TARGET_ARCH}..."
  node node_modules/@electron-forge/cli/dist/electron-forge.js package --platform=linux --arch="$FORGE_ARCH"
fi

if [ ! -d "$PACKAGED_DIR" ]; then
  echo "Expected Electron Forge output directory not found: $PACKAGED_DIR" >&2
  exit 1
fi

STAGE_DIR="out/snap-stage"
echo "==> Staging packaged application at ${STAGE_DIR}/app..."
rm -rf "$STAGE_DIR"
mkdir -p "$STAGE_DIR/app"
cp -a "$PACKAGED_DIR/." "$STAGE_DIR/app/"
chmod -R a+rX "$STAGE_DIR/app"

UNPACKED_DIR="$STAGE_DIR/app/resources/app.asar.unpacked"
if [ ! -f "$UNPACKED_DIR/dist/electron/main/workers/imageProcessor.worker.cjs" ] || \
   [ ! -f "$UNPACKED_DIR/node_modules/sqlite3/build/Release/node_sqlite3.node" ] || \
   [ -z "$(find "$UNPACKED_DIR/node_modules/@img" -name '*.node' 2>/dev/null | head -n1)" ]; then
  echo "ERROR: Required native addons or worker script missing from ${UNPACKED_DIR}." >&2
  exit 1
fi

if ! command -v snapcraft >/dev/null 2>&1; then
  echo "" >&2
  echo "ERROR: 'snapcraft' is not installed in this environment." >&2
  echo "Electron app bundles and staging completed successfully at: ${STAGE_DIR}/app" >&2
  echo "To produce the .snap artifact on Ubuntu, install Snapcraft and LXD/Multipass:" >&2
  echo "  sudo snap install snapcraft --classic" >&2
  echo "  sudo snap install lxd && sudo lxd init --auto" >&2
  echo "Then run:" >&2
  echo "  npm run build:snap" >&2
  exit 2
fi

SNAPCRAFT_BIN="$(command -v snapcraft)"
echo "==> Building Snap package with Snapcraft (${TARGET_ARCH})..."
if [ "${SNAPCRAFT_USE_SUDO:-0}" = "1" ]; then
  # shellcheck disable=SC2086
  sudo "$SNAPCRAFT_BIN" pack ${SNAPCRAFT_PACK_ARGS:-}
else
  # shellcheck disable=SC2086
  "$SNAPCRAFT_BIN" pack ${SNAPCRAFT_PACK_ARGS:-}
fi

mkdir -p out/snap
SNAP_FOUND=0
for f in ./*.snap; do
  if [ -f "$f" ]; then
    if [ "${SNAPCRAFT_USE_SUDO:-0}" = "1" ]; then
      sudo chown "$(id -u):$(id -g)" "$f"
    fi
    mv -f "$f" out/snap/
    SNAP_FOUND=1
  fi
done

if [ "$SNAP_FOUND" -eq 0 ]; then
  echo "ERROR: No .snap artifact was produced by snapcraft." >&2
  exit 1
fi

echo ""
echo "==> Snap package ready in out/snap/:"
ls -lh out/snap/*.snap
echo ""
echo "Install locally:"
echo "  sudo snap install ./out/snap/$(basename "$(ls -1t out/snap/*.snap | head -n1)") --dangerous"
echo "Connect removable media interface (for external USB/HDD/SSD drives):"
echo "  sudo snap connect gallery:removable-media"
