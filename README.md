# Local Image Browser

An Electron-inspired local folder image browser with folder navigation, grid/masonry views, EXIF metadata inspection, multi-select, and slideshow features.

---

## Table of Contents

- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Environment Variables](#environment-variables)
- [Running the Application](#running-the-application)
- [Building for Production](#building-for-production)
- [Packaging and Distribution](#packaging-and-distribution)
- [Available Scripts](#available-scripts)

---

## Prerequisites

- **Node.js**: `v18.0.0` or higher (compatible with Node 18, 20, etc.)
- **npm** or **bun**: Package manager for dependency resolution

---

## Installation

1. Clone or download the repository.
2. Install dependencies:

```bash
npm install
```

---

## Environment Variables

Copy `.env.example` to `.env` to configure local environment variables if necessary:

```bash
cp .env.example .env
```

Key environment variables:
- `GEMINI_API_KEY`: API key for Gemini AI features (server-side proxy).
- `APP_URL`: The hosted or local server base URL.

---

## Running the Application

### Development Mode

Start the local development server (Express + Vite with hot module support):

```bash
npm run dev
```

The application will be accessible at `http://localhost:3000`.

---

## Building for Production

To build the client assets with Vite and bundle the Express backend with `esbuild`:

```bash
npm run build
```

This generates:
- Frontend assets in `dist/`
- Server distribution file in `dist/server.cjs`

### Running the Production Server

Start the compiled CommonJS server:

```bash
npm run start
```

---

## Packaging and Distribution

This repository includes Electron Forge configuration for packaging desktop applications.

> **Note**: Always run `npm run build` prior to packaging so `dist/server.cjs` is compiled and available for Electron Forge.

### 1. Package the Application

To package the application into a distribution directory:

```bash
npm run package
```

### 2. Make Distributables

To generate platform-specific installers or zips (e.g., zip files via `@electron-forge/maker-zip`):

```bash
npm run make
```

### 3. Publish Distributables

To publish generated artifacts to release targets:

```bash
npm run publish
```

---

## Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Starts the Express server with Vite in development mode on port 3000 |
| `npm run build` | Builds the Vite frontend and bundles `server.ts` into `dist/server.cjs` |
| `npm run start` | Runs the compiled production server (`node dist/server.cjs`) |
| `npm run preview` | Runs Vite preview for testing static assets |
| `npm run clean` | Cleans up the `dist` directory |
| `npm run lint` | Runs TypeScript type checking (`tsc --noEmit`) |
| `npm run package` or `npm run forge:package` | Packages the application using Electron Forge |
| `npm run make` or `npm run forge:make` | Generates distribution installers/archives using Electron Forge |
| `npm run publish` or `npm run forge:publish` | Publishes packaged applications via Electron Forge |
