import fs from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import { open, type Database } from 'sqlite';
import sqlite3 from 'sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scanExternalDirectory } from '../electron/main/services/fileScanner.js';
import { FileSystemSyncService } from '../electron/main/services/fileSystemSyncService.js';
import { FolderRegistryService } from '../electron/main/services/folderRegistryService.js';
import { GalleryDataService } from '../electron/main/services/galleryDataService.js';
import { ImageIndexService } from '../electron/main/services/imageIndexService.js';
import { thumbnailCacheService } from '../electron/main/services/thumbnailCacheService.js';
import { ThumbnailService } from '../electron/main/services/thumbnailService.js';
import { thumbnailTaskQueue } from '../electron/main/services/thumbnailTaskQueue.js';
import { ensureTables, saveFavorite } from '../src/shared/database/db.js';
import {
  findSubfolderWithPath,
  makeStableSubfolderId,
  normalizeSubfolderPath,
} from '../src/shared/utils/pathUtils.js';
import '../src/renderer/features/explorer/AppSidebar.js';
import type { AppSidebar } from '../src/renderer/features/explorer/AppSidebar.js';
import '../src/renderer/features/gallery/ImageGrid.js';
import type { ImageGrid } from '../src/renderer/features/gallery/ImageGrid.js';
import { selectFilteredImages } from '../src/renderer/services/imageSelector.js';
import { galleryStore } from '../src/renderer/stores/galleryStore.js';
import { inspectorStore } from '../src/renderer/stores/inspectorStore.js';
import { libraryStore } from '../src/renderer/stores/libraryStore.js';
import { uiStore } from '../src/renderer/stores/uiStore.js';

async function createPng(filePath: string, width = 32, height = 32, r = 80): Promise<void> {
  await sharp({
    create: { width, height, channels: 3, background: { r, g: 120, b: 190 } },
  })
    .png()
    .toFile(filePath);
}

