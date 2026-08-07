import express from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

const app = express();
const PORT = 3000;

const currentDir = typeof __dirname !== "undefined"
  ? __dirname
  : path.dirname(fileURLToPath(import.meta.url));

const distPath = (fs.existsSync(path.join(currentDir, "index.html")) && currentDir.endsWith("dist"))
  ? currentDir
  : path.join(process.cwd(), "dist");

app.use(express.json());

// Serve static files from dist and root
app.use(express.static(distPath));
app.use(express.static(process.cwd()));

// API health endpoint
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", app: "Electron TypeScript Hello World" });
});

// Fallback to index.html
app.get("*", (req, res) => {
  if (fs.existsSync(path.join(distPath, "index.html"))) {
    res.sendFile(path.join(distPath, "index.html"));
  } else {
    res.sendFile(path.join(process.cwd(), "index.html"));
  }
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

