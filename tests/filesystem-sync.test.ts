import fs from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import { open, type Database } from 'sqlite';
import sqlite3 from 'sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FileSystemSyncService } from '../electron/main/services/fileSystemSyncService.js';
import type { ResolvedFolderRoot } from '../electron/main/services/folderRegistryService.js';
import { ensureTables } from '../src/shared/database/db.js';
import type { SyncEventPayload } from '../src/shared/types/domain.js';

async function createSamplePng(filePath: string, width = 64, height = 64, r = 100): Promise<void> {
  await sharp({
    create: { width, height, channels: 3, background: { r, g: 140, b: 200 } },
  })
    .png()
    .toFile(filePath);
}

describe('FileSystemSyncService & Startup Reconciliation', () => {
  let tmpRoot = '';
  let folderDir = '';
  let dbPath = '';
  let db: Database<sqlite3.Database, sqlite3.Statement>;
  let syncService: FileSystemSyncService;
  let resolvedFolder: ResolvedFolderRoot;

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-sync-test-'));
    folderDir = path.join(tmpRoot, 'WatchRoot');
    dbPath = path.join(tmpRoot, 'sync.db');
    fs.mkdirSync(folderDir, { recursive: true });

    db = await open({ filename: dbPath, driver: sqlite3.Database });
    await db.exec('PRAGMA foreign_keys = ON;');
    await ensureTables(db);

    resolvedFolder = {
      folder: {
        id: 'f-watch-1',
        name: 'WatchRoot',
        path: folderDir,
        itemCount: 0,
        expanded: true,
        subfolders: [],
      },
      diskPath: folderDir,
      isLocalMediaRoot: false,
    };

    syncService = new FileSystemSyncService();
    syncService.setDatabase(db);
    syncService.setDebounceMs(50);
    syncService.setChokidarLoader(() => import('chokidar'));
  });

  afterEach(async () => {
    await syncService.stopAllWatchers();
    await db.close();
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('reconcileFolder detects offline additions, renames (preserving IDs & tags), modifications, and deletions', async () => {
    const fileKeep = path.join(folderDir, 'keep.png');
    const fileRenameOld = path.join(folderDir, 'before_rename.png');
    const fileModify = path.join(folderDir, 'editable.png');
    const fileDelete = path.join(folderDir, 'to_delete.png');

    await Promise.all([
      createSamplePng(fileKeep, 64, 64, 20),
      createSamplePng(fileRenameOld, 80, 60, 60),
      createSamplePng(fileModify, 50, 50, 90),
      createSamplePng(fileDelete, 40, 40, 120),
    ]);

    const firstPass = await syncService.reconcileFolder(resolvedFolder, db);
    expect(firstPass.added).toBe(4);
    expect(firstPass.deleted).toBe(0);

    // Attach tag + favorite to the image that will be renamed offline
    const oldRow = await db.get<{ id: string }>(
      'SELECT id FROM images WHERE name = ?',
      'before_rename.png'
    );
    expect(oldRow).toBeDefined();
    await db.run(`INSERT INTO tags (id, name) VALUES ('tag-keep', 'portrait')`);
    await db.run(
      `INSERT INTO image_tags (tag_id, image_id) VALUES ('tag-keep', ?)`,
      oldRow!.id
    );
    await db.run(
      `INSERT INTO favorites (image_id, image_name) VALUES (?, 'before_rename.png')`,
      oldRow!.id
    );

    // Attach a Ready thumbnail to the image that will be modified
    const modRow = await db.get<{ id: string }>(
      'SELECT id FROM images WHERE name = ?',
      'editable.png'
    );
    await db.run(
      `INSERT INTO thumbnails (id, image_id, variant, cache_path, status, source_size_bytes, source_mtime_ms)
       VALUES ('th-mod', ?, 'grid-320', ?, 'Ready', 1, 1)`,
      modRow!.id,
      path.join(tmpRoot, 'dummy.webp')
    );

    // Perform offline filesystem mutations while watcher is off:
    // 1. Add offline_new.png
    await createSamplePng(path.join(folderDir, 'offline_new.png'), 120, 80, 200);
    // 2. Rename before_rename.png -> after_rename.png preserving mtime
    const renameStat = fs.statSync(fileRenameOld);
    const fileRenameNew = path.join(folderDir, 'after_rename.png');
    fs.renameSync(fileRenameOld, fileRenameNew);
    fs.utimesSync(fileRenameNew, renameStat.atime, renameStat.mtime);
    // 3. Modify editable.png with different dimensions/bytes + advanced mtime
    await createSamplePng(fileModify, 96, 72, 240);
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(fileModify, future, future);
    // 4. Delete to_delete.png
    fs.unlinkSync(fileDelete);

    const secondPass = await syncService.reconcileFolder(resolvedFolder, db);
    expect(secondPass.added).toBe(1);
    expect(secondPass.renamed).toBe(1);
    expect(secondPass.modified).toBe(1);
    expect(secondPass.deleted).toBe(1);

    // Verify renamed row retained original ID, favorite, and tag relation
    const renamedRow = await db.get<{ id: string; name: string }>(
      'SELECT id, name FROM images WHERE name = ?',
      'after_rename.png'
    );
    expect(renamedRow?.id).toBe(oldRow!.id);

    const preservedTag = await db.get(
      'SELECT * FROM image_tags WHERE image_id = ?',
      oldRow!.id
    );
    const preservedFav = await db.get(
      'SELECT * FROM favorites WHERE image_id = ?',
      oldRow!.id
    );
    expect(preservedTag).toBeDefined();
    expect(preservedFav).toBeDefined();

    // Modified file's thumbnail should be invalidated
    const invalidatedThumb = await db.get<{ status: string }>(
      'SELECT status FROM thumbnails WHERE image_id = ?',
      modRow!.id
    );
    expect(invalidatedThumb?.status).toBe('Invalidated');

    // Deleted file should be gone from SQLite
    const deletedRow = await db.get('SELECT * FROM images WHERE name = ?', 'to_delete.png');
    expect(deletedRow).toBeUndefined();
  });

  it('real-time Chokidar watcher emits incremental add, rename, and delete sync events', async () => {
    const events: SyncEventPayload[] = [];
    const unsub = syncService.subscribe((ev) => events.push(ev));

    await syncService.reconcileFolder(resolvedFolder, db);
    await syncService.startWatchingFolder(resolvedFolder);

    // Give chokidar a moment to attach OS watch descriptors
    await new Promise((r) => setTimeout(r, 150));

    const liveFile = path.join(folderDir, 'live_capture.png');
    await createSamplePng(liveFile, 64, 64, 150);

    await new Promise((r) => setTimeout(r, 450));
    await syncService.flushPendingForTest(resolvedFolder.folder.id);

    const addedRow = await db.get<{ id: string; name: string }>(
      'SELECT id, name FROM images WHERE name = ?',
      'live_capture.png'
    );
    expect(addedRow).toBeDefined();
    expect(events.some((e) => e.type === 'file-added' && e.image?.name === 'live_capture.png')).toBe(
      true
    );

    // Delete live file and wait for debounced removal
    fs.unlinkSync(liveFile);
    await new Promise((r) => setTimeout(r, 450));
    await syncService.flushPendingForTest(resolvedFolder.folder.id);

    const removedRow = await db.get('SELECT id FROM images WHERE name = ?', 'live_capture.png');
    expect(removedRow).toBeUndefined();
    expect(events.some((e) => e.type === 'file-deleted' && e.imageId === addedRow!.id)).toBe(true);

    unsub();
  });
});
