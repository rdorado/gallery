import fs from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import { open, type Database } from 'sqlite';
import sqlite3 from 'sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scanExternalDirectory } from '../electron/main/services/fileScanner.js';
import { FileSystemSyncService } from '../electron/main/services/fileSystemSyncService.js';
import { GalleryDataService } from '../electron/main/services/galleryDataService.js';
import { ImageIndexService } from '../electron/main/services/imageIndexService.js';
import { thumbnailCacheService } from '../electron/main/services/thumbnailCacheService.js';
import { ensureTables } from '../src/shared/database/db.js';
import { runMigrations } from '../src/shared/database/migrations.js';
import { repairImageOwnershipAndDuplicates } from '../src/shared/database/repairImageOwnership.js';
import '../src/renderer/features/explorer/AppSidebar.js';
import type { AppSidebar } from '../src/renderer/features/explorer/AppSidebar.js';
import '../src/renderer/features/gallery/ImageGrid.js';
import type { ImageGrid } from '../src/renderer/features/gallery/ImageGrid.js';
import { platformBridge } from '../src/renderer/services/bridge.js';
import { selectFilteredImages } from '../src/renderer/services/imageSelector.js';
import { galleryStore } from '../src/renderer/stores/galleryStore.js';
import { inspectorStore } from '../src/renderer/stores/inspectorStore.js';
import { libraryStore } from '../src/renderer/stores/libraryStore.js';
import { uiStore } from '../src/renderer/stores/uiStore.js';
import type { ImageCardItem, PaginatedImagesResult } from '../src/shared/types/domain.js';

async function createPng(filePath: string, width = 32, height = 32, r = 100): Promise<void> {
  await sharp({
    create: { width, height, channels: 3, background: { r, g: 130, b: 200 } },
  })
    .png()
    .toFile(filePath);
}

async function createParentChildFixture(tmpRoot: string) {
  const parentDir = path.join(tmpRoot, 'GalleryRoot', 'Parent');
  const childADir = path.join(parentDir, 'ChildA');
  const childBDir = path.join(parentDir, 'ChildB');
  fs.mkdirSync(childADir, { recursive: true });
  fs.mkdirSync(childBDir, { recursive: true });

  await Promise.all([
    createPng(path.join(parentDir, 'parent01.png'), 32, 32, 20),
    createPng(path.join(parentDir, 'parent02.png'), 32, 32, 40),
    createPng(path.join(childADir, 'childA01.png'), 32, 32, 80),
    createPng(path.join(childADir, 'childA02.png'), 32, 32, 100),
    createPng(path.join(childADir, 'childA03.png'), 32, 32, 120),
    createPng(path.join(childBDir, 'childB01.png'), 32, 32, 180),
    createPng(path.join(childBDir, 'childB02.png'), 32, 32, 200),
  ]);

  return { parentDir, childADir, childBDir };
}

