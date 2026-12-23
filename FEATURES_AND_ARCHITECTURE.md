# Application Features & Technical Architecture Documentation

This document describes the features, UI modules, data flow, persistence model, and packaging architecture of **Gallery** (`gallery`).

---

## 1. Application Overview

**Gallery** is a local-first desktop image browser built with **Electron 28**, **Lit** Web Components, **Zustand** vanilla stores, **SQLite** (WAL mode), **Sharp**, **Chokidar 6**, and pure **CSS Modules**. It runs natively as a frameless desktop application on **Windows** and **Linux (Ubuntu Snap)**, and provides an **Express** web adapter (`server.ts`) sharing the same backend services and SQLite layer.

---

## 2. Key Features

### Directory Tree & Filesystem Synchronization
- **Ordered Explorer**: Sidebar sections appear in order: **Quick Views**, **Folders**, and **Galleries**. Resizable and collapsible via drag handle.
- **Canonical Folder Ownership**: Each registered folder and nested subfolder is tracked by canonical path and stable ID. Directories with identical basenames at different paths remain isolated, and child directory images never leak into parent folder views.
- **Clean Empty Start**: No pre-seeded `gallery.db`, no default galleries, and no bundled sample image directories. `gallery.db` is created empty on first load.
- **Expand Affordance**: Folder expand chevrons render only when a folder contains subfolders.
- **Real-Time Watching & Reconciliation**: `fileSystemSyncService.ts` watches registered directories with **Chokidar 6** (loaded via native dynamic `import()` so Electron 28 CJS bundles avoid `ERR_REQUIRE_ESM`), suppresses self-triggered events during in-app file operations, preserves image identity/tags/favorites across renames, and reconciles offline additions/modifications/deletions on startup.
- **Permission Safety**: Under strict Snap confinement (`EACCES`/`EPERM`), unreadable directories never trigger false SQLite deletions and display actionable `snap connect` guidance.

### Virtualized Grid & Persistent Thumbnail Pipeline
- **Layouts & Controls**: Grid, Masonry, and List layouts, format filters (`ALL`, `SVG`, `PNG`, `JPG`, `WEBP`), multi-tag `#tag` search, filename/folder search (`Ctrl+F` / `Cmd+F`), sort controls, and column density controls. Header displays `Showing X items`.
- **Persistent WebP Cache**: `thumbnailCacheService.ts` and `thumbnailTaskQueue.ts` generate WebP thumbnails asynchronously via `sharp`, store them on disk (`thumb-cache/`), and track status in SQLite.
- **Reverse-Scroll Stability**: `thumbnailMemoryCache.ts` keeps previously loaded thumbnails ready in memory so scrolling upward restores images immediately without blank placeholders or repeated decoding.
- **Configurable Grid Overlays**: Settings modal toggles per-item image overlays directly over thumbnails (**Size**, **Picture name**, **Folder**, **Tags**), all disabled by default.

### Multi-Selection & Safe File Operations
- **Selection Model** (`selectionStore.ts`): Click, `Ctrl/Cmd+Click`, `Shift+Click` range (in deterministic displayed order), `Ctrl/Cmd+A` (full collection), `Escape` clear, and `Delete` trigger. Keyboard shortcuts are ignored inside text inputs, selects, `contentEditable` elements, modals, and Full Page View.
- **Contextual Toolbar**: Displays selected item count alongside **Copy**, **Delete**, and **Clear** actions.
- **Trash-First Delete**: Uses an in-app confirmation modal (`FileOpsDialog`) and prefers the OS Trash (`shell.trashItem`). Never silently falls back to permanent deletion—explicit permanent confirmation is required if Trash is unavailable. Updates SQLite, thumbnail cache, folder counts, and selection strictly for succeeded items.
- **Atomic Copy**: Supports destination picking, validation, conflict handling (`ask`, `skip`, `replace`, `keep-both` with unique name, `cancel`, and Apply to all), cancellation via `operationId`, temporary file + rename atomicity, and automatic indexing when copying into a registered folder without eager thumbnail generation.

### Galleries, Tags & Favorites
- **Custom Galleries**: Create, rename, and delete user-defined collections backed by SQLite. Gallery counts reflect authoritative `COUNT(DISTINCT image_id)` values from `gallery_image`, update immediately in the UI, and wait for pending gallery creation persistence before adding relations to eliminate race conditions.
- **Tags & Favorites**: Per-image tags and favorites persist in SQLite and stay synchronized across the Explorer, Grid, Details panel, and Full Page viewer.

### Details Panel & Real Format Detection
- **Resizable & Dockable**: Renamed to **Details**, supporting resize and collapse/docking alongside the Explorer.
- **Minimal Preview Controls**: Hosts Full Page View and Favorite toggle icons inside the preview area (without the removed rotate, fit-toggle, duplicate Full Page button, or filename caption below the preview).
- **Real Format Detection**: Detects the actual file format (`JPEG`, `PNG`, `WebP`, `GIF`, `BMP`, `TIFF`, `AVIF`, `SVG`, `HEIF`, or `Unknown`) via magic bytes with header-only `sharp.metadata()` fallback rather than trusting the file extension.

