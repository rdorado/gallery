import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanDatabase,
  DEFAULT_GALLERIES,
  getAllFolders,
  getAllGalleries,
  getDb,
  getGalleryImageRelations,
  removeGalleryImageRelation,
  saveAllGalleries,
  saveGalleryImageRelation,
  type SqliteDb,
} from '../src/shared/database/db.js';
import { galleryStore } from '../src/renderer/stores/galleryStore.js';
import { libraryStore } from '../src/renderer/stores/libraryStore.js';
import { platformBridge } from '../src/renderer/services/bridge.js';
import type { ImageCardItem } from '../src/shared/types/domain.js';

describe('Clean Initial Database State, Category Counts & Windows Builder', () => {
  let tmpDir = '';
  let dbPath = '';
  let db: SqliteDb | null = null;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-clean-state-'));
    dbPath = path.join(tmpDir, 'gallery.db');
    galleryStore.getState().resetGalleries();
    libraryStore.getState().resetLibrary();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (db) {
      await db.close();
      db = null;
    }
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('creates gallery.db automatically when missing with zero default galleries, folders, or images', async () => {
    expect(fs.existsSync(dbPath)).toBe(false);
    db = await getDb(dbPath);
    expect(fs.existsSync(dbPath)).toBe(true);

    expect(DEFAULT_GALLERIES).toEqual([]);
    const galleries = await getAllGalleries(db);
    const folders = await getAllFolders(db);
    const imagesRow = await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM images');
    const favoritesRow = await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM favorites');
    const tagsRow = await db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM tags');

    expect(galleries).toEqual([]);
    expect(folders).toEqual([]);
    expect(imagesRow?.cnt).toBe(0);
    expect(favoritesRow?.cnt).toBe(0);
    expect(tagsRow?.cnt).toBe(0);

    for (const removed of [
      'Featured Highlights',
      'Cyberpunk Collection',
      'Architectural Gems',
      'Fine Art Portfolio',
    ]) {
      expect(galleries.some((g) => g.name === removed)).toBe(false);
    }

    // cleanDatabase should also leave galleries completely empty
    await saveAllGalleries(
      [{ id: 'gal-temp', name: 'Temp', itemCount: 0, colorClass: 'text-indigo-400' }],
      db
    );
    await cleanDatabase(db);
    expect(await getAllGalleries(db)).toEqual([]);
  });

  it('updates gallery counts authoritatively in SQLite on add, remove, and image deletion while preserving folder_id', async () => {
    db = await getDb(dbPath);

    await db.run(
      `INSERT INTO folders (id, name, path, item_count, expanded, subfolders_json, sort_order)
       VALUES ('folder-real-1', 'Vacation', '/tmp/Vacation', 1, 1, '[]', 0)`
    );
    await db.run(
      `INSERT INTO images (id, name, relative_path, folder_id)
       VALUES ('img-vac-1', 'beach.png', '/images/Vacation/beach.png', 'folder-real-1')`
    );
    await saveAllGalleries(
      [{ id: 'gal-travel', name: 'Travel', itemCount: 0, colorClass: 'text-cyan-400' }],
      db
    );

    // Add photo to category (omitting folderId intentionally to verify real folder_id is preserved)
    const rel = await saveGalleryImageRelation(
      'Travel',
      { id: 'img-vac-1', name: 'beach.png', folderName: 'Vacation', src: '/images/Vacation/beach.png' },
      db
    );
    expect(rel.folderId).toBe('folder-real-1');
    expect(rel.itemCount).toBe(1);

    const foldersAfterAdd = await getAllFolders(db);
    expect(foldersAfterAdd).toHaveLength(1);

    let galleries = await getAllGalleries(db);
    expect(galleries.find((g) => g.id === 'gal-travel')?.itemCount).toBe(1);

    // Adding the same photo again does not double-count
    const dupRel = await saveGalleryImageRelation(
      'Travel',
      { id: 'img-vac-1', name: 'beach.png', folderName: 'Vacation', src: '/images/Vacation/beach.png' },
      db
    );
    expect(dupRel.itemCount).toBe(1);

    // Removing the photo decrements count to 0
    await removeGalleryImageRelation('Travel', 'img-vac-1', db);
    galleries = await getAllGalleries(db);
    expect(galleries.find((g) => g.id === 'gal-travel')?.itemCount).toBe(0);

    // Re-add then delete the image row directly (simulating disk delete cascade)
    await saveGalleryImageRelation(
      'Travel',
      { id: 'img-vac-1', name: 'beach.png', folderName: 'Vacation', src: '/images/Vacation/beach.png' },
      db
    );
    await db.run('DELETE FROM images WHERE id = ?', 'img-vac-1');
    galleries = await getAllGalleries(db);
    expect(galleries.find((g) => g.id === 'gal-travel')?.itemCount).toBe(0);
    expect(await getGalleryImageRelations(db)).toHaveLength(0);
  });

  it('galleryStore starts empty, updates counts immediately, and serializes persistence before relation reload', async () => {
    expect(galleryStore.getState().galleries).toEqual([]);

    const callOrder: string[] = [];
    let backendGalleries = [
      { id: 'gal-cat', name: 'Favorites Set', itemCount: 0, colorClass: 'text-indigo-400' },
    ];
    let backendRelations: Array<{
      gallery_id: string;
      gallery_name: string;
      image_id: string;
      image_name: string;
      relative_path: string;
      folder_id?: string;
    }> = [];

    vi.spyOn(platformBridge, 'saveGalleries').mockImplementation(async (galleries) => {
      callOrder.push('saveGalleries:start');
      await new Promise((r) => setTimeout(r, 25));
      backendGalleries = galleries.map((g) => ({ ...g }));
      callOrder.push('saveGalleries:end');
    });

    vi.spyOn(platformBridge, 'addGalleryImageRelation').mockImplementation(
      async (galleryName, image) => {
        callOrder.push(`addRelation:${galleryName}`);
        const gal = backendGalleries.find((g) => g.name.toLowerCase() === galleryName.toLowerCase());
        if (gal) {
          gal.itemCount += 1;
          backendRelations.push({
            gallery_id: gal.id,
            gallery_name: gal.name,
            image_id: image.id,
            image_name: image.name,
            relative_path: image.src,
            folder_id: image.folderId,
          });
        }
      }
    );

    vi.spyOn(platformBridge, 'getGalleries').mockImplementation(async () => {
      callOrder.push('getGalleries');
      return backendGalleries.map((g) => ({ ...g }));
    });

    vi.spyOn(platformBridge, 'getGalleryRelations').mockImplementation(async () => {
      callOrder.push('getGalleryRelations');
      return [...backendRelations];
    });

    const sampleImg: ImageCardItem = {
      id: 'img-101',
      name: 'alpine.jpg',
      folderId: 'f-alps',
      folderName: 'Alps',
      src: '/images/Alps/alpine.jpg',
      dimensions: '1920×1080',
      format: 'JPG',
    };

    const created = galleryStore.getState().createGallery('Mountains');
    expect(created).not.toBeNull();
    expect(galleryStore.getState().galleries[0].itemCount).toBe(0);

    // Immediately assign image before persistGalleries finishes
    galleryStore.getState().setImageGalleries(sampleImg, ['Mountains']);

    // Optimistic state updates immediately for both sidebar count and relation filter
    expect(galleryStore.getState().galleries[0].itemCount).toBe(1);
    expect(galleryStore.getState().galleryRelations).toHaveLength(1);

    await new Promise((r) => setTimeout(r, 80));

    // Persistence happened strictly in order before backend refresh
    expect(callOrder[0]).toBe('saveGalleries:start');
    expect(callOrder[1]).toBe('saveGalleries:end');
    expect(callOrder[2]).toBe('addRelation:Mountains');
    expect(callOrder).toContain('getGalleries');
    expect(galleryStore.getState().galleries[0].itemCount).toBe(1);
    expect(galleryStore.getState().galleryRelations).toHaveLength(1);
  });

  it('configures Windows Electron Forge build scripts, Squirrel maker, DLL unpacking, and multi-size ICO icon', () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
    expect(pkg.scripts['build:win']).toBeTruthy();
    expect(pkg.scripts['build:win:portable']).toBeTruthy();
    expect(pkg.scripts['win:validate']).toBeTruthy();
    expect(pkg.scripts['win:icon']).toBeTruthy();
    expect(pkg.devDependencies['@electron-forge/maker-squirrel']).toBeTruthy();

    const forgeSrc = fs.readFileSync(path.resolve(process.cwd(), 'forge.config.cjs'), 'utf8');
    expect(forgeSrc).toContain('@electron-forge/maker-squirrel');
    expect(forgeSrc).toContain("'win32'");
    expect(forgeSrc).toContain('dll');
    expect(forgeSrc).toContain('resources/gallery.ico');

    const icoPath = path.resolve(process.cwd(), 'resources/gallery.ico');
    expect(fs.existsSync(icoPath)).toBe(true);
    const icoBuf = fs.readFileSync(icoPath);
    expect(icoBuf.readUInt16LE(0)).toBe(0);
    expect(icoBuf.readUInt16LE(2)).toBe(1);
    expect(icoBuf.readUInt16LE(4)).toBeGreaterThanOrEqual(4);
  });
});
