# Gallery

A local-first **Electron** desktop media browser built with **Lit** Web Components, **Zustand** vanilla stores, **SQLite** (WAL mode), **Sharp** thumbnail generation, **Chokidar** filesystem watching, and **CSS Modules**. Supports native Electron desktop execution on Windows and Linux (Ubuntu Snap), plus a lightweight Express web preview runtime.

---

## Table of Contents

- [Overview & Key Features](#overview--key-features)
- [Architecture](#architecture)
  - [Process & Folder Layout](#process--folder-layout)
  - [CSS & Theming](#css--theming)
  - [State Management & IPC](#state-management--ipc)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Environment Variables](#environment-variables)
- [Running the Application](#running-the-application)
  - [Web Preview Mode (Express + Port 3000)](#web-preview-mode-express--port-3000)
  - [Electron Desktop Mode](#electron-desktop-mode)
  - [Production Build & Start](#production-build--start)
- [Testing & Type Checking](#testing--type-checking)
- [Debugging Guide](#debugging-guide)
- [Packaging and Distribution](#packaging-and-distribution)
  - [Windows Installer & Portable Build](#windows-installer--portable-build)
  - [Ubuntu Snap Package](#ubuntu-snap-package)
- [Available Scripts](#available-scripts)

---

## Overview & Key Features

- **Dual Runtime Support**: Runs natively inside Electron (`contextBridge` IPC and custom `media://` protocol handlers) or in a browser via the Express web adapter on port `3000`.
- **Clean Initial State**: Ships with no pre-populated `gallery.db`, no default galleries, and no bundled sample image folders. `gallery.db` is created empty automatically on first startup.
- **Explorer & Filesystem Sync**: Resizable, collapsible Explorer ordered by **Quick Views**, **Folders**, and **Galleries**. Indexes nested folders with strict parent/child ownership (duplicate basenames at different paths stay distinct), real-time Chokidar watching (loaded via native dynamic `import()` to prevent `ERR_REQUIRE_ESM`), and offline startup reconciliation.
- **Virtualized Grid & Persistent Thumbnail Cache**: Lazy WebP thumbnail generation with persistent disk caching (`sharp` + SQLite), in-memory reverse-scroll caching, `Showing X items` counter, and configurable grid overlays in Settings (Size, Picture name, Folder, Tags — all disabled by default).
- **Multi-Selection & File Operations**: Click, `Ctrl/Cmd+Click`, `Shift+Click` range, `Ctrl/Cmd+A` (full collection), `Escape`, and `Delete` with a contextual selection toolbar. Includes Trash-first delete with explicit confirmation (never silently falling back to permanent delete), and atomic conflict-aware copy (`skip`, `replace`, `keep-both`, `cancel`, plus Apply to all).
- **Galleries, Tags & Favorites**: Persistent custom collections with live authoritative SQLite counts (`COUNT(DISTINCT image_id)`), per-image tag assignment/filtering, and Favorites synced across the grid, Details panel, and Full Page viewer.
- **Details Panel & Real Format Detection**: Resizable and dockable **Details** panel with magic-byte + header-only `sharp.metadata()` format detection, gallery/tag management, and preview actions (Full Page View and Favorite toggle).
- **Full Page Viewer**: Open with double-click or the preview button; supports zoom (`50%–300%`), pan-to-drag when zoomed, favorite toggle, Save As (dynamic `sharp.format` targets + lossless original copy, quality slider, warnings, and overwrite confirmation), delete with auto-advance, and keyboard navigation (`ArrowLeft`, `ArrowRight`, `Escape`).
- **Frameless Window Ergonomics**: Empty title bar regions on both the left and right of the search bar drag the window natively, while the search input and window controls stay interactive.
- **Dark & Light Themes**: Instant Dark and Light theme switching persisted to `localStorage`.

---

## Architecture

### Process & Folder Layout

```text
/
├── electron/
│   ├── main/
│   │   ├── index.ts                      # Single-instance lock, Squirrel flags, legacy data migration, media:// protocol
│   │   ├── windowManager.ts              # Hardened BrowserWindow (sandboxed, contextIsolation: true, frameless)
│   │   ├── ipc/                          # channels, window, library, gallery, tag, favorite, fileOps handlers
│   │   ├── services/
│   │   │   ├── fileOperationsService.ts  # Trash-first delete, atomic copy, Save As, real format detection
│   │   │   ├── fileScanner.ts            # Path-safe disk scanning and header dimension parsing
│   │   │   ├── fileSystemSyncService.ts  # Chokidar ESM watcher, watcher suppression, offline reconciliation
│   │   │   ├── folderRegistryService.ts  # Canonical folder registration and tree counts
│   │   │   ├── galleryDataService.ts     # Paginated queries, directory imports, sync event broadcast
│   │   │   ├── imageIndexService.ts      # SQLite image indexing and rename identity preservation
│   │   │   ├── imageWorkerHost.ts        # Worker thread host for non-blocking image inspection
│   │   │   ├── snapEnvironment.ts        # Snap path resolution, legacy migration, permission diagnostics
│   │   │   ├── thumbnailCacheService.ts  # Persistent WebP disk cache & SQLite tracking
│   │   │   ├── thumbnailService.ts       # Batched thumbnail generation coordinator
│   │   │   └── thumbnailTaskQueue.ts     # Prioritized cancellable thumbnail queue
│   │   └── workers/
│   │       └── imageProcessor.worker.ts  # worker_threads image header parser
│   └── preload/
│       └── index.ts                      # Typed contextBridge exposing window.electronAPI
├── resources/
│   └── gallery.ico                       # Multi-size Windows icon (16, 32, 48, 64, 256 px)
├── scripts/
│   ├── build-snap.sh                     # Linux Snap build & staging script
│   ├── build-windows.mjs                 # Cross-platform Windows Electron Forge builder
│   ├── generate-win-icon.mjs             # PNG-to-ICO generator using sharp
│   ├── validate-snap.mjs                 # Snap configuration & asset validator
│   └── validate-windows.mjs              # Windows packaging & ICO validator
├── snap/                                 # Ubuntu Snapcraft config, desktop entry, icon, launcher
├── src/
│   ├── shared/
│   │   ├── types/                        # Shared domain & IPC types
│   │   ├── utils/                        # Path normalization and ownership helpers
│   │   └── database/                     # db.ts, migrations.ts, repairImageOwnership.ts
│   └── renderer/
│       ├── main.ts                       # Theme initialization & root AppShell bootstrap
│       ├── styles/                       # variables.css, global.css, themes/dark.css, themes/light.css
│       ├── components/                   # Button, FileOpsDialog, Icon, TreeView
│       ├── layouts/                      # AppShell layout container
│       ├── features/                     # title-bar, navigation, explorer, gallery, inspector, settings, status-bar
│       ├── services/                     # bridge.ts, imageSelector.ts, themeService.ts, thumbnailMemoryCache.ts
│       └── stores/                       # uiStore, libraryStore, galleryStore, inspectorStore, selectionStore, storeController
├── server.ts                             # Express web preview & REST adapter sharing backend services
└── tests/                                # 22 Vitest unit & integration test suites
```

### CSS & Theming

- Uses pure CSS design tokens (`src/renderer/styles/variables.css`), theme palettes (`themes/dark.css`, `themes/light.css`), and co-located CSS Modules (`*.module.css`) compiled with `esbuild --loader:.module.css=local-css`.
- Zero CSS utility frameworks (`TailwindCSS` is not used).

### State Management & IPC

- **Zustand (`zustand/vanilla`)**: Split into `uiStore`, `libraryStore`, `galleryStore`, `inspectorStore`, and `selectionStore`, bound to Lit components through `StoreController`.
- **Platform Bridge (`src/renderer/services/bridge.ts`)**: Renderer components call `platformBridge`, which routes through `window.electronAPI` (Electron IPC) on desktop and falls back to `/api/*` (`fetch`) in web preview and tests.

---

## Prerequisites

- **Node.js**: `v22.13.0` or higher
- **npm**: Included with Node.js
- *(Linux builds/runs)*: Standard desktop runtime libraries (`libgtk-3`, `libnss3`, `libasound2`) required by Electron 45.
- *(Ubuntu Snap packaging)*: Ubuntu with `snapcraft` and `lxd` (or Multipass).
- *(Windows installer packaging)*: Windows host recommended (cross-compiling `.exe` installers from Linux/macOS requires `wine` and `mono`).

---

## Installation

```bash
npm install
```

---

## Environment Variables

Copy `.env.example` to `.env` if you need custom environment values:

```bash
cp .env.example .env
```

Optional / runtime variables:
- `APP_URL`: Base URL when hosted or proxied.
- `GEMINI_API_KEY`: Reserved for server-side Gemini capabilities if enabled.
- `ELECTRON_RENDERER_URL`: *(Electron dev override)* If set, `windowManager.ts` loads that URL instead of `dist/renderer/index.html`.
- `SQLITE_DB_PATH`: Overrides the SQLite database file path.
- `IMAGES_BASE_DIR`: Overrides the managed local images directory.
- `THUMBNAIL_CACHE_DIR`: Overrides the persistent WebP thumbnail cache directory.
- `NODE_ENV=test`: Uses an isolated temporary test SQLite database inside Vitest.

---

## Running the Application

All bundles (`renderer`, `electron`, and `server`) are compiled with `esbuild`.

### Web Preview Mode (Express + Port 3000)

```bash
npm run dev
```

Open `http://localhost:3000` in your browser. Window control buttons (`minimize`, `maximize`, `close`) hit `/api/window/*` and show a toast notification in browser mode.

### Electron Desktop Mode

```bash
npm run dev:electron
```

To rebuild only renderer assets without relaunching Electron:

```bash
npm run build:renderer
```

### Production Build & Start

```bash
npm run build
npm run start
```

Generated artifacts:
- `dist/renderer/bundle.js`, `dist/renderer/bundle.css`, `dist/renderer/index.html`, `dist/assets/images/*`
- `dist/electron/main/index.cjs`, `dist/electron/preload/index.cjs`, `dist/electron/main/workers/imageProcessor.worker.cjs`
- `dist/server.cjs`

---

## Testing & Type Checking

Run all 22 Vitest test suites (165 tests):

```bash
npm test
```

Run Vitest in watch mode:

```bash
npx vitest
```

Run TypeScript type checking (`tsc --noEmit`):

```bash
npm run lint
```

---

## Debugging Guide

- **Electron Main / Preload**: Run `npm run build:electron && npm run build:renderer`, then `npx electron --inspect=9229 .` (attach via `chrome://inspect` or VS Code with `"sourceMaps": true`).
- **Renderer**: Press `Ctrl+Shift+I` (Windows/Linux) or `Cmd+Option+I` (macOS). Sourcemaps (`bundle.js.map`, `bundle.css.map`) map directly to `src/renderer/**/*.ts` and `*.module.css`.
- **Express Backend**: Run `npx tsx --inspect server.ts`.
- **Worker Threads**: Rebuild with `npm run build:electron` after modifying `imageProcessor.worker.ts`; packaged builds unpack workers and native modules outside `app.asar`.
- **SQLite Database Locations**:
  - **Web Preview / Development**: `./gallery.db` (plus `-wal` and `-shm`, ignored by git; created empty on first launch if missing).
  - **Electron Desktop**: `<app.getPath('userData')>/gallery.db` (e.g., `~/.config/gallery/gallery.db` or `~/snap/gallery/common/gallery.db` on Linux, `~/Library/Application Support/gallery/gallery.db` on macOS, `%APPDATA%/gallery/gallery.db` on Windows). Existing `hello-world-electron` data is copied non-destructively on first launch.
- **Resetting Database State**: Call `POST http://localhost:3000/api/reset-db` or delete `gallery.db*` while the app is stopped. It will be recreated empty on next startup.
- **Single Test File**: `npx vitest run tests/gallery-counts-and-clean-state.test.ts`

---

## Packaging and Distribution

This repository uses **Electron Forge** (`forge.config.cjs`), unpacking `.node`, `.so`, `.so.*`, and `.dll` native binaries along with `sqlite3`, `sharp`, `@img`, `dist/assets`, and worker scripts outside `app.asar`.

### Windows Installer & Portable Build

Windows builds are configured with `@electron-forge/maker-squirrel` (`GallerySetup.exe`) and `@electron-forge/maker-zip` (portable `.zip`), using the multi-size `resources/gallery.ico` icon and Squirrel lifecycle flag handling in `electron/main/index.ts`.

On a Windows machine:

```bash
npm install
npm run build:win            # Builds Squirrel installer + portable ZIP in out/make/
npm run build:win:portable   # Packages portable app in out/Gallery-win32-x64/
```

Pass `--arch=arm64` to target Windows ARM64 (e.g., `node scripts/build-windows.mjs --arch=arm64`).

Validate the Windows config and icon on any OS:

```bash
npm run win:icon             # Regenerates resources/gallery.ico from snap/gui/gallery.png
npm run win:validate         # Checks scripts, makers, .dll unpacking, and ICO header
```

### Ubuntu Snap Package

See [SNAP_PACKAGING.md](./SNAP_PACKAGING.md) for full instructions on building, installing, connecting `removable-media`, upgrading, and uninstalling the strictly confined Ubuntu Snap package (`npm run build:snap` / `npm run snap:validate`).

### Generic Electron Forge Commands

```bash
npm run build && npm run package   # Unpacked build for current OS
npm run build && npm run make      # Platform distributables (.zip, .deb, or Squirrel)
npm run publish                    # Publish release artifacts
```

---

## Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Builds renderer & Electron bundles and starts Express (`tsx server.ts`) on port `3000` |
| `npm run dev:electron` | Builds renderer & Electron bundles and launches the Electron desktop app |
| `npm run build:renderer` | Bundles `src/renderer/main.ts` + CSS Modules and copies static assets to `dist/` |
| `npm run build:electron` | Bundles Electron main, preload, and worker thread CJS outputs into `dist/electron/` |
| `npm run build:server` | Bundles `server.ts` into `dist/server.cjs` |
| `npm run build` | Runs `build:renderer`, `build:electron`, and `build:server` |
| `npm run start` | Runs the compiled Express production server (`node dist/server.cjs`) |
| `npm run test` | Runs all 22 Vitest test suites (165 tests) once |
| `npm run lint` | Runs TypeScript type checking (`tsc --noEmit`) |
| `npm run clean` | Removes the `dist/` build directory |
| `npm run win:icon` | Generates multi-size `resources/gallery.ico` from `snap/gui/gallery.png` |
| `npm run win:validate` | Validates Windows packaging configuration and ICO icon |
| `npm run build:win` | Builds Windows Squirrel installer + portable ZIP (skips Wine step if unavailable) |
| `npm run build:win:portable` | Packages unpacked portable Windows build (`out/Gallery-win32-<arch>/`) |
| `npm run snap:validate` | Validates Snapcraft YAML, desktop entry, PNG icon, launcher, and ASAR unpacking |
| `npm run build:snap` | Builds, validates, stages (`out/snap-stage/app`), and packs the Ubuntu `.snap` |
| `npm run package` / `forge:package` | Packages the desktop app via Electron Forge |
| `npm run make` / `forge:make` | Builds platform distributables via Electron Forge |
| `npm run publish` / `forge:publish` | Publishes packaged Electron Forge artifacts |
