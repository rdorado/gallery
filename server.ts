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

// API health endpoint
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", app: "Electron TypeScript Hello World" });
});

async function startServer() {
  const isProduction = process.env.NODE_ENV === "production";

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

