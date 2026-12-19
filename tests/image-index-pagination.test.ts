import fs from 'fs';
import os from 'os';
import path from 'path';
import { open, type Database } from 'sqlite';
import sqlite3 from 'sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ImageIndexService } from '../electron/main/services/imageIndexService.js';
import '../src/renderer/features/gallery/ImageGrid.js';
import type { ImageGrid } from '../src/renderer/features/gallery/ImageGrid.js';
import { galleryStore } from '../src/renderer/stores/galleryStore.js';
import { inspectorStore } from '../src/renderer/stores/inspectorStore.js';
import { libraryStore } from '../src/renderer/stores/libraryStore.js';
import { uiStore } from '../src/renderer/stores/uiStore.js';
import { ensureTables } from '../src/shared/database/db.js';
import type { ImageCardItem } from '../src/shared/types/domain.js';

describe('ImageIndexService SQL Pagination & Virtualised ImageGrid', () => {
  let tmpRoot = '';
  let dbPath = '';
  let db: Database<sqlite3.Database, sqlite3.Statement>;

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-index-test-'));
    dbPath = path.join(tmpRoot, 'index.db');
    db = await open({ filename: dbPath, driver: sqlite3.Database });
    await db.exec('PRAGMA foreign_keys = ON;');
    await ensureTables(db);
  });

  afterEach(async () => {
    await db.close();
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('executes globally sorted, filtered, and paginated SQL queries accurately', async () => {
    const indexService = new ImageIndexService();
    await indexService.ensureFolderRow({ id: 'f-1', name: 'Photos', path: '/photos' }, db);

    const sampleImages: ImageCardItem[] = [
      {
        id: 'i-1',
        name: 'alpha.png',
        folderName: 'Photos',
        src: '/images/Photos/alpha.png',
        dimensions: '1920×1080',
        width: 1920,
        height: 1080,
        format: 'PNG',
        sizeBytes: 1000,
        mtimeMs: 100,
      },
      {
        id: 'i-2',
        name: 'charlie.webp',
        folderName: 'Photos',
        src: '/images/Photos/charlie.webp',
        dimensions: '3840×2160',
        width: 3840,
        height: 2160,
        format: 'WEBP',
        sizeBytes: 3000,
        mtimeMs: 200,
      },
      {
        id: 'i-3',
        name: 'bravo.jpg',
        folderName: 'Photos',
        src: '/images/Photos/bravo.jpg',
        dimensions: '800×600',
        width: 800,
        height: 600,
        format: 'JPG',
        sizeBytes: 500,
        mtimeMs: 300,
      },
      {
        id: 'i-4',
        name: 'delta.png',
        folderName: 'Photos',
        subfolderName: 'Nested',
        src: '/images/Photos/Nested/delta.png',
        dimensions: '2560×1440',
        width: 2560,
        height: 1440,
        format: 'PNG',
        sizeBytes: 2000,
        mtimeMs: 400,
      },
    ];

    await indexService.upsertImages('f-1', sampleImages, db);

    // Page 1 & Page 2 globally sorted by dimensions DESC across 'all' view
    const page1 = await indexService.queryImagesPage(
      { activeView: 'all', sortOption: 'dimensions', offset: 0, limit: 2 },
      db
    );
    expect(page1.totalCount).toBe(4);
    expect(page1.totalSizeBytes).toBe(6500);
    expect(page1.hasMore).toBe(true);
    expect(page1.items.map((i) => i.name)).toEqual(['charlie.webp', 'delta.png']);

    const page2 = await indexService.queryImagesPage(
      { activeView: 'all', sortOption: 'dimensions', offset: 2, limit: 2 },
      db
    );
    expect(page2.hasMore).toBe(false);
    expect(page2.items.map((i) => i.name)).toEqual(['alpha.png', 'bravo.jpg']);

    // Folder root excludes Nested subfolder; format filter narrows PNG
    const folderRootOnly = await indexService.queryImagesPage(
      { activeView: 'folder', folderId: 'f-1', folderName: 'Photos', formatFilter: 'PNG' },
      db
    );
    expect(folderRootOnly.items.map((i) => i.name)).toEqual(['alpha.png']);
  });

  it('virtualises large libraries cleanly in ImageGrid without mounting thousands of cards simultaneously', async () => {
    document.body.innerHTML = '';
    uiStore.getState().resetUi();
    libraryStore.getState().resetLibrary();
    galleryStore.getState().resetGalleries();
    inspectorStore.getState().resetInspector();

    const element = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(element);
    await element.updateComplete;

    // Generate 400 indexed items with non-Ready thumbnail status (placeholder mode)
    const manyImages: ImageCardItem[] = Array.from({ length: 400 }, (_, i) => ({
      id: `bulk-${i}`,
      name: `photo_${String(i).padStart(4, '0')}.jpg`,
      folderName: 'Archive',
      src: `/images/Archive/photo_${i}.jpg`,
      dimensions: '1920×1080',
      width: 1920,
      height: 1080,
      format: 'JPG',
      thumbnailStatus: 'Missing',
    }));

    element.allImages = manyImages;
    // Simulate a realistic 600px x 960px desktop viewport height/width on the component
    (element as unknown as { viewportHeight: number; containerWidth: number }).viewportHeight = 600;
    (element as unknown as { viewportHeight: number; containerWidth: number }).containerWidth = 960;
    element.requestUpdate();
    await element.updateComplete;

    const mountedCards = element.querySelectorAll('[data-image-card]');
    expect(mountedCards.length).toBeGreaterThan(0);
    expect(mountedCards.length).toBeLessThan(80);
    // Should render placeholder instead of eager full-resolution <img> for Missing thumbnails
    expect(element.querySelectorAll('[data-thumb-status="Missing"]').length).toBe(
      mountedCards.length
    );
    expect(element.querySelector('#current-item-count')?.textContent?.trim()).toBe('Showing 400 items');
  });
});
