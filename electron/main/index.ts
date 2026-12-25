import { app, net, protocol } from 'electron';
import { pathToFileURL } from 'url';
import { closeDb, configureDbPath, getAllFolders } from '../../src/shared/database/db.js';
import { registerAllIpcHandlers } from './ipc/index.js';
import {
  configureImagesBaseDir,
  getImagesBaseDir,
} from './services/fileScanner.js';
import { galleryDataService } from './services/galleryDataService.js';
import { imageWorkerHost } from './services/imageWorkerHost.js';
import {
  resolveAllowedExternalMediaPath,
  resolveAllowedLocalMediaPath,
} from './services/mediaProtocolSecurity.js';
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
  protocol.handle('media', async (request) => {
    try {
      const baseDir = getImagesBaseDir();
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
        const validation = resolveAllowedLocalMediaPath(baseDir, relSegments);
        if (validation.allowed && validation.resolvedPath) {
          return net.fetch(pathToFileURL(validation.resolvedPath).toString());
        }
      } else if (parsed.hostname === 'external') {
        const folders = await getAllFolders();
        const registeredRoots = folders.map((f) => f.path);
        const validation = resolveAllowedExternalMediaPath(
          parsed.pathname,
          registeredRoots,
          baseDir
        );
        if (validation.allowed && validation.resolvedPath) {
          return net.fetch(pathToFileURL(validation.resolvedPath).toString());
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
  let isShuttingDown = false;
  let shutdownCompleted = false;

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

  app.on('before-quit', (event) => {
    if (shutdownCompleted) return;
    event.preventDefault();
    if (isShuttingDown) return;
    isShuttingDown = true;

    void Promise.allSettled([
      galleryDataService.shutdown(),
      imageWorkerHost.terminate(),
    ])
      .then(() => closeDb())
      .catch(() => {})
      .finally(() => {
        shutdownCompleted = true;
        app.quit();
      });
  });
}
