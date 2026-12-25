import fs from 'fs';
import path from 'path';
import { BrowserWindow, shell } from 'electron';
import { IPC_CHANNELS } from './ipc/channels.js';

let mainWindow: BrowserWindow | null = null;

function resolvePreloadPath(): string | undefined {
  const candidates = [
    path.resolve(__dirname, '../preload/index.cjs'),
    path.resolve(process.cwd(), 'dist/electron/preload/index.cjs'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function resolveRendererHtml(): string | undefined {
  const candidates = [
    path.resolve(__dirname, '../../renderer/index.html'),
    path.resolve(process.cwd(), 'dist/renderer/index.html'),
    path.resolve(process.cwd(), 'index.html'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function resolveAppIconPath(): string | undefined {
  const winCandidates =
    process.platform === 'win32'
      ? [
          path.resolve(__dirname, '../../../resources/gallery.ico'),
          path.resolve(__dirname, '../../resources/gallery.ico'),
          path.resolve(process.resourcesPath || '', 'resources/gallery.ico'),
          path.resolve(process.resourcesPath || '', 'app/resources/gallery.ico'),
          path.resolve(process.cwd(), 'resources/gallery.ico'),
        ]
      : [];
  const candidates = [
    ...winCandidates,
    process.env.SNAP ? path.resolve(process.env.SNAP, 'meta/gui/icon.png') : '',
    process.env.SNAP
      ? path.resolve(process.env.SNAP, 'share/icons/hicolor/512x512/apps/gallery.png')
      : '',
    path.resolve(__dirname, '../../../snap/gui/gallery.png'),
    path.resolve(__dirname, '../../snap/gui/gallery.png'),
    path.resolve(__dirname, '../../icon.png'),
    path.resolve(process.resourcesPath || '', 'snap/gui/gallery.png'),
    path.resolve(process.resourcesPath || '', 'app/snap/gui/gallery.png'),
    path.resolve(process.resourcesPath || '', 'icon.png'),
    path.resolve(process.cwd(), 'snap/gui/gallery.png'),
    path.resolve(process.cwd(), 'icon.png'),
  ];
  return candidates.find((p) => p && fs.existsSync(p));
}

export function createMainWindow(): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    return mainWindow;
  }

  const preloadPath = resolvePreloadPath();
  const iconPath = resolveAppIconPath();

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 840,
    minHeight: 600,
    title: 'Gallery',
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#1e1e1e',
    icon: iconPath && fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      preload: preloadPath,
    },
  });

  // Security: deny unexpected popups and redirect external links safely
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:') {
        void shell.openExternal(parsed.toString());
      }
    } catch {
      // Ignore malformed external URLs
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL;
    try {
      const parsed = new URL(targetUrl);
      if (parsed.protocol === 'file:') return;
      if (devUrl && parsed.origin === new URL(devUrl).origin) return;
    } catch {
      // Block malformed navigation targets
    }
    event.preventDefault();
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send(IPC_CHANNELS.WINDOW_STATE_CHANGED, true);
  });

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send(IPC_CHANNELS.WINDOW_STATE_CHANGED, false);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const devServerUrl = process.env.ELECTRON_RENDERER_URL;
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    const htmlPath = resolveRendererHtml();
    if (htmlPath) {
      void mainWindow.loadFile(htmlPath);
    }
  }

  return mainWindow;
}

export function getMainWindow(): BrowserWindow | null {
  return mainWindow;
}
