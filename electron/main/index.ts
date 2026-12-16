import fs from 'fs';
import path from 'path';
import { app, net, protocol } from 'electron';
import { pathToFileURL } from 'url';
import { configureDbPath } from '../../src/shared/database/db.js';
import { registerAllIpcHandlers } from './ipc/index.js';
import { getImagesBaseDir, resolveSafePath } from './services/fileScanner.js';
import { imageWorkerHost } from './services/imageWorkerHost.js';
import { createMainWindow } from './windowManager.js';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

function registerMediaProtocol(): void {
  const baseDir = getImagesBaseDir();

  protocol.handle('media', (request) => {
    try {
      const parsed = new URL(request.url);
      if (parsed.hostname === 'local') {
        const relSegments = decodeURIComponent(parsed.pathname)
          .split('/')
          .filter(Boolean);
        const targetPath = resolveSafePath(baseDir, ...relSegments);
        if (fs.existsSync(targetPath)) {
          return net.fetch(pathToFileURL(targetPath).toString());
        }
      } else if (parsed.hostname === 'external') {
        const rawExternal = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
        const resolved = path.resolve(rawExternal);
        if (fs.existsSync(resolved)) {
          return net.fetch(pathToFileURL(resolved).toString());
        }
      }
    } catch {
      // Return 404 on invalid or blocked media paths
    }
    return new Response('Media Not Found', { status: 404 });
  });
}

const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    createMainWindow();
  });

  void app.whenReady().then(() => {
    const userDataDb = path.join(app.getPath('userData'), 'gallery.db');
    configureDbPath(userDataDb);

    registerMediaProtocol();
    registerAllIpcHandlers();
    createMainWindow();

    app.on('activate', () => {
      createMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('before-quit', () => {
    void imageWorkerHost.terminate();
  });
}
