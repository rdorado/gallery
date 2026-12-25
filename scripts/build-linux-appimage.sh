#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

PACKAGED_DIR="${1:-out/Gallery-linux-x64}"
OUT_DIR="${2:-out/release}"
VERSION="${RELEASE_VERSION:-$(node -p "require('./package.json').version")}"
APPIMAGE_ARCH="x86_64"

APPIMAGETOOL_VERSION="1.9.1"
APPIMAGETOOL_URL="https://github.com/AppImage/appimagetool/releases/download/${APPIMAGETOOL_VERSION}/appimagetool-x86_64.AppImage"
APPIMAGETOOL_SHA256="ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0"

if [ ! -d "$PACKAGED_DIR" ]; then
  echo "ERROR: Packaged Linux directory not found: $PACKAGED_DIR" >&2
  exit 1
fi
if [ ! -x "$PACKAGED_DIR/gallery" ]; then
  echo "ERROR: Gallery executable missing or not executable: $PACKAGED_DIR/gallery" >&2
  exit 1
fi

WORK_DIR="out/appimage-build"
APPDIR="$WORK_DIR/Gallery.AppDir"
rm -rf "$WORK_DIR"
mkdir -p "$APPDIR/app" "$OUT_DIR"

echo "==> Copying packaged Electron app into ${APPDIR}/app..."
cp -a "$PACKAGED_DIR/." "$APPDIR/app/"
chmod -R a+rX "$APPDIR/app"
chmod +x "$APPDIR/app/gallery"

echo "==> Writing AppDir desktop metadata and icon..."
cat > "$APPDIR/gallery.desktop" <<'EOF'
[Desktop Entry]
Name=Gallery
Comment=Browse, inspect, tag, and organize local image collections
GenericName=Image Gallery
Exec=gallery %U
Icon=gallery
Terminal=false
Type=Application
Categories=Graphics;Photography;Viewer;
MimeType=image/jpeg;image/png;image/webp;image/gif;image/svg+xml;image/avif;
StartupNotify=true
StartupWMClass=gallery
EOF

cp "snap/gui/gallery.png" "$APPDIR/gallery.png"
ln -sf "gallery.png" "$APPDIR/.DirIcon"

cat > "$APPDIR/AppRun" <<'EOF'
#!/bin/sh
set -e

APPDIR="$(dirname "$(readlink -f "$0")")"
APP_BIN="$APPDIR/app/gallery"

if [ ! -x "$APP_BIN" ]; then
  echo "Gallery binary not found: $APP_BIN" >&2
  exit 1
fi

EXTRA_FLAGS=""
# On systems restricting unprivileged user namespaces (e.g. Ubuntu 24.04+) where
# chrome-sandbox is not setuid-root, fall back cleanly so the AppImage launches.
if [ ! -u "$APPDIR/app/chrome-sandbox" ]; then
  EXTRA_FLAGS="--no-sandbox"
fi

exec "$APP_BIN" $EXTRA_FLAGS "$@"
EOF
chmod +x "$APPDIR/AppRun"

TOOLS_DIR="out/ci-tools"
APPIMAGETOOL_BIN="${APPIMAGETOOL_PATH:-$TOOLS_DIR/appimagetool-x86_64.AppImage}"
mkdir -p "$TOOLS_DIR"

if [ ! -f "$APPIMAGETOOL_BIN" ]; then
  echo "==> Downloading appimagetool ${APPIMAGETOOL_VERSION}..."
  curl -fsSL -o "$APPIMAGETOOL_BIN" "$APPIMAGETOOL_URL"
fi

echo "==> Verifying appimagetool SHA-256 checksum..."
echo "${APPIMAGETOOL_SHA256}  ${APPIMAGETOOL_BIN}" | sha256sum -c -
chmod +x "$APPIMAGETOOL_BIN"

OUT_FILE="${OUT_DIR}/Gallery-${VERSION}-${APPIMAGE_ARCH}.AppImage"
rm -f "$OUT_FILE"

echo "==> Building AppImage: ${OUT_FILE}"
ARCH="$APPIMAGE_ARCH" APPIMAGE_EXTRACT_AND_RUN=1 "$APPIMAGETOOL_BIN" --no-appstream "$APPDIR" "$OUT_FILE"
chmod +x "$OUT_FILE"

if [ ! -s "$OUT_FILE" ]; then
  echo "ERROR: AppImage was not created or is empty: $OUT_FILE" >&2
  exit 1
fi

echo "==> AppImage ready:"
ls -lh "$OUT_FILE"
