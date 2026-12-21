# Gallery

A local-first **Electron** desktop media browser built with **Lit** Web Components, **Zustand** vanilla stores, **SQLite** (WAL mode), and **CSS Modules**. Designed for browsing, filtering, tagging, and inspecting local image collections with both native Electron desktop integration and a lightweight Express web preview runtime.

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
  - [Debugging Electron Main Process & Preload](#debugging-electron-main-process--preload)
  - [Debugging the Renderer (UI, Stores & Styles)](#debugging-the-renderer-ui-stores--styles)
  - [Debugging the Express Web Server & SQLite](#debugging-the-express-web-server--sqlite)
  - [Debugging Worker Threads](#debugging-worker-threads)
  - [Debugging Tests with Vitest](#debugging-tests-with-vitest)
- [Packaging and Distribution](#packaging-and-distribution)
- [Available Scripts](#available-scripts)

---

## Overview & Key Features

- **Dual Runtime Support**: Runs natively inside Electron (using `contextBridge` IPC and custom `media://` protocol handlers) or in any browser via the Express web adapter on port `3000`.
- **Explorer & Nested Folders**: Recursive directory tree with native folder picker (`dialog.showOpenDialog` in Electron, File System Access / `<input webkitdirectory>` in Web) and undoable folder removal.
- **Galleries, Tags & Favorites**: Persistent collections, custom per-image tag assignment/search, and quick views (`All Images`, `Starred Favorites`) backed by SQLite.
- **Multiple View Layouts & Filtering**: Grid, Masonry, and List views, format chips (`ALL`, `SVG`, `PNG`, `JPG`, `WEBP`), multi-tag filter search (`#tag`), filename/folder search (`Ctrl+F` / `Cmd+F`), and column/sort controls.
- **Inspector & Full-Window Lightbox**: Preview card, 90° rotation, horizontal/vertical flips, zoom (`50%–300%`), cover/contain fit toggle, and keyboard shortcuts (`ArrowLeft`, `ArrowRight`, `R`, `F`, `Escape`).
- **Dark & Light Themes**: Instant VS Code-inspired Dark and Light theme switching persisted to `localStorage`.

---

## Architecture

### Process & Folder Layout

```text
/
├── electron/
│   ├── main/
│   │   ├── index.ts                      # Single-instance lock, userData DB config, media:// protocol
│   │   ├── windowManager.ts              # Hardened BrowserWindow (sandboxed, contextIsolation: true)
│   │   ├── ipc/                          # Modular IPC handlers (channels, window, library, gallery, tag, favorite)
│   │   ├── services/
│   │   │   ├── fileScanner.ts            # Path-safe disk scanning, header dimension parsing, external import
│   │   │   └── imageWorkerHost.ts        # Worker thread host for non-blocking image metadata inspection
│   │   └── workers/
│   │       └── imageProcessor.worker.ts  # worker_threads worker for PNG IHDR / SVG viewBox parsing
│   └── preload/
│       └── index.ts                      # Typed contextBridge exposing window.electronAPI
├── src/
│   ├── shared/
│   │   ├── types/                        # Shared domain, IPC, and extensible state types
│   │   └── database/db.ts                # SQLite schema, WAL/FK pragmas, and transactional helpers
│   └── renderer/
│       ├── main.ts                       # Theme initialization & root AppShell bootstrap
│       ├── styles/                       # variables.css, global.css, themes/dark.css, themes/light.css
│       ├── components/                   # Reusable primitives (Icon, Button, TreeView)
│       ├── layouts/                      # AppShell layout container
│       ├── features/                     # Feature modules (title-bar, navigation, explorer, gallery, inspector, status-bar)
│       ├── services/                     # platformBridge (IPC/HTTP), imageSelector, themeService
│       └── stores/                       # Zustand vanilla stores + Lit StoreController
├── server.ts                             # Express web preview & API adapter sharing db.ts and fileScanner.ts
└── tests/                                # Vitest unit & integration test suites (Happy DOM + Supertest)
```

### CSS & Theming

- Uses pure CSS design tokens (`src/renderer/styles/variables.css`), theme palettes (`themes/dark.css`, `themes/light.css`), and co-located CSS Modules (`*.module.css`) compiled with `esbuild --loader:.module.css=local-css`.
- Zero CSS utility frameworks (`TailwindCSS` is not used).

### State Management & IPC

- **Zustand (`zustand/vanilla`)**: Split into `uiStore`, `libraryStore`, `galleryStore`, and `inspectorStore`, bound to Lit components through `StoreController` (`shallowEqual` slice memoization).
- **Platform Bridge (`src/renderer/services/bridge.ts`)**: Renderer components call `platformBridge`, which routes through `window.electronAPI` (Electron IPC) when running on desktop and falls back to `/api/*` (`fetch`) in web preview and tests.

---

## Prerequisites

- **Node.js**: `v18.0.0` or higher (Node 18 / 20+ supported)
- **npm**: Included with Node.js (or `bun` for dependency installation)
- *(Linux Electron builds/runs)*: Standard desktop runtime libraries (`libgtk-3`, `libnss3`, `libasound2`) required by Electron 28.

---

## Installation

1. Clone or download the repository.
2. Install dependencies:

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
- `NODE_ENV=test`: Uses an isolated test SQLite database (`gallery.test.db`) instead of the active workspace `gallery.db`.

---

## Running the Application

All bundles (`renderer`, `electron`, and `server`) are compiled with `esbuild`.

### Web Preview Mode (Express + Port 3000)

Builds the renderer + Electron artifacts and starts `server.ts` via `tsx` on port `3000`:

```bash
npm run dev
```

Open `http://localhost:3000` in your browser.

> **Note**: In web preview mode, window control buttons (`minimize`, `maximize`, `close`) hit `/api/window/*` and display a toast notification because native window chrome is managed by Electron in desktop mode.

### Electron Desktop Mode

Builds the renderer (`dist/renderer/*`), main process (`dist/electron/main/index.cjs`), preload script (`dist/electron/preload/index.cjs`), and worker (`dist/electron/main/workers/imageProcessor.worker.cjs`), then launches the native Electron window:

```bash
npm run dev:electron
```

If you only changed renderer code and want to rebuild static assets without launching Electron immediately:

```bash
npm run build:renderer
```

### Production Build & Start

Compile all targets into `dist/`:

```bash
npm run build
```

Generated artifacts:
- `dist/renderer/bundle.js`, `dist/renderer/bundle.css`, `dist/renderer/index.html`, `dist/assets/images/*`
- `dist/electron/main/index.cjs`, `dist/electron/preload/index.cjs`, `dist/electron/main/workers/imageProcessor.worker.cjs`
- `dist/server.cjs`

Start the compiled Express production server (`node dist/server.cjs` on port `3000`):

```bash
npm run start
```

---

## Testing & Type Checking

Run the full Vitest suite (component tests in Happy DOM, Zustand store/selector tests, FileScanner security tests, Bridge tests, and Express API tests):

```bash
npm test
```

Run Vitest in watch mode while developing:

```bash
npx vitest
```

Run TypeScript static type checking (`tsc --noEmit`):

```bash
npm run lint
```

---

## Debugging Guide

### Debugging Electron Main Process & Preload

1. Build the Electron main & preload bundles (sourcemaps `.cjs.map` are emitted automatically):
   ```bash
   npm run build:electron && npm run build:renderer
   ```
2. Launch Electron with Node's inspector enabled on the main process:
   ```bash
   npx electron --inspect=9229 .
   # Or pause on first line of main/index.cjs:
   npx electron --inspect-brk=9229 .
   ```
3. Attach your debugger:
   - **Chrome / Edge**: Open `chrome://inspect`, click **Configure...**, ensure `localhost:9229` is listed, and select the Electron target.
   - **VS Code**: Use an `Attach` Node launch configuration on port `9229` with `"sourceMaps": true`.
4. **Common Main/Preload Issues**:
   - **Preload errors or missing `window.electronAPI`**: Verify `dist/electron/preload/index.cjs` exists and check `resolvePreloadPath()` in `electron/main/windowManager.ts`.
   - **Broken `media://` images**: Ensure paths reside inside `src/assets/images` (`media://local/...`) or were returned cleanly by the native directory dialog (`media://external/...`). Path traversal attempts (`../`, NUL bytes) intentionally return `404` / throw `Access denied`.

### Debugging the Renderer (UI, Stores & Styles)

- **Inside Electron**:
  - Focus the window and press `Ctrl+Shift+I` (Linux/Windows) or `Cmd+Option+I` (macOS), or temporarily add `mainWindow.webContents.openDevTools({ mode: 'detach' });` inside `electron/main/windowManager.ts`.
  - Sourcemaps (`bundle.js.map` and `bundle.css.map`) map minified code directly back to `src/renderer/**/*.ts` and `*.module.css`.
- **Inside Browser (`npm run dev`)**:
  - Open `http://localhost:3000` and use standard browser DevTools. Note that `npm run dev` compiles the renderer once at startup—re-run `npm run build:renderer` (or use `npx esbuild ... --watch`) if iterating on UI files without restarting the server.
- **Inspecting Zustand Store State Live**:
  - Check `document.documentElement.getAttribute('data-theme')` for theme state (`dark` / `light`).
  - Confirm `window.electronAPI` is defined in Electron and `undefined` in browser preview via DevTools Console.

### Debugging the Express Web Server & SQLite

- Run the backend with Node inspector attached:
  ```bash
  npx tsx --inspect server.ts
  ```
- **SQLite Database Locations**:
  - **Web Preview / Development**: `./gallery.db` (plus `-wal` and `-shm` files in project root).
  - **Test Suite (`NODE_ENV=test`)**: `./gallery.test.db`.
  - **Electron Desktop**: `<app.getPath('userData')>/gallery.db` (e.g., `~/.config/gallery/gallery.db` or `~/snap/gallery/common/gallery.db` on Linux, `~/Library/Application Support/gallery/gallery.db` on macOS, `%APPDATA%/gallery/gallery.db` on Windows). Existing `hello-world-electron` data is copied non-destructively on first launch.
- **Resetting Database State**:
  - In Web Preview / API mode, `POST http://localhost:3000/api/reset-db` clears tables cleanly.
  - Or delete `gallery.db*` while the app is stopped; `src/shared/database/db.ts` recreates tables automatically on next startup (`CREATE TABLE IF NOT EXISTS ...`).

### Debugging Worker Threads

- Background image header inspection runs via `electron/main/services/imageWorkerHost.ts` -> `dist/electron/main/workers/imageProcessor.worker.cjs`.
- Always rebuild Electron artifacts (`npm run build:electron`) after changing `imageProcessor.worker.ts`, and note that packaged builds unpack workers outside `app.asar` via `asar.unpack: '{dist/assets/**,dist/electron/main/workers/**}'` in `forge.config.cjs`.

### Debugging Tests with Vitest

- Run a single test file while iterating:
  ```bash
  npx vitest run tests/stores.test.ts
  npx vitest run tests/file-scanner.test.ts
  ```
- Debug a test with Node inspector:
  ```bash
  npx vitest --inspect-brk --pool=forks --poolOptions.forks.singleFork tests/image-inspector.test.ts
  ```
- Keep in mind that `platformBridge` falls back to `http://localhost:3000/api/*` when `window.electronAPI` is undefined; component unit tests should mock `global.fetch` so they remain isolated from any running dev server on port `3000`.

---

## Packaging and Distribution

This repository uses **Electron Forge** (`forge.config.cjs`).

> **Important**: Always run `npm run build` before packaging so `dist/renderer/`, `dist/electron/`, `dist/assets/`, and `dist/server.cjs` are up to date.

1. **Package unpacked desktop build**:
   ```bash
   npm run build && npm run package
   ```
2. **Create platform distributables** (`.zip` for macOS/Linux/Windows and `.deb` for Debian/Ubuntu):
   ```bash
   npm run build && npm run make
   ```
3. **Publish release artifacts**:
   ```bash
   npm run publish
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
| `npm run test` | Runs all 9 Vitest test suites once |
| `npm run lint` | Runs TypeScript type checking (`tsc --noEmit`) |
| `npm run clean` | Removes the `dist/` build directory |
| `npm run package` / `forge:package` | Packages the desktop app via Electron Forge |
| `npm run make` / `forge:make` | Builds `.zip` / `.deb` distributables via Electron Forge |
| `npm run publish` / `forge:publish` | Publishes packaged Electron Forge artifacts |