describe('Directory Tree Synchronisation & Duplicate Folder Identity', () => {
  let tmpRoot = '';
  let dbPath = '';
  let db: Database<sqlite3.Database, sqlite3.Statement>;

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-tree-sync-'));
    dbPath = path.join(tmpRoot, 'tree.db');
    db = await open({ filename: dbPath, driver: sqlite3.Database });
    await db.exec('PRAGMA foreign_keys = ON;');
    await ensureTables(db);
    thumbnailCacheService.configure({ cacheDir: path.join(tmpRoot, 'thumb-cache') });

    document.body.innerHTML = '';
    uiStore.getState().resetUi();
    libraryStore.getState().resetLibrary();
    galleryStore.getState().resetGalleries();
    inspectorStore.getState().resetInspector();
  });

  afterEach(async () => {
    await db.close();
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('distinguishes nested duplicate folder names Dir1/Dir2/Dir3 (13) vs Dir1/Dir2/Dir3/Dir4/Dir3 (23) and Dir1/Dir2 (0)', async () => {
    const dir1 = path.join(tmpRoot, 'Dir1');
    const dir2 = path.join(dir1, 'Dir2');
    const dir3First = path.join(dir2, 'Dir3');
    const dir4 = path.join(dir3First, 'Dir4');
    const dir3Second = path.join(dir4, 'Dir3');
    fs.mkdirSync(dir3Second, { recursive: true });

    const writes: Promise<void>[] = [];
    for (let i = 1; i <= 13; i++) {
      writes.push(createPng(path.join(dir3First, `first_${String(i).padStart(2, '0')}.png`), 32, 32, 50 + i));
    }
    for (let i = 1; i <= 23; i++) {
      writes.push(createPng(path.join(dir3Second, `second_${String(i).padStart(2, '0')}.png`), 32, 32, 100 + i));
    }
    await Promise.all(writes);

    const gds = new GalleryDataService();
    const indexService = new ImageIndexService();
    const imported = scanExternalDirectory(dir1);
    const registered = await gds.registerDirectoryImport(imported, db);
    const rootFolder = registered.folder!;

    expect(rootFolder.name).toBe('Dir1');
    expect(rootFolder.itemCount).toBe(36);

    // Ensure unique IDs across every subfolder node including duplicate "Dir3"
    const dir2Node = rootFolder.subfolders!.find((s) => s.name === 'Dir2')!;
    const dir3FirstNode = dir2Node.subfolders!.find((s) => s.name === 'Dir3')!;
    const dir4Node = dir3FirstNode.subfolders!.find((s) => s.name === 'Dir4')!;
    const dir3SecondNode = dir4Node.subfolders!.find((s) => s.name === 'Dir3')!;

    expect(dir3FirstNode.id).not.toBe(dir3SecondNode.id);

    // Verify full relative path resolution for both identically named Dir3 nodes
    const firstResolved = findSubfolderWithPath(rootFolder.subfolders!, dir3FirstNode.id);
    const secondResolved = findSubfolderWithPath(rootFolder.subfolders!, dir3SecondNode.id);
    const dir2Resolved = findSubfolderWithPath(rootFolder.subfolders!, dir2Node.id);
    expect(firstResolved?.relativePath).toBe('Dir2/Dir3');
    expect(secondResolved?.relativePath).toBe('Dir2/Dir3/Dir4/Dir3');
    expect(dir2Resolved?.relativePath).toBe('Dir2');

    // SQL direct-content queries must never confuse the two Dir3 directories
    const dir1Direct = await indexService.queryImagesPage(
      { activeView: 'folder', folderId: rootFolder.id, folderName: 'Dir1', subfolderName: null, limit: 100 },
      db
    );
    expect(dir1Direct.totalCount).toBe(0);

    const dir2Direct = await indexService.queryImagesPage(
      { activeView: 'folder', folderId: rootFolder.id, folderName: 'Dir1', subfolderName: 'Dir2', limit: 100 },
      db
    );
    expect(dir2Direct.totalCount).toBe(0);

    const dir3FirstDirect = await indexService.queryImagesPage(
      { activeView: 'folder', folderId: rootFolder.id, folderName: 'Dir1', subfolderName: 'Dir2/Dir3', limit: 100 },
      db
    );
    expect(dir3FirstDirect.totalCount).toBe(13);
    expect(dir3FirstDirect.items.every((i) => i.name.startsWith('first_'))).toBe(true);

    const dir3SecondDirect = await indexService.queryImagesPage(
      { activeView: 'folder', folderId: rootFolder.id, folderName: 'Dir1', subfolderName: 'Dir2/Dir3/Dir4/Dir3', limit: 100 },
      db
    );
    expect(dir3SecondDirect.totalCount).toBe(23);
    expect(dir3SecondDirect.items.every((i) => i.name.startsWith('second_'))).toBe(true);

    // Windows backslash & trailing slash normalization
    const winStyleQuery = await indexService.queryImagesPage(
      { activeView: 'folder', folderId: rootFolder.id, folderName: 'Dir1', subfolderName: 'Dir2\\Dir3\\', limit: 100 },
      db
    );
    expect(winStyleQuery.totalCount).toBe(13);

    // TEST F: End-to-end AppSidebar selection -> exact ImageGrid display
    const sidebar = document.createElement('app-sidebar') as AppSidebar;
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(sidebar);
    document.body.appendChild(grid);
    await sidebar.updateComplete;
    await grid.updateComplete;

    sidebar.folders = [rootFolder];
    grid.allImages = registered.images;
    await sidebar.updateComplete;
    await grid.updateComplete;

    const firstEl = sidebar.querySelector(`#subfolder-item-${dir3FirstNode.id}`) as HTMLElement;
    const secondEl = sidebar.querySelector(`#subfolder-item-${dir3SecondNode.id}`) as HTMLElement;
    const dir2El = sidebar.querySelector(`#subfolder-item-${dir2Node.id}`) as HTMLElement;
    expect(firstEl).not.toBeNull();
    expect(secondEl).not.toBeNull();
    expect(dir2El).not.toBeNull();

    firstEl.click();
    await grid.updateComplete;
    expect(grid.querySelectorAll('[data-image-card]').length).toBe(13);
    expect(grid.querySelector('#current-item-count')?.textContent?.trim()).toBe('Showing 13 items');

    secondEl.click();
    await grid.updateComplete;
    expect(grid.querySelectorAll('[data-image-card]').length).toBe(23);
    expect(grid.querySelector('#current-item-count')?.textContent?.trim()).toBe('Showing 23 items');

    dir2El.click();
    await grid.updateComplete;
    expect(grid.querySelectorAll('[data-image-card]').length).toBe(0);
    expect(grid.querySelector('#current-item-count')?.textContent?.trim()).toBe('Showing 0 items');

    await gds.shutdown();
  });

  it('keeps two distinct root folders with identical basenames completely separate', async () => {
    const rootA = path.join(tmpRoot, 'DriveA', 'Photos');
    const rootB = path.join(tmpRoot, 'DriveB', 'Photos');
    fs.mkdirSync(rootA, { recursive: true });
    fs.mkdirSync(rootB, { recursive: true });

    await createPng(path.join(rootA, 'same.png'), 24, 24, 20);
    await createPng(path.join(rootA, 'only_a.png'), 24, 24, 40);
    await createPng(path.join(rootB, 'same.png'), 48, 48, 200);

    const gds = new GalleryDataService();
    const indexService = new ImageIndexService();

    const importedA = await gds.registerDirectoryImport(scanExternalDirectory(rootA), db);
    const importedB = await gds.registerDirectoryImport(scanExternalDirectory(rootB), db);

    const folderA = importedA.folder!;
    const folderB = importedB.folder!;
    expect(folderA.id).not.toBe(folderB.id);

    const reg = new FolderRegistryService();
    const allRegistered = await reg.getRegisteredFolders(db);
    expect(allRegistered).toHaveLength(2);

    const queryA = await indexService.queryImagesPage(
      { activeView: 'folder', folderId: folderA.id, folderName: folderA.name, limit: 50 },
      db
    );
    const queryB = await indexService.queryImagesPage(
      { activeView: 'folder', folderId: folderB.id, folderName: folderB.name, limit: 50 },
      db
    );
    expect(queryA.items.map((i) => i.name).sort()).toEqual(['only_a.png', 'same.png']);
    expect(queryB.items.map((i) => i.name)).toEqual(['same.png']);

    // Image IDs for identically named files in distinct roots must never collide
    const sameA = queryA.items.find((i) => i.name === 'same.png')!;
    const sameB = queryB.items.find((i) => i.name === 'same.png')!;
    expect(sameA.id).not.toBe(sameB.id);

    // Favoriting same.png in A must NOT favorite same.png in B
    await saveFavorite(sameA.id, true, sameA.name, sameA.relativePath, folderA.id, db);
    const checkA = await indexService.getImageById(sameA.id, db);
    const checkB = await indexService.getImageById(sameB.id, db);
    expect(checkA?.isFavorite).toBe(true);
    expect(checkB?.isFavorite).toBe(false);

    // Frontend selector must also isolate root folders by folderId
    const combined = [...queryA.items, ...queryB.items];
    const selectedB = selectFilteredImages({
      allImages: combined,
      activeView: 'folder',
      selectedFolderId: folderB.id,
      selectedFolderName: folderB.name,
      selectedSubfolderName: null,
      selectedGalleryId: null,
      selectedGalleryName: null,
      galleryRelations: [],
      tagRelations: [],
      searchQuery: '',
      tagFilters: [],
      tagInputFilter: '',
      sortOption: 'name-asc',
    });
    expect(selectedB.map((i) => i.id)).toEqual([sameB.id]);

    await gds.shutdown();
  });

  it('prevents subfolder ID collisions between hyphenated and nested paths', () => {
    const idHyphen = makeStableSubfolderId('root-1', ['a-b']);
    const idNested = makeStableSubfolderId('root-1', ['a', 'b']);
    const idUnderscore = makeStableSubfolderId('root-1', ['a_b']);
    expect(new Set([idHyphen, idNested, idUnderscore]).size).toBe(3);

    expect(normalizeSubfolderPath('\\Dir2\\\\Dir3/')).toBe('Dir2/Dir3');
    expect(normalizeSubfolderPath('   ')).toBeNull();
  });

  it('preserves SQLite indexed images when a directory is temporarily inaccessible (EACCES)', async () => {
    const folderDir = path.join(tmpRoot, 'ProtectedRoot');
    fs.mkdirSync(folderDir, { recursive: true });
    await createPng(path.join(folderDir, 'keep_safe.png'), 40, 40, 90);

    const syncService = new FileSystemSyncService();
    syncService.setDatabase(db);
    const resolved = {
      folder: {
        id: 'f-protected',
        name: 'ProtectedRoot',
        path: folderDir,
        itemCount: 0,
        expanded: true,
        subfolders: [],
      },
      diskPath: folderDir,
      isLocalMediaRoot: false,
    };

    const first = await syncService.reconcileFolder(resolved, db);
    expect(first.added).toBe(1);

    // Simulate OS permission denial on readdirSync
    const origReaddir = fs.readdirSync;
    const spy = vi.spyOn(fs, 'readdirSync').mockImplementation((...args: Parameters<typeof fs.readdirSync>) => {
      if (String(args[0]) === folderDir) {
        const err = new Error('Permission denied') as NodeJS.ErrnoException;
        err.code = 'EACCES';
        throw err;
      }
      return origReaddir(...args);
    });

    try {
      const second = await syncService.reconcileFolder(resolved, db);
      expect(second.deleted).toBe(0);

      const remaining = await db.all('SELECT * FROM images WHERE folder_id = ?', 'f-protected');
      expect(remaining).toHaveLength(1);
    } finally {
      spy.mockRestore();
      await syncService.stopAllWatchers();
    }
  });

  it('prevents stale thumbnail generation tasks from resurrecting deleted images', async () => {
    const folderDir = path.join(tmpRoot, 'ThumbRace');
    fs.mkdirSync(folderDir, { recursive: true });
    const filePath = path.join(folderDir, 'ephemeral.png');
    await createPng(filePath, 48, 48, 120);

    const indexService = new ImageIndexService();
    await indexService.ensureFolderRow({ id: 'f-race', name: 'ThumbRace', path: folderDir }, db);
    const built = indexService.buildImageFromDisk(filePath, 'f-race', 'ThumbRace', folderDir, false)!;
    await indexService.upsertImages('f-race', [built], db);

    // Mark deleted and remove DB record while a thumbnail request might be in flight
    thumbnailTaskQueue.markImageDeleted(built.id);
    await indexService.deleteImageById(built.id, db);

    const thumbService = new ThumbnailService();
    const res = await thumbService.requestThumbnails(
      [{ imageId: built.id, priority: 'CRITICAL', variant: 'grid-320' }],
      1,
      db
    );
    expect(res.results[0].status).toBe('Failed');

    const thumbRows = await db.all('SELECT * FROM thumbnails WHERE image_id = ?', built.id);
    expect(thumbRows).toHaveLength(0);
    thumbnailTaskQueue.clearImageDeletedFlag(built.id);
  });
});
