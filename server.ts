import express from "express";
import path from "path";
import fs from "fs";

const app = express();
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
app.use("/images", express.static(path.join(process.cwd(), "design", "images")));
app.use("/images", express.static(path.join(process.cwd(), "public", "images")));

// API health endpoint
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", app: "Electron TypeScript Hello World" });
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
        const { app: electronApp, BrowserWindow } = await import("electron");

        const createWindow = () => {
          const mainWindow = new BrowserWindow({
            width: 1024,
            height: 768,
            title: "Hello World",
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

