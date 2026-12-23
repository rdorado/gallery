# Ubuntu Snap Packaging Guide

This document covers building, installing, configuring, updating, and uninstalling the **Gallery** (`gallery`) desktop application as a strictly confined Ubuntu Snap package.

## Packaging Overview

- **Framework & Build System**: Electron `28.3.3` + `esbuild` + Electron Forge `7.11.2` (`forge.config.cjs`)
- **Snap Name**: `gallery`
- **Display Name**: `Gallery`
- **Version**: `1.0.0` (kept in sync with `package.json`)
- **Base & Extension**: `core22` with `gnome` extension
- **Confinement**: `strict`
- **Architectures**: `amd64`, `arm64` (native addons `sqlite3` and `sharp` are unpacked outside `app.asar` and match the build host architecture; `.dll` is also unpacked for Windows builds)
- **Icon**: `snap/gui/gallery.png` (512×512 RGBA PNG generated from `public/assets/aistudio/gallery-violet-g-bright-1024_7a76f824.png` with an opaque white center disc for dark-theme contrast and transparent outer corners; mirrored to root `icon.png` and `src/assets/images/icon.png` with valid PNG headers)
- **Desktop Entry**: `snap/gui/gallery.desktop` (`Categories=Graphics;Photography;Viewer;`)
- **Launcher Wrapper**: `snap/local/launch-gallery.sh`

## Required Build Tools (on Ubuntu)

To produce the installable `.snap` file locally:

1. **Node.js** `>= 18` and `npm`
2. **Snapcraft** and **LXD** (or Multipass):
   ```bash
   sudo snap install snapcraft --classic
   sudo snap install lxd
   sudo lxd init --auto
   ```
3. Ensure dependencies are installed:
   ```bash
   npm install
   ```

## Generating the `.snap` Package

Run the reproducible build script:

```bash
npm run build:snap
```

What this executes:
1. `npm run build` (compiles renderer, Electron main/preload/worker, and server bundles into `dist/`)
2. `npm run snap:validate` (verifies `snap/snapcraft.yaml`, PNG icon header, desktop entry, executable launcher, and `forge.config.cjs` ASAR unpacking)
3. `npx electron-forge package --platform=linux --arch=<x64|arm64>` (outputs to `out/Gallery-linux-<x64|arm64>`)
4. Stages the packaged app at `out/snap-stage/app`
5. Runs `snapcraft pack` and places the resulting `.snap` artifact in `out/snap/`

Expected output path:
- `amd64`: `./out/snap/gallery_1.0.0_amd64.snap`
- `arm64`: `./out/snap/gallery_1.0.0_arm64.snap`

You can run validation only (without building) via:
```bash
npm run snap:validate
```

> **Note**: Existing `npm run build`, `npm run package`, `npm run make`, and `npm run publish` scripts remain unchanged.

## Installation

Install the locally generated Snap (unsigned local builds require `--dangerous`):

```bash
sudo snap install ./out/snap/gallery_1.0.0_amd64.snap --dangerous
```

For `arm64`, replace `amd64` with `arm64`.

## Permissions & Filesystem Interfaces

The Snap uses **strict confinement** with minimal plugs:

| Interface | Purpose | Default Connection |
|---|---|---|
| `home` | Access user directories under `~` (e.g., `~/Pictures`, `~/Downloads`) | Auto-connected on desktop |
| `removable-media` | Access external USB drives, HDDs, SSDs, and mounts under `/media`, `/run/media`, `/mnt` | Manual user approval required |
| `desktop`, `desktop-legacy`, `gsettings`, `wayland`, `x11`, `unity7`, `opengl` | Ubuntu desktop integration, window management, and GPU rendering | Auto-connected on desktop |
| `browser-support` | Chromium multi-process runtime compatibility | Auto-connected on desktop |

### Connecting External Drive Access

To browse and monitor images on USB drives, external HDDs/SSDs, or `/mnt` mounts:

```bash
sudo snap connect gallery:removable-media
```

To verify connected interfaces:

```bash
snap connections gallery
```

If access to a folder is denied under Snap confinement, Gallery detects `EACCES`/`EPERM`, preserves existing SQLite index records (it never treats permission denials as deleted files), and displays an in-app notification with the exact `snap connect` command needed.

## Launching

- **Ubuntu Application Launcher**: Open Activities / Show Applications and select **Gallery**.
- **Terminal**:
  ```bash
  gallery
  ```

## Persistent Data Locations

Under Snap confinement, writable application data is stored in `SNAP_USER_COMMON`, which is **shared across Snap revisions** and never duplicated or wiped on updates:

