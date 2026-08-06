# Application Features & Technical Architecture Documentation

This document provides a comprehensive overview of the features, user interface components, data flow, and underlying system architecture of the **Clean Local Image Browser**.

---

## 1. Application Overview

The **Clean Local Image Browser** is a fast, responsive, Electron-inspired desktop & web media browser. Designed with modern desktop UI paradigms (similar to VS Code and specialized digital asset managers), it enables users to browse local image folders, inspect detailed EXIF and file metadata, organize assets into custom galleries, filter by format/aspect ratio, and view full-screen slideshows.

---

## 2. Key Features

### 📁 Directory & Local File Browsing
- **Native Server-Side Filesystem Scanner**: Built-in Express backend scans local folders recursively, parsing file details, formats, dimensions, and generated color palettes natively in Node.js.
- **HTML5 Drag-and-Drop / Directory Picker**: Drag any folder directly onto the canvas or use the native directory picker (`webkitdirectory`) for browser-side local folder imports.
- **Subfolder Categorization**: Automatic detection and grouping of image files into subfolders with real-time item counter badges.

### 🖼️ Gallery Views & Layout Modes
- **Standard Grid View**: Configurable grid columns (1 to 4 density settings) with responsive cards, dimension overlays, and format tags.
- **Masonry Layout**: Staggered layout optimized for mixed aspect ratios (portrait, landscape, square).
- **Detailed List View**: Tabular view displaying filename, folder, file size, dimensions, format, and last modified date.
- **Dynamic Sorting**: Sort images by Name (A-Z, Z-A), File Size, Date Modified, Aspect Ratio, or Resolution.

### 🔍 Advanced Search & Multi-Criteria Filtering
- **Real-Time Instant Search**: Filter images instantly by filename, folder name, or associated tags via `Ctrl+F` or top search bar.
- **Format Filter**: Toggle view by specific file extension (e.g., SVG, PNG, JPG, WEBP, GIF, AVIF).
- **Aspect Ratio Filter**: Filter by aspect ratio categories (16:9 Landscape, 4:3, 1:1 Square, 9:16 Portrait, etc.).
- **Dimension Slider**: Minimum resolution width threshold slider (e.g., show images wider than 1920px).
- **Favorites Filter**: One-click toggle to view starred/favorited images across all folders.

