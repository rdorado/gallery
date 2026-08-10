import express from "express";
import path from "path";
import fs from "fs";
import { getAllFolders, saveAllFolders, deleteFolderById, FolderItem, SubfolderItem, getAllGalleries, saveAllGalleries, deleteGalleryById, GalleryItemCategory, saveGalleryImageRelation, removeGalleryImageRelation, getGalleryImageRelations, saveImageTagRelation, getImageTags, removeImageTagRelation, getAllImageTagRelations, saveFavorite, getFavoriteImageIds, getAllFavorites, cleanDatabase } from "./src/db.js";

export const app = express();
const PORT = 3000;

const SUPPORTED_EXTS = new Set([".svg", ".jpg", ".jpeg", ".jfif", ".png", ".webp", ".gif", ".avif"]);

function scanFoldersFromDisk(): FolderItem[] {
  const baseDir = path.join(process.cwd(), "src", "assets", "images");
  if (!fs.existsSync(baseDir)) return [];

  const entries = fs.readdirSync(baseDir, { withFileTypes: true });
  const folders: FolderItem[] = [];

  for (const entry of entries) {
    if (entry.isDirectory()) {
      const folderName = entry.name;
      const folderDir = path.join(baseDir, folderName);
      
      const subResult = scanSubfoldersFromDisk(folderDir, folderName);

      folders.push({
        id: `f-${folderName}`.replace(/[^a-zA-Z0-9-]/g, "_"),
        name: folderName,
        path: `/local/${folderName}`,
        itemCount: subResult.totalCount,
        expanded: true,
        subfolders: subResult.subfolders,
      });
    }
  }

  return folders;
}

function scanSubfoldersFromDisk(currentDir: string, parentName: string): { subfolders: SubfolderItem[]; totalCount: number } {
  let totalCount = 0;
  const subfolders: SubfolderItem[] = [];

  if (!fs.existsSync(currentDir)) return { subfolders: [], totalCount: 0 };

  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (SUPPORTED_EXTS.has(ext)) {
        totalCount++;
      }
    } else if (entry.isDirectory()) {
      const childDir = path.join(currentDir, entry.name);
      const childRes = scanSubfoldersFromDisk(childDir, entry.name);
      totalCount += childRes.totalCount;

      subfolders.push({
        id: `sf-${parentName}-${entry.name}`.replace(/[^a-zA-Z0-9-]/g, "_"),
        name: entry.name,
        path: `/local/${parentName}/${entry.name}`,
        itemCount: childRes.totalCount,
        expanded: true,
        subfolders: childRes.subfolders.length > 0 ? childRes.subfolders : undefined,
      });
    }
  }

  return { subfolders, totalCount };
}

function mergeSubfolderTrees(existing: SubfolderItem[] = [], diskSubs: SubfolderItem[] = []): SubfolderItem[] {
  const map = new Map<string, SubfolderItem>();
  for (const sf of existing) {
    map.set(sf.name.toLowerCase().trim(), sf);
  }
  for (const dsf of diskSubs) {
    const key = dsf.name.toLowerCase().trim();
    const ex = map.get(key);
    if (!ex) {
      map.set(key, dsf);
    } else {
      ex.itemCount = Math.max(ex.itemCount || 0, dsf.itemCount || 0);
      if ((!ex.subfolders || ex.subfolders.length === 0) && dsf.subfolders && dsf.subfolders.length > 0) {
        ex.subfolders = dsf.subfolders;
      } else if (ex.subfolders && dsf.subfolders) {
        ex.subfolders = mergeSubfolderTrees(ex.subfolders, dsf.subfolders);
      }
    }
  }
  return Array.from(map.values());
}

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

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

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
let dbHasBeenInitialized = false;