describe('Parent / Child Image Ownership & Duplicate Prevention', () => {
  let tmpRoot = '';
  let dbPath = '';
  let db: Database<sqlite3.Database, sqlite3.Statement>;

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-ownership-test-'));
    dbPath = path.join(tmpRoot, 'ownership.db');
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
    vi.restoreAllMocks();
    await db.close();
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('shows strictly direct images for Parent (2), ChildA (3), and ChildB (2) across SQLite, query, selector, and UI', async () => {
    const { parentDir } = await createParentChildFixture(tmpRoot);
    const gds = new GalleryDataService();
    const indexService = new ImageIndexService();

    const imported = await gds.registerDirectoryImport(scanExternalDirectory(parentDir), db);
    const parentFolder = imported.folder!;

    // SQLite must contain exactly 7 unique physical images with exact subfolder ownership
    const totalRows = await db.all<Array<{ name: string; folder_id: string; subfolder_name: string | null }>>(
      'SELECT name, folder_id, subfolder_name FROM images ORDER BY name'
    );
    expect(totalRows).toHaveLength(7);
    expect(totalRows.filter((r) => r.subfolder_name === null).map((r) => r.name)).toEqual([
      'parent01.png',
      'parent02.png',
    ]);
    expect(totalRows.filter((r) => r.subfolder_name === 'ChildA').map((r) => r.name)).toEqual([
      'childA01.png',
      'childA02.png',
      'childA03.png',
    ]);
    expect(totalRows.filter((r) => r.subfolder_name === 'ChildB').map((r) => r.name)).toEqual([
      'childB01.png',
      'childB02.png',
    ]);

    // Direct-folder SQL queries must never leak child images into Parent
    const parentRes = await indexService.queryImagesPage(
      { activeView: 'folder', folderId: parentFolder.id, folderName: 'Parent', subfolderName: null, limit: 100 },
      db
    );
    const childARes = await indexService.queryImagesPage(
      { activeView: 'folder', folderId: parentFolder.id, folderName: 'Parent', subfolderName: 'ChildA', limit: 100 },
      db
    );
    const childBRes = await indexService.queryImagesPage(
      { activeView: 'folder', folderId: parentFolder.id, folderName: 'Parent', subfolderName: 'ChildB', limit: 100 },
      db
    );

    expect(parentRes.items.map((i) => i.name)).toEqual(['parent01.png', 'parent02.png']);
    expect(parentRes.totalCount).toBe(2);
    expect(childARes.items.map((i) => i.name)).toEqual(['childA01.png', 'childA02.png', 'childA03.png']);
    expect(childARes.totalCount).toBe(3);
    expect(childBRes.items.map((i) => i.name)).toEqual(['childB01.png', 'childB02.png']);
    expect(childBRes.totalCount).toBe(2);

    // Search while inside Parent must NOT pull in ChildA or ChildB images
    const searchChildInParent = await indexService.queryImagesPage(
      {
        activeView: 'folder',
        folderId: parentFolder.id,
        folderName: 'Parent',
        subfolderName: null,
        searchQuery: 'childA',
        limit: 100,
      },
      db
    );
    expect(searchChildInParent.totalCount).toBe(0);

    // End-to-end AppSidebar -> ImageGrid rendering
    const sidebar = document.createElement('app-sidebar') as AppSidebar;
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(sidebar);
    document.body.appendChild(grid);
    await sidebar.updateComplete;
    await grid.updateComplete;

    sidebar.folders = [parentFolder];
    grid.allImages = imported.images;
    await sidebar.updateComplete;
    await grid.updateComplete;

    const childANode = parentFolder.subfolders!.find((s) => s.name === 'ChildA')!;
    const childBNode = parentFolder.subfolders!.find((s) => s.name === 'ChildB')!;

    (sidebar.querySelector(`#folder-item-${parentFolder.id}`) as HTMLElement).click();
    await grid.updateComplete;
    expect(grid.querySelectorAll('[data-image-card]').length).toBe(2);
    expect(grid.querySelector('#current-item-count')?.textContent?.trim()).toBe('Showing 2 items');

    (sidebar.querySelector(`#subfolder-item-${childANode.id}`) as HTMLElement).click();
    await grid.updateComplete;
    expect(grid.querySelectorAll('[data-image-card]').length).toBe(3);
    expect(grid.querySelector('#current-item-count')?.textContent?.trim()).toBe('Showing 3 items');

    (sidebar.querySelector(`#subfolder-item-${childBNode.id}`) as HTMLElement).click();
    await grid.updateComplete;
    expect(grid.querySelectorAll('[data-image-card]').length).toBe(2);
    expect(grid.querySelector('#current-item-count')?.textContent?.trim()).toBe('Showing 2 items');

    await gds.shutdown();
  });

  it('prevents duplicate rows when re-indexing or upserting the same physical path with a different ID', async () => {
    const { parentDir, childADir } = await createParentChildFixture(tmpRoot);
    const indexService = new ImageIndexService();
    const syncService = new FileSystemSyncService();
    syncService.setDatabase(db);

    const folderId = 'f-parent-dedupe';
    await indexService.ensureFolderRow({ id: folderId, name: 'Parent', path: parentDir }, db);

    const childFile = path.join(childADir, 'childA01.png');
    // First insert with a legacy upload-style ID and even an incorrect missing subfolderName
    await indexService.upsertImages(
      folderId,
      [
        {
          id: 'img-legacy-upload-childA01',
          name: 'childA01.png',
          folderId,
          folderName: 'Parent',
          subfolderName: undefined,
          src: `media://external/${encodeURIComponent(childFile)}`,
          absolutePath: childFile,
          dimensions: '32×32',
          format: 'PNG',
          isFavorite: false,
        },
      ],
      db
    );

    // Upsert again using buildImageFromDisk (different hash-based ID)
    const built = indexService.buildImageFromDisk(childFile, folderId, 'Parent', parentDir, false)!;
    expect(built.id).not.toBe('img-legacy-upload-childA01');
    await indexService.upsertImages(folderId, [built], db);

    // Reconcile the entire folder twice
    await syncService.reconcileFolder(
      {
        folder: { id: folderId, name: 'Parent', path: parentDir, itemCount: 0, expanded: true },
        diskPath: parentDir,
        isLocalMediaRoot: false,
      },
      db
    );
    await syncService.reconcileFolder(
      {
        folder: { id: folderId, name: 'Parent', path: parentDir, itemCount: 0, expanded: true },
        diskPath: parentDir,
        isLocalMediaRoot: false,
      },
      db
    );

    const rows = await db.all<Array<{ id: string; subfolder_name: string | null }>>(
      'SELECT id, subfolder_name FROM images WHERE absolute_path = ?',
      path.resolve(childFile)
    );
    expect(rows).toHaveLength(1);
    // Derived canonical subfolder must be 'ChildA', never NULL
    expect(rows[0].subfolder_name).toBe('ChildA');
    // Legacy ID is preserved to keep user metadata intact
    expect(rows[0].id).toBe('img-legacy-upload-childA01');

    // Direct raw SQL duplicate insert must be rejected by idx_images_unique_abs_path
    await expect(
      db.run(
        `INSERT INTO images (id, name, folder_id, absolute_path, subfolder_name)
         VALUES ('img-dup-forced', 'childA01.png', ?, ?, 'ChildA')`,
        folderId,
        path.resolve(childFile)
      )
    ).rejects.toThrow();

    await syncService.stopAllWatchers();
  });

  it('repairs corrupted duplicate SQLite records and wrong parent ownership while preserving user metadata', async () => {
    const { parentDir, childADir } = await createParentChildFixture(tmpRoot);
    const childFile = path.resolve(path.join(childADir, 'childA01.png'));

    // Build a pre-v4 legacy DB with duplicate rows and a child image mis-assigned to Parent (subfolder_name = NULL)
    const legacyPath = path.join(tmpRoot, 'legacy-corrupt.db');
    const legacyDb = await open({ filename: legacyPath, driver: sqlite3.Database });
    await legacyDb.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE folders (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        path TEXT,
        item_count INTEGER DEFAULT 0,
        expanded INTEGER DEFAULT 1,
        subfolders_json TEXT DEFAULT '[]',
        sort_order INTEGER DEFAULT 0
      );
      CREATE TABLE galleries (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        item_count INTEGER DEFAULT 0,
        color_class TEXT DEFAULT 'text-indigo-400',
        sort_order INTEGER DEFAULT 0
      );
      CREATE TABLE images (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        relative_path TEXT,
        folder_id TEXT,
        FOREIGN KEY (folder_id) REFERENCES folders (id) ON DELETE CASCADE
      );
      CREATE TABLE gallery_image (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        gallery_id TEXT NOT NULL,
        image_id TEXT NOT NULL,
        UNIQUE(gallery_id, image_id)
      );
      CREATE TABLE tags (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE);
      CREATE TABLE image_tags (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tag_id TEXT NOT NULL,
        image_id TEXT NOT NULL,
        UNIQUE(tag_id, image_id)
      );
      CREATE TABLE favorites (
        image_id TEXT PRIMARY KEY,
        image_name TEXT,
        relative_path TEXT,
        folder_id TEXT
      );
      CREATE TABLE schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Apply v1-v3 migrations first so we can simulate corrupted pre-v4 rows
    await legacyDb.exec(`
      ALTER TABLE images ADD COLUMN absolute_path TEXT;
      ALTER TABLE images ADD COLUMN extension TEXT;
      ALTER TABLE images ADD COLUMN size_bytes INTEGER DEFAULT 0;
      ALTER TABLE images ADD COLUMN mtime_ms REAL DEFAULT 0;
      ALTER TABLE images ADD COLUMN width INTEGER;
      ALTER TABLE images ADD COLUMN height INTEGER;
      ALTER TABLE images ADD COLUMN dimensions TEXT DEFAULT '1920×1080';
      ALTER TABLE images ADD COLUMN format TEXT DEFAULT 'PNG';
      ALTER TABLE images ADD COLUMN subfolder_name TEXT;
      ALTER TABLE images ADD COLUMN indexing_status TEXT DEFAULT 'Indexed';
      ALTER TABLE images ADD COLUMN last_verified_at DATETIME;
      CREATE TABLE thumbnails (
        id TEXT PRIMARY KEY,
        image_id TEXT NOT NULL,
        variant TEXT NOT NULL DEFAULT 'grid-320',
        cache_path TEXT NOT NULL,
        source_size_bytes INTEGER DEFAULT 0,
        source_mtime_ms REAL DEFAULT 0,
        generator_version INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'Missing',
        format TEXT NOT NULL DEFAULT 'webp',
        width INTEGER,
        height INTEGER,
        byte_size INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        last_accessed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        error_message TEXT,
        FOREIGN KEY (image_id) REFERENCES images (id) ON DELETE CASCADE,
        UNIQUE(image_id, variant)
      );
      INSERT INTO schema_migrations (version, name) VALUES (1, '001'), (2, '002'), (3, '003');
    `);

    await legacyDb.run(
      `INSERT INTO folders (id, name, path) VALUES ('f-parent', 'Parent', ?)`,
      parentDir
    );
    // Corrupted duplicate row #1: child file mis-assigned to Parent with NULL subfolder_name (has favorite + tag)
    await legacyDb.run(
      `INSERT INTO images (id, name, folder_id, absolute_path, subfolder_name)
       VALUES ('dup-a', 'childA01.png', 'f-parent', ?, NULL)`,
      childFile
    );
    // Corrupted duplicate row #2: same physical path with subfolder_name = 'ChildA' (has gallery + Ready thumb)
    await legacyDb.run(
      `INSERT INTO images (id, name, folder_id, absolute_path, subfolder_name)
       VALUES ('dup-b', 'childA01.png', 'f-parent', ?, 'ChildA')`,
      childFile
    );
    // Also a normal parent file with dirty subfolder_name '.'
    await legacyDb.run(
      `INSERT INTO images (id, name, folder_id, absolute_path, subfolder_name)
       VALUES ('p-1', 'parent01.png', 'f-parent', ?, '.')`,
      path.resolve(path.join(parentDir, 'parent01.png'))
    );

    await legacyDb.run(`INSERT INTO favorites (image_id, image_name) VALUES ('dup-a', 'childA01.png')`);
    await legacyDb.run(`INSERT INTO tags (id, name) VALUES ('t-1', 'nature')`);
    await legacyDb.run(`INSERT INTO image_tags (tag_id, image_id) VALUES ('t-1', 'dup-a')`);
    await legacyDb.run(`INSERT INTO galleries (id, name) VALUES ('g-1', 'Best')`);
    await legacyDb.run(`INSERT INTO gallery_image (gallery_id, image_id) VALUES ('g-1', 'dup-b')`);
    await legacyDb.run(
      `INSERT INTO thumbnails (id, image_id, variant, cache_path, status) VALUES ('th-b', 'dup-b', 'grid-320', '/tmp/b.webp', 'Ready')`
    );

    // Run migration 004 automatically via runMigrations
    await runMigrations(legacyDb);

    // Must be cleanly repaired to 1 row for childA01.png with subfolder_name = 'ChildA'
    const childRows = await legacyDb.all<Array<{ id: string; folder_id: string; subfolder_name: string | null }>>(
      'SELECT id, folder_id, subfolder_name FROM images WHERE absolute_path = ?',
      childFile
    );
    expect(childRows).toHaveLength(1);
    expect(childRows[0].folder_id).toBe('f-parent');
    expect(childRows[0].subfolder_name).toBe('ChildA');
    const survivorId = childRows[0].id;

    // ALL metadata must be preserved on survivor
    expect(await legacyDb.get('SELECT * FROM favorites WHERE image_id = ?', survivorId)).toBeDefined();
    expect(await legacyDb.get('SELECT * FROM image_tags WHERE image_id = ? AND tag_id = ?', survivorId, 't-1')).toBeDefined();
    expect(await legacyDb.get('SELECT * FROM gallery_image WHERE image_id = ? AND gallery_id = ?', survivorId, 'g-1')).toBeDefined();
    expect(await legacyDb.get('SELECT * FROM thumbnails WHERE image_id = ? AND status = ?', survivorId, 'Ready')).toBeDefined();

    // Parent direct query must return ONLY parent01.png (not childA01.png!)
    const indexService = new ImageIndexService();
    const parentDirect = await indexService.queryImagesPage(
      { activeView: 'folder', folderId: 'f-parent', folderName: 'Parent', subfolderName: null, limit: 50 },
      legacyDb
    );
    expect(parentDirect.items.map((i) => i.name)).toEqual(['parent01.png']);

    // Re-running repair must be idempotent
    const secondRepair = await repairImageOwnershipAndDuplicates(legacyDb);
    expect(secondRepair.duplicateRowsRemoved).toBe(0);
    expect(secondRepair.ownershipRowsUpdated).toBe(0);
    expect(secondRepair.subfolderRowsNormalized).toBe(0);

    await legacyDb.close();
  });

  it('keeps nested registered root folders (Parent + Parent/ChildA) strictly disjoint with single canonical ownership', async () => {
    const { parentDir, childADir } = await createParentChildFixture(tmpRoot);
    const gds = new GalleryDataService();
    const indexService = new ImageIndexService();
    const syncService = new FileSystemSyncService();
    syncService.setDatabase(db);

    // Order 1: register Parent first, then ChildA separately
    const parentImport = await gds.registerDirectoryImport(scanExternalDirectory(parentDir), db);
    const childAImport = await gds.registerDirectoryImport(scanExternalDirectory(childADir), db);
    const parentFolder = parentImport.folder!;
    const childAFolder = childAImport.folder!;

    // Reconcile Parent again — must NOT steal ChildA's images back
    await syncService.reconcileFolder(
      { folder: parentFolder, diskPath: parentDir, isLocalMediaRoot: false },
      db
    );

    const allRows = await db.all<Array<{ name: string; folder_id: string; subfolder_name: string | null }>>(
      'SELECT name, folder_id, subfolder_name FROM images ORDER BY name'
    );
    expect(allRows).toHaveLength(7);

    const parentDirect = await indexService.queryImagesPage(
      { activeView: 'folder', folderId: parentFolder.id, folderName: 'Parent', subfolderName: null, limit: 50 },
      db
    );
    const childADirect = await indexService.queryImagesPage(
      { activeView: 'folder', folderId: childAFolder.id, folderName: 'ChildA', subfolderName: null, limit: 50 },
      db
    );
    const childBDirect = await indexService.queryImagesPage(
      { activeView: 'folder', folderId: parentFolder.id, folderName: 'Parent', subfolderName: 'ChildB', limit: 50 },
      db
    );

    expect(parentDirect.items.map((i) => i.name)).toEqual(['parent01.png', 'parent02.png']);
    expect(childADirect.items.map((i) => i.name)).toEqual(['childA01.png', 'childA02.png', 'childA03.png']);
    expect(childBDirect.items.map((i) => i.name)).toEqual(['childB01.png', 'childB02.png']);

    // Parent must NOT list ChildA in its subfolders once ChildA is separately registered
    const refreshedParent = await db.get<{ subfolders_json: string }>(
      'SELECT subfolders_json FROM folders WHERE id = ?',
      parentFolder.id
    );
    const subNames = JSON.parse(refreshedParent!.subfolders_json).map((s: { name: string }) => s.name);
    expect(subNames).toEqual(['ChildB']);

    await syncService.stopAllWatchers();
    await gds.shutdown();
  });

  it('prevents stale rapid folder switching (Parent -> ChildA -> Parent) and duplicate live sync events', async () => {
    const parentImgs: ImageCardItem[] = [
      { id: 'p1', name: 'parent01.png', folderId: 'f-p', folderName: 'Parent', src: '/p1.png', absolutePath: '/root/Parent/parent01.png', dimensions: '10×10', format: 'PNG', isFavorite: false },
      { id: 'p2', name: 'parent02.png', folderId: 'f-p', folderName: 'Parent', src: '/p2.png', absolutePath: '/root/Parent/parent02.png', dimensions: '10×10', format: 'PNG', isFavorite: false },
    ];
    const childAImgs: ImageCardItem[] = [
      { id: 'a1', name: 'childA01.png', folderId: 'f-p', folderName: 'Parent', subfolderName: 'ChildA', src: '/a1.png', absolutePath: '/root/Parent/ChildA/childA01.png', dimensions: '10×10', format: 'PNG', isFavorite: false },
      { id: 'a2', name: 'childA02.png', folderId: 'f-p', folderName: 'Parent', subfolderName: 'ChildA', src: '/a2.png', absolutePath: '/root/Parent/ChildA/childA02.png', dimensions: '10×10', format: 'PNG', isFavorite: false },
    ];

    let resolveChild!: (res: PaginatedImagesResult) => void;
    vi.spyOn(platformBridge, 'queryImages').mockImplementation((q) => {
      if (q.subfolderName === 'ChildA') {
        return new Promise((resolve) => {
          resolveChild = resolve;
        });
      }
      return Promise.resolve({
        items: parentImgs,
        totalCount: 2,
        totalSizeBytes: 20,
        offset: 0,
        limit: 100,
        hasMore: false,
      });
    });

    // 1. Select Parent
    libraryStore.getState().setSelection({ activeView: 'folder', folderId: 'f-p', folderName: 'Parent', subfolderName: null });
    const p1 = libraryStore.getState().loadImagesPage({ activeView: 'folder', folderId: 'f-p', folderName: 'Parent', subfolderName: null }, true);
    await p1;

    // 2. Immediately switch to ChildA (slow response)
    libraryStore.getState().setSelection({ activeView: 'folder', folderId: 'f-p', folderName: 'Parent', subfolderName: 'ChildA' });
    const childPromise = libraryStore.getState().loadImagesPage({ activeView: 'folder', folderId: 'f-p', folderName: 'Parent', subfolderName: 'ChildA' }, true);

    // 3. Immediately switch back to Parent
    libraryStore.getState().setSelection({ activeView: 'folder', folderId: 'f-p', folderName: 'Parent', subfolderName: null });
    await libraryStore.getState().loadImagesPage({ activeView: 'folder', folderId: 'f-p', folderName: 'Parent', subfolderName: null }, true);

    // Stale ChildA response arrives late — MUST be discarded
    resolveChild({
      items: childAImgs,
      totalCount: 2,
      totalSizeBytes: 20,
      offset: 0,
      limit: 100,
      hasMore: false,
    });
    const childOut = await childPromise;
    expect(childOut?.applied).toBe(false);
    expect(libraryStore.getState().allImages.map((i) => i.name)).toEqual(['parent01.png', 'parent02.png']);

    // Duplicate file-added event with a different ID but identical absolutePath must be ignored
    libraryStore.getState().applySyncEvent({
      type: 'file-added',
      folderId: 'f-p',
      folderName: 'Parent',
      image: { ...parentImgs[0], id: 'p1-dup-id' },
    });
    // ChildA file-added event while viewing Parent must be ignored
    libraryStore.getState().applySyncEvent({
      type: 'file-added',
      folderId: 'f-p',
      folderName: 'Parent',
      image: childAImgs[0],
    });
    expect(libraryStore.getState().allImages).toHaveLength(2);

    // Selector must also keep only direct Parent images
    const filtered = selectFilteredImages({
      allImages: [...parentImgs, ...childAImgs],
      activeView: 'folder',
      selectedFolderId: 'f-p',
      selectedFolderName: 'Parent',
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
    expect(filtered.map((i) => i.name)).toEqual(['parent01.png', 'parent02.png']);
  });
});
