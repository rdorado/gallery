#!/bin/sh
set -e

APP_BIN="$SNAP/app/gallery"

if [ ! -x "$APP_BIN" ]; then
  echo "Gallery binary not found or not executable: $APP_BIN" >&2
  exit 1
fi

# Strip canberra-gtk-module if inherited from host GTK_MODULES to avoid harmless GTK+ 2/3 sound module mismatch logs
if [ -n "${GTK_MODULES:-}" ]; then
  FILTERED_GTK_MODULES="$(printf '%s' "$GTK_MODULES" | tr ':' '\n' | grep -v '^canberra-gtk-module$' | paste -sd ':' -)"
  export GTK_MODULES="$FILTERED_GTK_MODULES"
fi

# Ensure writable persistent directories under SNAP_USER_COMMON exist
if [ -n "$SNAP_USER_COMMON" ]; then
  mkdir -p "$SNAP_USER_COMMON/thumb-cache" "$SNAP_USER_COMMON/images"
fi

# Detect Wayland vs X11 ozone platform safely while supporting Ubuntu default sessions
EXTRA_FLAGS=""
if [ -n "$WAYLAND_DISPLAY" ] && [ -z "$DISPLAY" ]; then
  EXTRA_FLAGS="--enable-features=UseOzonePlatform --ozone-platform=wayland"
elif [ -n "$DISPLAY" ]; then
  EXTRA_FLAGS="--ozone-platform=x11"
fi

# --no-sandbox is required for Electron under strict Snap confinement (nosuid squashfs).
# --disable-dev-shm-usage prevents shared-memory crashes in restricted /dev/shm sandboxes.
exec "$APP_BIN" --no-sandbox --disable-dev-shm-usage $EXTRA_FLAGS "$@"