### 🏷️ Custom Collections & Tag Management
- **Custom User Galleries**: Create, rename, and delete custom image collections (e.g., "Featured Highlights", "Portfolio Showcase").
- **Multi-Gallery Assignment**: Assign images to one or multiple galleries simultaneously.
- **Interactive Tag Cloud**: Filter images by custom tags (#cyberpunk, #nature, #landscape, #minimal, etc.).

### 🔬 Inspector Panel & EXIF Inspection
- **High-Res Quick Preview**: Instant preview box with direct Lightbox trigger.
- **File & Image Metrics**: Displays dimensions, aspect ratio label, calculated aspect ratio value, file size, format, folder location, and ISO modified date.
- **Camera EXIF Metadata**: Simulates/displays camera specs including Camera Model, Lens model, ISO speed, Aperture (f-number), Shutter speed, Focal length, Flash state, and GPS coordinates.
- **Color Palette Extraction**: Sampled dominant color swatches generated for each image.
- **Annotations & Notes**: Editable notes text field for custom image descriptions and annotations.

### 🖥️ Lightbox & Fullscreen Slideshow
- **Interactive Lightbox Modal**: High-resolution viewer with zoom-in/out, image panning, 90° rotation, and fullscreen mode.
- **Keyboard Controls**: Navigate with Arrow keys (`Left`/`Right`), exit with `Escape`, and toggle slideshow with `Spacebar`.
- **Automated Slideshow Engine**: Play/Pause slideshow mode with configurable interval timing (1 to 10 seconds per slide).
- **Overlay Details**: Toggle metadata overlay inside the full-screen view.

### ⚡ Batch Operations
- **Multi-Selection**: Select individual items or batch select all visible images.
- **Batch Favoriting**: Star or unstar multiple selected items at once.
- **Batch Gallery Export**: Add all selected items to any custom gallery in one click.
- **Metadata Export**: Export metadata of selected items as CSV or JSON files.

### 🎨 Theme & Layout Controls
- **Dark / Light Mode**: Seamless dark and light visual themes with persistent document root class handling.
- **Collapsible Sidebars**: Toggle left folder sidebar and right inspector panel for maximum viewing area.
- **Bottom Status Bar**: Displays filesystem ready state, total item count, filtered count, total batch size, and slider for grid zoom level.

### 🎨 Standalone Static HTML Mockup
- **Pure Static Export (`/design`)**: A completely standalone static mockup in `/design/index.html` with compiled Tailwind styles (`/design/style.css`) and images (`/design/images`), requiring zero JavaScript or server runtime.

---

## 3. System Architecture & Codebase Structure

The application is structured as a full-stack React + Express desktop-class web app with a modular component architecture.

```
/
├── server.ts                  # Node.js Express server with native recursive scanner & Vite middleware
├── index.html                 # HTML application entry point
├── metadata.json              # Applet configuration & metadata
├── package.json               # Dependencies and build scripts
├── vite.config.ts             # Vite configuration with aliases and HMR handling
├── tailwind.config.js         # Tailwind CSS configuration including /design folder pathing
├── postcss.config.js          # PostCSS configuration
├── forge.config.cjs           # Electron Forge configuration for desktop bundling
├── /public/
│   └── sample_images/         # Categorized sample assets (Abstract, Animals, Architecture, etc.)
├── /design/                   # Standalone pure HTML/CSS UI mockup
│   ├── index.html             # Standalone static HTML markup
│   ├── style.css              # Compiled standalone Tailwind stylesheet
│   └── images/                # Standalone sample image assets
└── /src/
    ├── main.tsx               # React application entry point
    ├── App.tsx                # Central state orchestrator and main layout view
    ├── index.css              # Global CSS & Tailwind imports
    ├── types.ts               # Global TypeScript definitions and interfaces
    └── /components/           # Modular React UI components
        ├── TitleBar.tsx       # Top window title bar, search, view modes, and theme toggle
        ├── FolderTree.tsx     # Left sidebar folder tree, quick views, and galleries
        ├── GalleryView.tsx    # Central media grid, masonry layout, and list view
        ├── InspectorPanel.tsx # Right sidebar metadata & camera EXIF inspection panel
        ├── LightboxModal.tsx  # Fullscreen image viewer and slideshow modal
        ├── BatchToolBar.tsx   # Floating multi-select action toolbar
        ├── FilterBar.tsx      # Expandable refine filters panel
        └── StatusBar.tsx      # Bottom status bar with file metrics and grid scaler
```

---

## 4. Architectural Details of Key Code Components

### 1. Backend Server (`server.ts`)
- **Technology**: Node.js, Express, TypeScript.
- **Functionality**:
  - Direct native execution using `tsx` in development and bundled CommonJS via `esbuild` in production (`dist/server.cjs`).
  - **Native Recursive Filesystem Scanning**: `scanDirRecursive()` traverses specified local directories, identifying supported image extensions (`.jpg`, `.png`, `.webp`, `.gif`, `.svg`, `.bmp`, `.avif`).
  - **Image Analysis**: Reads image headers for dimensions (e.g., SVG `viewBox` parsing and PNG chunk header inspection), formats file sizes, generates color palettes, and attaches camera EXIF metadata structures.
  - **REST Endpoints**:
    - `GET /api/images?folder=<path>`: Returns scanned array of `ImageItem` objects.
    - `GET /api/directories?path=<path>`: Returns folder tree directories.
  - **Vite Integration**: Operates as Express middleware in development and serves pre-built static assets in production mode.

### 2. Central State Orchestrator (`src/App.tsx`)
- **Technology**: React 18, Hooks (`useState`, `useEffect`, `useMemo`).
- **Responsibilities**:
  - Holds primary state: `allImages`, `selectedFolder`, `selectedImageIds`, `inspectedImage`, `lightboxImageId`, `galleries`, `filterState`, `sortField`, `sortOrder`, `viewMode`, `darkMode`, `gridSize`.
  - **Filter Engine**: `useMemo` pipeline computes active images based on folder selection, search query string, extension filter, aspect ratio filter, tag filter, minimum width threshold, and favorites state.
  - **Local Directory Importer**: `handleLocalFolderScan()` parses HTML5 `FileList` objects from folder upload or drag-and-drop events into application `ImageItem` format.
  - **Gallery CRUD Handler**: Manages gallery creation, deletion, and item toggling.

### 3. Data Types (`src/types.ts`)
Defines strict TypeScript interfaces for key models:
- **`ImageItem`**: Represents a single media asset including `id`, `name`, `path`, `url`, `folder`, `size`, `width`, `height`, `aspectRatio`, `exif`, `palette`, `tags`, and `favorite` state.
- **`ExifData`**: Camera hardware details (`camera`, `lens`, `iso`, `aperture`, `shutterSpeed`, `focalLength`, `gps`).
- **`FilterState`**: Object capturing current multi-criteria filter settings.
- **`Gallery`**: Collection interface containing `id`, `name`, `imageIds`, and `createdAt`.

### 4. UI Components (`src/components/`)
- **`TitleBar.tsx`**: Window header with VS Code style title, instant search field, theme toggles, slideshow launcher, view mode buttons, and window controls.
- **`FolderTree.tsx`**: Navigation sidebar rendering Quick Views ("All Images", "Favorites"), folder tree hierarchy with item counters, Custom Gallery manager, and Tag clouds.
- **`GalleryView.tsx`**: Main display canvas supporting standard grid, masonry, and detailed list layouts, with selection checkmarks, favorite toggles, and double-click handlers.
- **`InspectorPanel.tsx`**: Sidebar displaying preview image, raw file properties, calculated aspect ratio, mock EXIF camera details, dominant color palette swatches, and editable note textareas.
- **`LightboxModal.tsx`**: Modal layer offering 1:1 zoom, rotation, panning, slide transitions, and slideshow timers.
- **`BatchToolBar.tsx`**: Multi-select action overlay offering batch favoriting, batch gallery assignment, and metadata CSV/JSON export.
- **`FilterBar.tsx`**: Expandable top bar for fine-tuning extensions, minimum resolution widths, and aspect ratios.
- **`StatusBar.tsx`**: Footer status bar showing item totals, filtered counts, combined filesize, grid scaling slider, and connection state.

---

## 5. Build and Deployment Pipeline

- **Development**: Started via `npm run dev` (`tsx server.ts`), launching Express server on port `3000` with Vite middleware.
- **Production Build**: Executed via `npm run build` (`vite build && esbuild server.ts --bundle --platform=node --format=cjs --packages=external --sourcemap --outfile=dist/server.cjs`).
- **Production Execution**: Started via `npm start` (`node dist/server.cjs`), running a optimized, self-contained Express server serving static assets from `/dist`.
- **Desktop Bundling**: Configured via `forge.config.cjs` for packaging as a standalone Electron desktop application.