### Full Page Viewer (`LightboxModal.ts`)
- **Open & Navigate**: Opened via double-click on a grid card or the preview icon. Supports zoom, click-drag panning when zoomed beyond viewport bounds, `ArrowLeft` / `ArrowRight` navigation, and `Escape` close.
- **In-Viewer Actions**: Favorite/Unfavorite toggle, Delete current image (Trash-first confirmation with auto-advance or close if empty), and **Save As** (destination picker, filename, dynamically probed `sharp.format` targets plus lossless original copy, quality slider for lossy formats, alpha/animation/lossy warnings, overwrite protection, and atomic temp-file write + validation + rename).

### Frameless Title Bar & Theming
- **Window Drag Regions**: `.titlebar`, `.leftSpacer`, and `.rightGroup` use `-webkit-app-region: drag`, allowing window movement from empty areas on both sides of the search bar, while `.centerSearch` and `.controls` stay `no-drag`.
- **Dark / Light Mode**: CSS custom properties (`variables.css`, `themes/dark.css`, `themes/light.css`) persisted in `localStorage`.

---

## 3. Codebase Structure

```text
/
├── electron/
│   ├── main/
│   │   ├── index.ts                      # App lifecycle, Squirrel handling, legacy migration, media:// handler
│   │   ├── windowManager.ts              # Sandboxed frameless BrowserWindow & icon resolution (.ico/.png)
│   │   ├── ipc/                          # Typed IPC handlers (window, library, gallery, tag, favorite, fileOps)
│   │   ├── services/                     # File ops, scanner, Chokidar sync, registry, index, thumbnails, snap env
│   │   └── workers/imageProcessor.worker.ts
│   └── preload/index.ts                  # contextBridge exposing window.electronAPI
├── resources/gallery.ico                 # Multi-size Windows icon (16, 32, 48, 64, 256 px)
├── scripts/                              # build-snap.sh, validate-snap.mjs, build-windows.mjs, validate-windows.mjs, generate-win-icon.mjs
├── snap/                                 # Snapcraft YAML, desktop entry, PNG icon, launcher wrapper
├── src/
│   ├── shared/
│   │   ├── database/                     # db.ts, migrations.ts, repairImageOwnership.ts
│   │   ├── types/                        # domain.ts, ipc.ts
│   │   └── utils/                        # pathUtils.ts
│   └── renderer/
│       ├── components/                   # Button, FileOpsDialog, Icon, TreeView
│       ├── features/                     # title-bar, navigation, explorer, gallery, inspector, settings, status-bar
│       ├── layouts/                      # AppShell
│       ├── services/                     # bridge.ts, imageSelector.ts, themeService.ts, thumbnailMemoryCache.ts
│       ├── stores/                       # uiStore, libraryStore, galleryStore, inspectorStore, selectionStore, storeController
│       └── styles/                       # variables.css, global.css, themes/
├── server.ts                             # Express web adapter exposing /api/* and static dist/renderer
├── forge.config.cjs                      # Electron Forge config (ZIP, Squirrel.Windows, DEB, ASAR unpack rules)
└── tests/                                # 22 Vitest unit & integration test suites (165 tests)
```

---

## 4. Data & Persistence Model

### SQLite Schema (`src/shared/database/db.ts` & `migrations.ts`)
- **`folders`**: Registered roots, display name, canonical path, counts, expanded state, serialized subfolder tree.
- **`images`**: Indexed file metadata (`id`, `name`, `relative_path`, `absolute_path`, `folder_id`, `subfolder_name`, `extension`, `size_bytes`, `mtime_ms`, `width`, `height`, `dimensions`, `format`, `indexing_status`). Unique index on `absolute_path` prevents duplicate rows.
- **`thumbnails`**: Persistent cache tracking (`image_id`, `variant`, `cache_path`, `status`, source size/mtime, dimensions, `last_accessed_at`).
- **`galleries` & `gallery_image`**: User-created collections and many-to-many relations. Initial state is empty (`[]`).
- **`tags` & `image_tags`**: User-defined tags and many-to-many image relations.
- **`favorites`**: Starred image records.
- **`schema_migrations`**: Idempotent non-destructive schema migration history.

### Platform Data Paths
- **Web Preview / Dev**: `./gallery.db` (`-wal`, `-shm`) created automatically on first load if missing.
- **Electron Desktop**: `<userData>/gallery.db`, `<userData>/thumb-cache/`, and `<userData>/images/` (on Linux Snap, stored under `SNAP_USER_COMMON` at `~/snap/gallery/common/`). Legacy `hello-world-electron` data is copied non-destructively on first launch.

---

## 5. Build & Packaging Pipeline

- **Compile (`npm run build`)**: `esbuild` outputs renderer (`dist/renderer/`), Electron main/preload/worker (`dist/electron/`), and Express server (`dist/server.cjs`).
- **Windows (`npm run build:win` / `build:win:portable`)**: Electron Forge packages the app using `resources/gallery.ico`, unpacks `.node`/`.dll` native modules (`sqlite3`, `sharp`, `@img`), and builds Squirrel.Windows (`GallerySetup.exe`) and portable `.zip` artifacts on Windows (or with Wine/Mono). `electron/main/index.ts` handles Squirrel install/update/uninstall CLI flags.
- **Ubuntu Snap (`npm run build:snap`)**: Electron Forge packages Linux output to `out/Gallery-linux-<arch>`, stages to `out/snap-stage/app`, validates strict confinement assets via `scripts/validate-snap.mjs`, and invokes `snapcraft pack`.
- **Automated Verification**: `npm test` (22 suites, 165 tests) and `npm run lint` (`tsc --noEmit`).