- **SQLite Database**: `~/snap/gallery/common/gallery.db` (plus `-wal` and `-shm`, created empty on fresh installs with no default galleries or bundled sample images)
- **Thumbnail Cache (WebP)**: `~/snap/gallery/common/thumb-cache/`
- **Managed Local Images** (for in-app uploads): `~/snap/gallery/common/images/`

### Legacy Linux Data Migration

On first launch after renaming from `hello-world-electron` to `gallery`, if the new data directory does not yet have `gallery.db`, Gallery performs an idempotent **non-destructive copy** from legacy locations (if readable), including `-wal`/`-shm` sidecars and missing `thumb-cache/` and `images/` files:
- `<userData>/gallery.db`
- `~/snap/hello-world-electron/common/gallery.db`
- `~/.config/hello-world-electron/gallery.db`
- `~/.config/gallery/gallery.db` (when moving into Snap)

Original files are never modified or deleted.

### Startup Notes (Ubuntu Snap)

- `chokidar@6` (ESM-only) is loaded via a native dynamic `import()` inside the Electron CJS main process bundle to prevent `ERR_REQUIRE_ESM` on Electron 28.
- The launcher (`snap/local/launch-gallery.sh`) strips `canberra-gtk-module` from `GTK_MODULES` to avoid harmless missing-module warnings while keeping strict confinement and GPU acceleration enabled.

## Updating Through a Newer Local Build

1. Build the new version (`npm run build:snap`).
2. Reinstall over the existing Snap:
   ```bash
   sudo snap install ./out/snap/gallery_<new-version>_amd64.snap --dangerous
   ```
Your SQLite database, registered folders, favorites, tags, and cached thumbnails in `~/snap/gallery/common/` remain intact across upgrades.

## Uninstallation

Remove the Snap package:

```bash
sudo snap remove gallery
```

To avoid deleting your database or thumbnail cache during uninstall, Snap automatically creates a snapshot by default (and `--purge` is **not** recommended unless you intentionally want to erase all app data). Gallery itself never deletes user data during uninstallation or cleanup.

## Permission Troubleshooting

- **External drive shows "Access denied"**: Run `sudo snap connect gallery:removable-media` and reopen the folder.
- **Home folder inaccessible**: Check `snap connections gallery` and reconnect if needed via `sudo snap connect gallery:home`.
- **External drive unplugged**: Temporarily disconnected drives are not treated as deleted image files; reconnect the drive and trigger a refresh/reconcile to resume syncing.
- **Network-mounted folders**: Mount them under `~/...` or `/mnt/...` (with `removable-media` connected) so strict confinement allows access.

## Verification Checklist (Tests A–O)

| Test | Status | Notes |
|---|---|---|
| Static Snap configuration validation (`npm run snap:validate`) | Executed locally | Validates YAML, version sync, strict confinement, PNG icon, desktop entry, launcher, ASAR unpack |
| Snap path/migration/permission unit & sync tests (`tests/snap-environment.test.ts`) | Executed locally | Verifies `SNAP_USER_COMMON`, non-destructive migration, `EACCES` diagnosis, no false deletions |
| TEST A: Generate `.snap` artifact via `snapcraft pack` | **Unverified** | `snapcraft` / `lxd` not installed in current container |
| TEST B: Install `.snap` on Ubuntu | **Unverified** | Requires Ubuntu desktop host with `snapd` |
| TEST C: Launch from Ubuntu desktop menu | **Unverified** | Requires Ubuntu desktop session |
| TEST D: Register local image directory in installed Snap | **Unverified** | Requires installed Snap on Ubuntu |
| TEST E: Browse 100+ image directory in installed Snap | **Unverified** | Requires installed Snap on Ubuntu |
| TEST F: Verify thumbnail caching in installed Snap | **Unverified** | Requires installed Snap on Ubuntu |
| TEST G: Restart Snap and verify persistence | **Unverified** | Requires installed Snap on Ubuntu |
| TEST H: Verify SQLite records survive Snap restart | **Unverified** | Requires installed Snap on Ubuntu |
| TEST I: Modify image externally & verify sync in Snap | **Unverified** | Requires installed Snap on Ubuntu |
| TEST J: Delete image externally & verify UI update in Snap | **Unverified** | Requires installed Snap on Ubuntu |
| TEST K: Access external drive after `removable-media` connect | **Unverified** | Requires Ubuntu host + external mount |
| TEST L: Disconnect and reconnect external drive | **Unverified** | Requires Ubuntu host + external mount |
| TEST M: Verify grid scrolling/virtualisation in Snap | **Unverified** | Requires installed Snap on Ubuntu |
| TEST N: Upgrade local Snap and verify DB/cache persistence | **Unverified** | Requires two `.snap` builds on Ubuntu |
| TEST O: Operate without dev dependencies installed | **Unverified** | Requires clean Ubuntu target machine |
