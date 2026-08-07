import express from "express";
import path from "path";
import fs from "fs";
import { getAllFolders, saveAllFolders, deleteFolderById } from "./src/db.js";

export const app = express();
const PORT = 3000;

const currentDir = typeof __dirname !== "undefined"
  ? __dirname
  : process.cwd();

function getStaticPaths(): string {
  const candidates = [
    path.join(currentDir, "dist"),
    currentDir,
    path.join(process.cwd(), "dist"),
    process.cwd(),
    path.dirname(currentDir),
  ];

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "index.html"))) {
      return dir;
    }
  }
  return currentDir;
}

const staticDir = getStaticPaths();

app.use(express.json());

// Serve static files from resolved staticDir and process.cwd()
app.use(express.static(staticDir));
app.use(express.static(process.cwd()));
app.use("/images", express.static(path.join(process.cwd(), "src", "assets", "images")));
app.use("/images", express.static(path.join(process.cwd(), "dist", "assets", "images")));

// API health endpoint
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", app: "Gallery Electron App" });
});

// Folders persistence API endpoints (SQLite)
app.get("/api/folders", async (req, res) => {
  try {
    const folders = await getAllFolders();
    res.json({ success: true, folders });
  } catch (err: any) {
    console.error("Failed to get folders from SQLite:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/folders", async (req, res) => {
  try {
    const { folders } = req.body;
    if (Array.isArray(folders)) {
      await saveAllFolders(folders);
      res.json({ success: true, folders });
    } else {
      res.status(400).json({ success: false, error: "Invalid folders array" });
    }
  } catch (err: any) {
    console.error("Failed to save folders to SQLite:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete("/api/folders/:id", async (req, res) => {
  try {
    const folders = await deleteFolderById(req.params.id);
    res.json({ success: true, folders });
  } catch (err: any) {
    console.error("Failed to delete folder from SQLite:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Images scanning API endpoint (Disk reader)
const SUPPORTED_EXTS = new Set([".svg", ".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif"]);

function scanImagesFromDisk(targetFolder?: string, targetSubfolder?: string) {
  const baseDir = path.join(process.cwd(), "src", "assets", "images");
  const results: any[] = [];

  if (!fs.existsSync(baseDir)) {
    fs.mkdirSync(baseDir, { recursive: true });
  }

  if (targetFolder) {
    const targetFolderDir = targetSubfolder
      ? path.join(baseDir, targetFolder, targetSubfolder)
      : path.join(baseDir, targetFolder);

    if (!fs.existsSync(targetFolderDir)) {
      fs.mkdirSync(targetFolderDir, { recursive: true });
    }
  }

  function walk(currentDir: string, relativePathParts: string[]) {
    if (!fs.existsSync(currentDir)) return;
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, [...relativePathParts, entry.name]);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (SUPPORTED_EXTS.has(ext)) {
          if (relativePathParts.length === 0 && (entry.name.includes("icon") || entry.name.includes("app_icon"))) {
            continue;
          }

          const folderName = relativePathParts[0] || "General";
          const subfolderName = relativePathParts[1] || undefined;
          const relativeUrlPath = ["images", ...relativePathParts, entry.name].join("/");
          const id = `img-${relativePathParts.join("-")}-${entry.name}`.replace(/[^a-zA-Z0-9-]/g, "_");

          results.push({
            id,
            name: entry.name,
            folderName,
            subfolderName,
            src: `/${relativeUrlPath}`,
            dimensions: ext === ".svg" ? "Vector SVG" : "1920×1080",
            format: ext.replace(".", "").toUpperCase(),
            isFavorite: false,
          });
        }
      }
    }
  }

  walk(baseDir, []);

  let filtered = results;
  if (targetFolder) {
    const tf = targetFolder.toLowerCase().trim();
    filtered = filtered.filter((img) => img.folderName.toLowerCase().trim() === tf);
  }
  if (targetSubfolder) {
    const tsf = targetSubfolder.toLowerCase().trim();
    filtered = filtered.filter((img) => img.subfolderName && img.subfolderName.toLowerCase().trim() === tsf);
  }

  return filtered;
}

app.get("/api/images", (req, res) => {
  try {
    const folder = req.query.folder ? String(req.query.folder) : undefined;
    const subfolder = req.query.subfolder ? String(req.query.subfolder) : undefined;
    const images = scanImagesFromDisk(folder, subfolder);
    res.json({ success: true, count: images.length, images });
  } catch (err: any) {
    console.error("Failed to read images from disk:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Window control API endpoints for Electron / Web
app.post("/api/window/minimize", async (req, res) => {
  if (process.versions.electron) {
    try {
      const { BrowserWindow } = await import("electron");
      const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
      if (win) {
        win.minimize();
        return res.json({ success: true, action: "minimize" });
      }
    } catch (err) {
      console.error("Minimize error:", err);
    }
  }
  return res.json({ success: true, action: "minimize", mode: "web" });
});

app.post("/api/window/maximize", async (req, res) => {
  if (process.versions.electron) {
    try {
      const { BrowserWindow } = await import("electron");
      const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
      if (win) {
        if (win.isMaximized()) {
          win.unmaximize();
        } else {
          win.maximize();
        }
        return res.json({ success: true, action: "maximize", isMaximized: win.isMaximized() });
      }
    } catch (err) {
      console.error("Maximize error:", err);
    }
  }
  return res.json({ success: true, action: "maximize", mode: "web" });
});

app.post("/api/window/close", async (req, res) => {
  if (process.versions.electron) {
    try {
      const { BrowserWindow } = await import("electron");
      const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
      if (win) {
        win.close();
        return res.json({ success: true, action: "close" });
      }
    } catch (err) {
      console.error("Close error:", err);
    }
  }
  return res.json({ success: true, action: "close", mode: "web" });
});

app.get("/api/window/status", async (req, res) => {
  let isMaximized = false;
  let isElectron = Boolean(process.versions.electron);
  if (isElectron) {
    try {
      const { BrowserWindow } = await import("electron");
      const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
      if (win) {
        isMaximized = win.isMaximized();
      }
    } catch (err) {
      console.error("Status error:", err);
    }
  }
  return res.json({ isElectron, isMaximized });
});

// Fallback to index.html with graceful checks
app.get("*", (req, res) => {
  const indexPath = path.join(staticDir, "index.html");
  if (fs.existsSync(indexPath)) {
    return res.sendFile(indexPath);
  }
  const rootIndex = path.join(process.cwd(), "index.html");
  if (fs.existsSync(rootIndex)) {
    return res.sendFile(rootIndex);
  }
  res.status(404).send("index.html not found");
});

async function startServer() {
  app.listen(PORT, "0.0.0.0", async () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);

    if (process.versions.electron) {
      try {
        const { app: electronApp, BrowserWindow, ipcMain } = await import("electron");

        const preloadPath = path.join(staticDir, "preload.cjs");

        const createWindow = () => {
          const mainWindow = new BrowserWindow({
            width: 1280,
            height: 800,
            minWidth: 800,
            minHeight: 600,
            title: "Gallery — Electron Application",
            frame: false, // frameless window for custom Electron title bar
            autoHideMenuBar: true,
            webPreferences: {
              nodeIntegration: false,
              contextIsolation: true,
              preload: fs.existsSync(preloadPath) ? preloadPath : undefined,
            },
          });

          mainWindow.loadURL(`http://localhost:${PORT}`);
        };

        ipcMain.on("window-minimize", (event) => {
          const win = BrowserWindow.fromWebContents(event.sender);
          win?.minimize();
        });

        ipcMain.on("window-maximize", (event) => {
          const win = BrowserWindow.fromWebContents(event.sender);
          if (win) {
            if (win.isMaximized()) {
              win.unmaximize();
            } else {
              win.maximize();
            }
          }
        });

        ipcMain.on("window-close", (event) => {
          const win = BrowserWindow.fromWebContents(event.sender);
          win?.close();
        });

        ipcMain.handle("window-is-maximized", (event) => {
          const win = BrowserWindow.fromWebContents(event.sender);
          return win?.isMaximized() ?? false;
        });

        if (electronApp.isReady()) {
          createWindow();
        } else {
          await electronApp.whenReady();
          createWindow();
        }

        electronApp.on("window-all-closed", () => {
          if (process.platform !== "darwin") {
            electronApp.quit();
          }
        });

        electronApp.on("activate", () => {
          if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
          }
        });
      } catch (err) {
        console.error("Failed to launch Electron window:", err);
      }
    }
  });
}

if (process.env.NODE_ENV !== "test") {
  startServer();
}