app.get("/api/folders", async (req, res) => {
  try {
    let folders = await getAllFolders();
    if (!dbHasBeenInitialized && folders.length === 0) {
      dbHasBeenInitialized = true;
      const diskFolders = scanFoldersFromDisk();
      if (diskFolders.length > 0) {
        await saveAllFolders(diskFolders);
        folders = diskFolders;
      }
    }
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
      dbHasBeenInitialized = true;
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
    const dbFolders = await getAllFolders();
    const target = dbFolders.find((f) => f.id === req.params.id);
    if (target) {
      const baseDir = path.join(process.cwd(), "src", "assets", "images");
      const folderDir = path.join(baseDir, target.name);
      if (fs.existsSync(folderDir)) {
        fs.rmSync(folderDir, { recursive: true, force: true });
      }
    }
    const folders = await deleteFolderById(req.params.id);
    res.json({ success: true, folders });
  } catch (err: any) {
    console.error("Failed to delete folder from SQLite:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Galleries persistence API endpoints (SQLite)
app.get("/api/galleries", async (req, res) => {
  try {
    const galleries = await getAllGalleries();
    res.json({ success: true, galleries });
  } catch (err: any) {
    console.error("Failed to get galleries from SQLite:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/galleries", async (req, res) => {
  try {
    const { galleries } = req.body;
    if (Array.isArray(galleries)) {
      await saveAllGalleries(galleries);
      res.json({ success: true, galleries });
    } else {
      res.status(400).json({ success: false, error: "Invalid galleries array" });
    }
  } catch (err: any) {
    console.error("Failed to save galleries to SQLite:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete("/api/galleries/:id", async (req, res) => {
  try {
    const galleries = await deleteGalleryById(req.params.id);
    res.json({ success: true, galleries });
  } catch (err: any) {
    console.error("Failed to delete gallery from SQLite:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/gallery-image-relation", async (req, res) => {
  try {
    const { galleryName, image } = req.body;
    if (!galleryName || !image || !image.id || !image.name) {
      return res.status(400).json({ success: false, error: "galleryName and valid image object required" });
    }
    const relation = await saveGalleryImageRelation(galleryName, image);
    res.json({ success: true, relation });
  } catch (err: any) {
    console.error("Failed to save gallery image relation:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete("/api/gallery-image-relation", async (req, res) => {
  try {
    const { galleryName, imageId } = req.body;
    if (!galleryName || !imageId) {
      return res.status(400).json({ success: false, error: "galleryName and imageId required" });
    }
    await removeGalleryImageRelation(galleryName, imageId);
    res.json({ success: true });
  } catch (err: any) {
    console.error("Failed to remove gallery image relation:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/api/gallery-image-relations", async (req, res) => {
  try {
    const relations = await getGalleryImageRelations();
    res.json({ success: true, relations });
  } catch (err: any) {
    console.error("Failed to get gallery image relations:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/image-tags", async (req, res) => {
  try {
    const { tagName, image } = req.body;
    if (!tagName || !image || !image.id) {
      return res.status(400).json({ success: false, error: "Missing tagName or valid image object" });
    }
    const relation = await saveImageTagRelation(tagName, image);
    const tags = await getImageTags(image.id);
    res.json({ success: true, relation, tags });
  } catch (err: any) {
    console.error("Failed to save image tag relation:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/api/image-tags", async (req, res) => {
  try {
    const relations = await getAllImageTagRelations();
    res.json({ success: true, relations });
  } catch (err: any) {
    console.error("Failed to get image tag relations:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/api/image-tags/:imageId", async (req, res) => {
  try {
    const tags = await getImageTags(req.params.imageId);
    res.json({ success: true, tags });
  } catch (err: any) {
    console.error("Failed to get image tags:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/reset-db", async (req, res) => {
  try {
    await cleanDatabase();
    res.json({ success: true, message: "Database cleaned successfully" });
  } catch (err: any) {
    console.error("Failed to clean database:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete("/api/image-tags", async (req, res) => {
  try {
    const { tagName, imageId } = req.body;
    if (!tagName || !imageId) {
      return res.status(400).json({ success: false, error: "Missing tagName or imageId" });
    }
    await removeImageTagRelation(tagName, imageId);
    const tags = await getImageTags(imageId);
    res.json({ success: true, tags });
  } catch (err: any) {
    console.error("Failed to remove image tag relation:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Favorites persistence API endpoints (SQLite)
app.get("/api/favorites", async (req, res) => {
  try {
    const { ids, names } = await getFavoriteImageIds();
    const favorites = await getAllFavorites();
    res.json({
      success: true,
      favoriteIds: Array.from(ids),
      favoriteNames: Array.from(names),
      favorites,
    });
  } catch (err: any) {
    console.error("Failed to get favorites from SQLite:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/favorites", async (req, res) => {
  try {
    const { imageId, isFavorite, imageName, relativePath, folderId } = req.body;
    if (!imageId) {
      return res.status(400).json({ success: false, error: "imageId is required" });
    }
    await saveFavorite(imageId, Boolean(isFavorite), imageName, relativePath, folderId);
    const { ids, names } = await getFavoriteImageIds();
    res.json({
      success: true,
      imageId,
      isFavorite: Boolean(isFavorite),
      favoriteIds: Array.from(ids),
      favoriteNames: Array.from(names),
    });
  } catch (err: any) {
    console.error("Failed to update favorite in SQLite:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Images scanning API endpoint (Disk reader with DB state)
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
          const subfolderName = relativePathParts.length > 1 ? relativePathParts.slice(1).join("/") : undefined;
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
    if (targetSubfolder) {
      const tsf = targetSubfolder.toLowerCase().trim();
      filtered = filtered.filter((img) => img.subfolderName && img.subfolderName.toLowerCase().trim() === tsf);
    } else {
      filtered = filtered.filter((img) => !img.subfolderName);
    }
  }

  return filtered;
}

app.get("/api/images", async (req, res) => {
  try {
    const folder = req.query.folder ? String(req.query.folder) : undefined;
    const subfolder = req.query.subfolder ? String(req.query.subfolder) : undefined;
    const images = scanImagesFromDisk(folder, subfolder);

    // Attach persistent favorite state from SQLite database
    const { ids, names } = await getFavoriteImageIds();
    for (const img of images) {
      img.isFavorite = ids.has(img.id) || names.has(img.name);
    }

    res.json({ success: true, count: images.length, images });
  } catch (err: any) {
    console.error("Failed to read images from disk:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/upload-images", (req, res) => {
  try {
    const { folder, subfolder, files } = req.body;
    if (!Array.isArray(files) || files.length === 0) {
      return res.status(400).json({ success: false, error: "No files provided" });
    }

    const baseDir = path.join(process.cwd(), "src", "assets", "images");
    const distBaseDir = path.join(process.cwd(), "dist", "assets", "images");
    const targetFolder = folder || "General";
    const uploadedImages: any[] = [];

    for (const file of files) {
      if (!file.name || !file.data) continue;

      const effectiveSubfolder = file.subfolder || subfolder || "";
      const destDir = effectiveSubfolder
        ? path.join(baseDir, targetFolder, effectiveSubfolder)
        : path.join(baseDir, targetFolder);

      if (!fs.existsSync(destDir)) {
        fs.mkdirSync(destDir, { recursive: true });
      }

      const filePath = path.join(destDir, file.name);

      let base64Data = file.data;
      if (base64Data.includes(";base64,")) {
        base64Data = base64Data.split(";base64,")[1];
      }

      const buffer = Buffer.from(base64Data, "base64");
      fs.writeFileSync(filePath, buffer);

      if (fs.existsSync(path.join(process.cwd(), "dist"))) {
        const distDestDir = effectiveSubfolder
          ? path.join(distBaseDir, targetFolder, effectiveSubfolder)
          : path.join(distBaseDir, targetFolder);
        if (!fs.existsSync(distDestDir)) {
          fs.mkdirSync(distDestDir, { recursive: true });
        }
        fs.writeFileSync(path.join(distDestDir, file.name), buffer);
      }

      const ext = path.extname(file.name).toLowerCase();
      const relativeUrlPath = effectiveSubfolder
        ? ["images", targetFolder, effectiveSubfolder, file.name].join("/")
        : ["images", targetFolder, file.name].join("/");

      const id = `img-${targetFolder}-${effectiveSubfolder}-${file.name}`.replace(/[^a-zA-Z0-9-]/g, "_");

      uploadedImages.push({
        id,
        name: file.name,
        folderName: targetFolder,
        subfolderName: effectiveSubfolder || undefined,
        src: `/${relativeUrlPath}`,
        dimensions: ext === ".svg" ? "Vector SVG" : "1920×1080",
        format: ext.replace(".", "").toUpperCase(),
        isFavorite: false,
      });
    }

    res.json({ success: true, count: uploadedImages.length, images: uploadedImages });
  } catch (err: any) {
    console.error("Failed to upload images:", err);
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

