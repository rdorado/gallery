import express from "express";
import path from "path";
import { exec } from "child_process";
import fs from "fs";
import { fileURLToPath } from "url";

const app = express();
const PORT = 3000;

// Resolve directory safely across ESM (dev) and CJS (packaged/prod)
const currentDir = typeof __dirname !== "undefined"
  ? __dirname
  : path.dirname(fileURLToPath(import.meta.url));

// Determine root application directory and dist path reliably
const distPath = (fs.existsSync(path.join(currentDir, "index.html")) && currentDir.endsWith("dist"))
  ? currentDir
  : path.join(process.cwd(), "dist");

const appRootDir = (fs.existsSync(path.join(currentDir, "index.html")) && currentDir.endsWith("dist"))
  ? path.dirname(currentDir)
  : process.cwd();

const unpackedRootDir = appRootDir.endsWith(".asar")
  ? appRootDir.replace(/\.asar$/, ".asar.unpacked")
  : appRootDir;

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.bmp', '.tiff', '.avif']);

function getFormattedSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function calculateAspectRatio(w: number, h: number): { str: string; num: number } {
  if (!w || !h) return { str: "16:9", num: 1.78 };
  const ratio = w / h;
  if (Math.abs(ratio - 1.0) < 0.05) return { str: "1:1", num: 1.0 };
  if (Math.abs(ratio - 1.333) < 0.05) return { str: "4:3", num: 1.333 };
  if (Math.abs(ratio - 1.5) < 0.05) return { str: "3:2", num: 1.5 };
  if (Math.abs(ratio - 1.777) < 0.08) return { str: "16:9", num: 1.777 };
  if (Math.abs(ratio - 0.75) < 0.05) return { str: "3:4", num: 0.75 };
  if (Math.abs(ratio - 0.666) < 0.05) return { str: "2:3", num: 0.666 };
  if (Math.abs(ratio - 0.5625) < 0.05) return { str: "9:16", num: 0.5625 };
  return { str: `${w}:${h}`, num: Number(ratio.toFixed(2)) };
}

function generateMockExif(filename: string) {
  let hashVal = 0;
  for (let i = 0; i < filename.length; i++) {
    hashVal = (hashVal << 5) - hashVal + filename.charCodeAt(i);
    hashVal |= 0;
  }
  hashVal = Math.abs(hashVal);
  const cameras = ["Sony α7 IV", "Canon EOS R6", "Nikon Z6 II", "Fujifilm X-T4", "Apple iPhone 15 Pro", "DJI Mini 3 Pro"];
  const lenses = ["24-70mm f/2.8 GM", "50mm f/1.4 Art", "85mm f/1.8", "16-35mm f/4", "70-200mm f/2.8 IS"];
  const isoVals = [100, 200, 400, 800, 1600, 3200];
  const apertures = ["f/1.4", "f/1.8", "f/2.8", "f/4.0", "f/5.6", "f/8.0", "f/11"];
  const shutters = ["1/8000s", "1/4000s", "1/2000s", "1/1000s", "1/500s", "1/250s", "1/125s", "1/60s"];
  const focals = [24, 35, 50, 85, 105, 200];

  return {
    camera: cameras[hashVal % cameras.length],
    lens: lenses[(hashVal >> 2) % lenses.length],
    iso: isoVals[(hashVal >> 3) % isoVals.length],
    aperture: apertures[(hashVal >> 4) % apertures.length],
    shutterSpeed: shutters[(hashVal >> 5) % shutters.length],
    focalLength: `${focals[(hashVal >> 6) % focals.length]}mm`,
    colorSpace: "sRGB",
    flash: "No Flash",
    gps: { lat: 37.7749 + (hashVal % 100) * 0.001, lng: -122.4194 + (hashVal % 100) * 0.001 }
  };
}

function getDominantColors(filename: string): string[] {
  const colorsList = [
    ["#2563EB", "#3B82F6", "#60A5FA", "#1E40AF", "#93C5FD"],
    ["#059669", "#10B981", "#34D399", "#047857", "#A7F3D0"],
    ["#D97706", "#F59E0B", "#FBBF24", "#B45309", "#FDE68A"],
    ["#DC2626", "#EF4444", "#F87171", "#991B1B", "#FCA5A5"],
    ["#7C3AED", "#8B5CF6", "#A78BFA", "#5B21B6", "#DDD6FE"],
    ["#475569", "#64748B", "#94A3B8", "#334155", "#CBD5E1"]
  ];
  let hashVal = 0;
  for (let i = 0; i < filename.length; i++) {
    hashVal = (hashVal << 5) - hashVal + filename.charCodeAt(i);
    hashVal |= 0;
  }
  return colorsList[Math.abs(hashVal) % colorsList.length];
}

