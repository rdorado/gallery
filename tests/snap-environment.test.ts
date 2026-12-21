import fs from 'fs';
import os from 'os';
import path from 'path';
import { open, type Database } from 'sqlite';
import sqlite3 from 'sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scanExternalDirectory } from '../electron/main/services/fileScanner.js';
import { FileSystemSyncService } from '../electron/main/services/fileSystemSyncService.js';
import { ImageIndexService } from '../electron/main/services/imageIndexService.js';
import {
  classifyFilesystemError,
  getLegacyLinuxDataDirs,
  isRunningInSnap,
  migrateLegacySnapData,
  resolveAppPaths,
  resolveSnapLaunchFlags,
} from '../electron/main/services/snapEnvironment.js';
import { ensureTables } from '../src/shared/database/db.js';
import type { SyncEventPayload } from '../src/shared/types/domain.js';

describe('Snap Packaging Environment, Persistence & Permission Handling', () => {
  let tmpRoot = '';
  let db: Database<sqlite3.Database, sqlite3.Statement> | null = null;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-snap-test-'));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (db) {
      await db.close();
      db = null;
    }
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('detects Snap runtime and returns required strict-confinement Chromium flags only under Snap', () => {
    expect(isRunningInSnap({})).toBe(false);
    expect(resolveSnapLaunchFlags({})).toEqual([]);

    const snapEnv = { SNAP: '/snap/gallery/1', SNAP_NAME: 'gallery' };
    expect(isRunningInSnap(snapEnv)).toBe(true);
    expect(resolveSnapLaunchFlags(snapEnv)).toEqual(['no-sandbox', 'disable-dev-shm-usage']);
  });

  it('resolves SQLite DB, thumbnail cache, and local images under SNAP_USER_COMMON when inside Snap', () => {
    const snapCommon = path.join(tmpRoot, 'snap-common');
    const userDataDir = path.join(tmpRoot, 'user-data');

    const snapPaths = resolveAppPaths({
      userDataDir,
      isPackaged: true,
      env: {
        SNAP: '/snap/gallery/42',
        SNAP_NAME: 'gallery',
        SNAP_USER_COMMON: snapCommon,
      },
    });
    expect(snapPaths.isSnap).toBe(true);
    expect(snapPaths.dataDir).toBe(path.resolve(snapCommon));
    expect(snapPaths.dbPath).toBe(path.join(snapCommon, 'gallery.db'));
    expect(snapPaths.thumbCacheDir).toBe(path.join(snapCommon, 'thumb-cache'));
    expect(snapPaths.imagesBaseDir).toBe(path.join(snapCommon, 'images'));

    const standardPaths = resolveAppPaths({
      userDataDir,
      isPackaged: false,
      appRootDir: tmpRoot,
      env: {},
    });
    expect(standardPaths.isSnap).toBe(false);
    expect(standardPaths.dbPath).toBe(path.join(userDataDir, 'gallery.db'));
    expect(standardPaths.thumbCacheDir).toBe(path.join(userDataDir, 'thumb-cache'));
    expect(standardPaths.imagesBaseDir).toBe(path.join(tmpRoot, 'src', 'assets', 'images'));
  });

  it('performs non-destructive migration of legacy SQLite DB, WAL/SHM sidecars, and thumbnail cache', () => {
    const legacyDir = path.join(tmpRoot, 'legacy-config');
    const targetDir = path.join(tmpRoot, 'snap-common');
    fs.mkdirSync(path.join(legacyDir, 'thumb-cache'), { recursive: true });
    fs.writeFileSync(path.join(legacyDir, 'gallery.db'), 'db-bytes');
    fs.writeFileSync(path.join(legacyDir, 'gallery.db-wal'), 'wal-bytes');
    fs.writeFileSync(path.join(legacyDir, 'thumb-cache', 'abc123.webp'), 'webp-bytes');

    const targetDb = path.join(targetDir, 'gallery.db');
    const targetThumbs = path.join(targetDir, 'thumb-cache');

    const result = migrateLegacySnapData({
      targetDbPath: targetDb,
      targetThumbCacheDir: targetThumbs,
      legacyDataDirs: getLegacyLinuxDataDirs(legacyDir, {
        SNAP_REAL_HOME: path.join(tmpRoot, 'real-home'),
      }),
    });

    expect(result.migratedDb).toBe(true);
    expect(result.migratedThumbFiles).toBe(1);
    expect(fs.readFileSync(targetDb, 'utf8')).toBe('db-bytes');
    expect(fs.readFileSync(`${targetDb}-wal`, 'utf8')).toBe('wal-bytes');
    expect(fs.readFileSync(path.join(targetThumbs, 'abc123.webp'), 'utf8')).toBe('webp-bytes');
    // Source files must never be removed
    expect(fs.existsSync(path.join(legacyDir, 'gallery.db'))).toBe(true);
    expect(fs.existsSync(path.join(legacyDir, 'thumb-cache', 'abc123.webp'))).toBe(true);

    // Subsequent run must NOT overwrite existing target database
    fs.writeFileSync(targetDb, 'newer-snap-db');
    const secondRun = migrateLegacySnapData({
      targetDbPath: targetDb,
      targetThumbCacheDir: targetThumbs,
      legacyDataDirs: [legacyDir],
    });
    expect(secondRun.migratedDb).toBe(false);
    expect(fs.readFileSync(targetDb, 'utf8')).toBe('newer-snap-db');
  });

  it('discovers legacy hello-world-electron Snap and desktop config dirs during rename migration', () => {
    const realHome = path.join(tmpRoot, 'real-home');
    const dirs = getLegacyLinuxDataDirs(path.join(realHome, '.config', 'gallery'), {
      SNAP_REAL_HOME: realHome,
      HOME: realHome,
    });
    expect(dirs).toContain(path.join(realHome, 'snap', 'hello-world-electron', 'common'));
    expect(dirs).toContain(path.join(realHome, '.config', 'hello-world-electron'));
  });

  it('classifies EACCES/EPERM errors with actionable Snap interface commands and distinguishes ENOENT', () => {
    const snapEnv = { SNAP: '/snap/gallery/1', SNAP_NAME: 'gallery' };
    const eacces = Object.assign(new Error('permission denied'), { code: 'EACCES' });
    const enoent = Object.assign(new Error('no such file'), { code: 'ENOENT' });

    const removable = classifyFilesystemError('/media/user/USB_DRIVE/Photos', eacces, snapEnv);
    expect(removable.isPermissionDenied).toBe(true);
    expect(removable.suggestedCommand).toBe('sudo snap connect gallery:removable-media');
    expect(removable.message).toContain('removable-media');

    const homeDenied = classifyFilesystemError('/home/user/Pictures', eacces, snapEnv);
    expect(homeDenied.isPermissionDenied).toBe(true);
    expect(homeDenied.suggestedCommand).toBe('sudo snap connect gallery:home');

    const missing = classifyFilesystemError('/media/user/USB_DRIVE/Photos', enoent, snapEnv);
    expect(missing.isPermissionDenied).toBe(false);
    expect(missing.isMissing).toBe(true);
  });

  it('throws a clear permission error from scanExternalDirectory instead of silently returning empty images', () => {
    const restrictedDir = path.join(tmpRoot, 'restricted');
    fs.mkdirSync(restrictedDir);
    const eacces = Object.assign(new Error('permission denied'), { code: 'EACCES' });
    vi.spyOn(fs, 'readdirSync').mockImplementationOnce(() => {
      throw eacces;
    });

    expect(() => scanExternalDirectory(restrictedDir)).toThrow(/permission|access denied/i);
  });

  it('preserves indexed records and emits permission-denied when folder root becomes unreadable during reconciliation', async () => {
    const folderDir = path.join(tmpRoot, 'mount-point');
    fs.mkdirSync(folderDir);
    const imgPath = path.join(folderDir, 'keep.jpg');
    fs.writeFileSync(imgPath, 'img-data');

    const dbPath = path.join(tmpRoot, 'test.db');
    db = await open({ filename: dbPath, driver: sqlite3.Database });
    await ensureTables(db);

    const indexService = new ImageIndexService();
    const folder = { id: 'f-ext-snap', name: 'USB', path: folderDir, itemCount: 1, expanded: true };
    await indexService.ensureFolderRow(folder, db);
    await indexService.upsertImages(
      folder.id,
      [
        {
          id: 'img-keep-1',
          name: 'keep.jpg',
          folderId: folder.id,
          folderName: folder.name,
          src: `media://external/${encodeURIComponent(imgPath)}`,
          absolutePath: imgPath,
          dimensions: '100×100',
          format: 'JPG',
          sizeBytes: 8,
          mtimeMs: Date.now(),
        },
      ],
      db
    );

    const syncService = new FileSystemSyncService();
    const events: SyncEventPayload[] = [];
    syncService.subscribe((ev) => events.push(ev));

    const origReaddir = fs.readdirSync.bind(fs);
    const eacces = Object.assign(new Error('permission denied'), { code: 'EACCES' });
    vi.spyOn(fs, 'readdirSync').mockImplementation(((p: fs.PathLike, opts?: unknown) => {
      if (path.resolve(String(p)) === path.resolve(folderDir)) {
        throw eacces;
      }
      return origReaddir(p, opts as never);
    }) as typeof fs.readdirSync);

    const summary = await syncService.reconcileFolder(
      { folder, diskPath: folderDir, isLocalMediaRoot: false },
      db
    );

    expect(summary.deleted).toBe(0);
    const remaining = await indexService.getIndexedRowsForFolder(folder.id, db);
    expect(remaining).toHaveLength(1);
    expect(remaining[0].id).toBe('img-keep-1');
    expect(events.some((e) => e.type === 'permission-denied' && e.folderId === folder.id)).toBe(true);
  });
});
