import fs from 'fs';
import path from 'path';
import { app, net, protocol } from 'electron';
import { pathToFileURL } from 'url';
import { configureDbPath } from '../../src/shared/database/db.js';
import { registerAllIpcHandlers } from './ipc/index.js';
import {
  configureImagesBaseDir,
  getImagesBaseDir,
  resolveSafePath,
} from './services/fileScanner.js';
import { galleryDataService } from './services/galleryDataService.js';
import { imageWorkerHost } from './services/imageWorkerHost.js';
import {
  getLegacyLinuxDataDirs,
  migrateLegacySnapData,
  resolveAppPaths,
  resolveSnapLaunchFlags,
} from './services/snapEnvironment.js';
import {
  configureThumbnailCacheDir,
  thumbnailCacheService,
} from './services/thumbnailCacheService.js';
import { createMainWindow } from './windowManager.js';

for (const flag of resolveSnapLaunchFlags()) {
  app.commandLine.appendSwitch(flag);
}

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

  protocol.handle('media', async (request) => {
    try {
      const parsed = new URL(request.url);
      if (parsed.hostname === 'thumb') {
        const cacheKey = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
        const buffer = await thumbnailCacheService.getCachedThumbnailBuffer(cacheKey);
        if (buffer) {
          return new Response(new Uint8Array(buffer), {
            status: 200,
            headers: {
              'Content-Type': 'image/webp',
              'Cache-Control': 'public, max-age=31536000, immutable',
            },
          });
        }
      } else if (parsed.hostname === 'local') {
        const relSegments = decodeURIComponent(parsed.pathname)
          .split('/')
          .filter(Boolean);
        const targetPath = resolveSafePath(baseDir, ...relSegments);
        if (fs.existsSync(targetPath)) {
          return net.fetch(pathToFileURL(targetPath).toString());
        }
      } else if (parsed.hostname === 'external') {
        let rawExternal = decodeURIComponent(parsed.pathname);
        if (/^\/+[A-Za-z]:/.test(rawExternal)) {
          rawExternal = rawExternal.replace(/^\/+/, '');
        } else if (rawExternal.startsWith('//')) {
          rawExternal = rawExternal.replace(/^\/+/, '/');
        }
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

function handleSquirrelEvent(): boolean {
  if (process.platform !== 'win32') return false;
  const squirrelFlag = process.argv[1];
  if (
    squirrelFlag === '--squirrel-install' ||
    squirrelFlag === '--squirrel-updated' ||
    squirrelFlag === '--squirrel-uninstall' ||
    squirrelFlag === '--squirrel-obsolete' ||
    squirrelFlag === '--squirrel-firstrun'
  ) {
    if (squirrelFlag !== '--squirrel-firstrun') {
      app.quit();
      return true;
    }
  }
  return false;
}

const isHandlingSquirrel = handleSquirrelEvent();
const singleInstanceLock = isHandlingSquirrel ? false : app.requestSingleInstanceLock();
if (!singleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    createMainWindow();
  });

  void app.whenReady().then(() => {
    const userDataDir = app.getPath('userData');
    const appPaths = resolveAppPaths({
      userDataDir,
      isPackaged: app.isPackaged,
    });

    migrateLegacySnapData({
      targetDbPath: appPaths.dbPath,
      targetThumbCacheDir: appPaths.thumbCacheDir,
      targetImagesDir: appPaths.isSnap || app.isPackaged ? appPaths.imagesBaseDir : undefined,
      legacyDataDirs: getLegacyLinuxDataDirs(userDataDir),
    });

    configureDbPath(appPaths.dbPath);
    configureThumbnailCacheDir(appPaths.thumbCacheDir);
    configureImagesBaseDir(appPaths.imagesBaseDir);

    registerMediaProtocol();
    registerAllIpcHandlers();
    createMainWindow();
    void galleryDataService.initialize();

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
    void galleryDataService.shutdown();
    void imageWorkerHost.terminate();
  });
}