function getImageDimensions(filePath: string): [number, number] {
  try {
    const ext = path.extname(filePath).toLowerCase();
    const buffer = fs.readFileSync(filePath);
    if (ext === '.svg') {
      const content = buffer.toString('utf-8');
      const wMatch = content.match(/width=["'](\d+)/);
      const hMatch = content.match(/height=["'](\d+)/);
      if (wMatch && hMatch) return [parseInt(wMatch[1]), parseInt(hMatch[1])];
      const viewBox = content.match(/viewBox=["']0 0 (\d+) (\d+)/);
      if (viewBox) return [parseInt(viewBox[1]), parseInt(viewBox[2])];
    } else if (ext === '.png' && buffer.length >= 24) {
      const w = buffer.readUInt32BE(16);
      const h = buffer.readUInt32BE(20);
      return [w, h];
    }
  } catch (err) {}
  return [1920, 1080];
}

function scanDirRecursive(dir: string, baseDir: string, images: any[]) {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scanDirRecursive(fullPath, baseDir, images);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (IMAGE_EXTENSIONS.has(ext)) {
        const stat = fs.statSync(fullPath);
        const [w, h] = getImageDimensions(fullPath);
        const { str: aspectStr, num: aspectNum } = calculateAspectRatio(w, h);
        const relPath = path.relative(baseDir, fullPath).replace(/\\/g, "/");
        const relDir = path.relative(baseDir, dir).replace(/\\/g, "/");
        const folderName = relDir === "" || relDir === "." ? "Main" : relDir;
        let webUrl = "/" + path.relative(process.cwd(), fullPath).replace(/\\/g, "/");
        if (!webUrl.startsWith("/")) webUrl = "/" + webUrl;

        images.push({
          id: relPath,
          name: entry.name,
          path: fullPath,
          url: webUrl,
          folder: folderName,
          size: stat.size,
          sizeFormatted: getFormattedSize(stat.size),
          extension: ext.replace(".", ""),
          modifiedAt: stat.mtime.toISOString(),
          width: w,
          height: h,
          aspectRatio: aspectStr,
          aspectRatioVal: aspectNum,
          exif: generateMockExif(entry.name),
          palette: getDominantColors(entry.name),
          tags: [folderName, ext.replace(".", ""), "local"]
        });
      }
    }
  }
}

function resolveFolder(folderPath: string): string {
  let abs = path.isAbsolute(folderPath) ? folderPath : path.resolve(appRootDir, folderPath);
  if (!fs.existsSync(abs) && appRootDir.endsWith(".asar")) {
    const unpackedAbs = path.isAbsolute(folderPath) ? folderPath : path.resolve(unpackedRootDir, folderPath);
    if (fs.existsSync(unpackedAbs)) {
      return unpackedAbs;
    }
  }
  return abs;
}

app.use(express.json());

// Serve public static assets
app.use("/public", express.static(path.join(appRootDir, "public")));
if (appRootDir !== unpackedRootDir) {
  app.use("/public", express.static(path.join(unpackedRootDir, "public")));
}

// API route to scan local directory natively in Node
app.get("/api/images", (req, res) => {
  const targetFolder = (req.query.folder as string) || "./public/sample_images";
  const absPath = resolveFolder(targetFolder);

  if (!fs.existsSync(absPath)) {
    return res.status(404).json({ error: "Directory does not exist", path: targetFolder });
  }

  try {
    const images: any[] = [];
    scanDirRecursive(absPath, absPath, images);
    res.json({
      status: "success",
      totalImages: images.length,
      targetDirectory: targetFolder,
      images: images
    });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to scan folder", details: err.message });
  }
});

// API route to list server workspace directories
app.get("/api/directories", (req, res) => {
  const rootDir = (req.query.dir as string) || "./public/sample_images";
  const absPath = resolveFolder(rootDir);

  if (!fs.existsSync(absPath)) {
    return res.status(404).json({ error: "Directory not found" });
  }

  try {
    const entries = fs.readdirSync(absPath, { withFileTypes: true });
    const subfolders = entries
      .filter((entry) => entry.isDirectory())
      .map((dir) => ({
        name: dir.name,
        path: path.relative(appRootDir, path.join(absPath, dir.name)).replace(/\\/g, "/"),
      }));

    res.json({
      currentDir: path.relative(appRootDir, absPath).replace(/\\/g, "/"),
      folders: subfolders,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

async function startServer() {
  const isProduction =
    process.env.NODE_ENV === "production" ||
    Boolean(process.versions.electron) ||
    !fs.existsSync(path.join(process.cwd(), "src/App.tsx"));

  // Vite middleware for development
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", async () => {
    console.log(`🚀 Local Image Browser Server running on http://0.0.0.0:${PORT}`);

    // Launch GUI window when running inside an Electron runtime environment
    if (process.versions.electron) {
      try {
        const { app: electronApp, BrowserWindow } = await import("electron");

        const createWindow = () => {
          const mainWindow = new BrowserWindow({
            width: 1280,
            height: 800,
            title: "Local Image Browser",
            autoHideMenuBar: false,
            webPreferences: {
              nodeIntegration: false,
              contextIsolation: true,
            },
          });

          mainWindow.loadURL(`http://localhost:${PORT}`);
        };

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

startServer();
