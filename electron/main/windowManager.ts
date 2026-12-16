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

export function createMainWindow(): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    return mainWindow;
  }

  const preloadPath = resolvePreloadPath();
  const iconPath = path.resolve(process.cwd(), 'icon.png');

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 840,
    minHeight: 600,
    title: 'Gallery',
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#1e1e1e',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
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
    if (url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL;
    if (targetUrl.startsWith('file://')) return;
    if (devUrl && targetUrl.startsWith(devUrl)) return;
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
