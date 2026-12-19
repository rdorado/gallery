import fs from 'fs';
import os from 'os';
import path from 'path';
import { open, type Database } from 'sqlite';
import sqlite3 from 'sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImageIndexService } from '../electron/main/services/imageIndexService.js';
import '../src/renderer/features/gallery/ImageGrid.js';
import type { ImageGrid } from '../src/renderer/features/gallery/ImageGrid.js';
import { platformBridge } from '../src/renderer/services/bridge.js';
import { selectFilteredImages } from '../src/renderer/services/imageSelector.js';
import { galleryStore } from '../src/renderer/stores/galleryStore.js';
import { inspectorStore } from '../src/renderer/stores/inspectorStore.js';
import { libraryStore } from '../src/renderer/stores/libraryStore.js';
import { uiStore } from '../src/renderer/stores/uiStore.js';
import { ensureTables } from '../src/shared/database/db.js';
import type { ImageCardItem, PaginatedImagesResult } from '../src/shared/types/domain.js';

function makeBulkImages(count: number, folderId = 'f-bulk', folderName = 'Bulk'): ImageCardItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `img-${String(i).padStart(5, '0')}`,
    name: i % 5 === 0 ? 'duplicate_name.jpg' : `photo_${String(i).padStart(5, '0')}.jpg`,
    folderId,
    folderName,
    src: `/images/${folderName}/photo_${i}.jpg`,
    dimensions: i % 3 === 0 ? '1920×1080' : '1280×720',
    width: i % 3 === 0 ? 1920 : 1280,
    height: i % 3 === 0 ? 1080 : 720,
    format: i % 2 === 0 ? 'JPG' : 'PNG',
    sizeBytes: 1000 + i,
    mtimeMs: 1700000000000 + i,
    thumbnailStatus: 'Missing',
  }));
}

describe('ImageGrid Scale, Pagination Determinism, Virtualisation & Race Conditions', () => {
  let tmpRoot = '';
  let dbPath = '';
  let db: Database<sqlite3.Database, sqlite3.Statement>;

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-grid-scale-'));
    dbPath = path.join(tmpRoot, 'scale.db');
    db = await open({ filename: dbPath, driver: sqlite3.Database });
    await db.exec('PRAGMA foreign_keys = ON;');
    await ensureTables(db);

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

  it('paginates deterministically with zero duplicates or omissions even with duplicate names, dimensions, and formats', async () => {
    const indexService = new ImageIndexService();
    await indexService.ensureFolderRow({ id: 'f-dup', name: 'DupSet', path: '/dup' }, db);
    const items = makeBulkImages(1000, 'f-dup', 'DupSet');
    await indexService.upsertImages('f-dup', items, db);

    for (const sortOption of ['name-asc', 'name-desc', 'dimensions', 'format'] as const) {
      const seenIds: string[] = [];
      let offset = 0;
      const limit = 137; // Odd page size to stress boundary conditions

      while (true) {
        const page = await indexService.queryImagesPage(
          { activeView: 'folder', folderId: 'f-dup', folderName: 'DupSet', sortOption, offset, limit },
          db
        );
        expect(page.totalCount).toBe(1000);
        seenIds.push(...page.items.map((i) => i.id));
        offset += page.items.length;
        if (!page.hasMore) break;
      }

      expect(seenIds).toHaveLength(1000);
      expect(new Set(seenIds).size).toBe(1000);

      // Re-running the same page query must return the exact same order
      const repeatCheck = await indexService.queryImagesPage(
        { activeView: 'folder', folderId: 'f-dup', folderName: 'DupSet', sortOption, offset: 0, limit: 137 },
        db
      );
      expect(repeatCheck.items.map((i) => i.id)).toEqual(seenIds.slice(0, 137));
    }
  });

  it('selectFilteredImages sorts deterministically with secondary id tie-breaker without mutating input arrays', () => {
    const input = makeBulkImages(200);
    const snapshotIds = input.map((i) => i.id);

    const sortedA = selectFilteredImages({
      allImages: input,
      activeView: 'all',
      selectedFolderId: null,
      selectedFolderName: null,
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

    const sortedB = selectFilteredImages({
      allImages: [...input].reverse(),
      activeView: 'all',
      selectedFolderId: null,
      selectedFolderName: null,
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

    expect(input.map((i) => i.id)).toEqual(snapshotIds);
    expect(sortedA.map((i) => i.id)).toEqual(sortedB.map((i) => i.id));
  });

  it.each([0, 1, 10, 50, 100, 500, 1000, 10000])(
    'renders and virtualises collection of %i images accurately across top/mid/bottom scroll and resize',
    async (count) => {
      const grid = document.createElement('image-grid') as ImageGrid;
      document.body.appendChild(grid);
      await grid.updateComplete;

      const items = makeBulkImages(count);
      grid.allImages = items;
      const internal = grid as unknown as {
        viewportHeight: number;
        containerWidth: number;
        viewportScrollTop: number;
      };
      internal.viewportHeight = 720;
      internal.containerWidth = 1280;
      grid.requestUpdate();
      await grid.updateComplete;

      expect(grid.querySelector('#current-item-count')?.textContent?.trim()).toBe(
        `Showing ${count} items`
      );

      const topCards = grid.querySelectorAll('[data-image-card]');
      if (count === 0) {
        expect(topCards.length).toBe(0);
      } else if (count <= 48) {
        expect(topCards.length).toBe(count);
      } else {
        expect(topCards.length).toBeGreaterThan(0);
        expect(topCards.length).toBeLessThan(160);
      }

      if (count > 200) {
        // Jump to middle, bottom, and back to top while resizing width (TEST H)
        internal.viewportScrollTop = Math.floor(count / 2) * 50;
        internal.containerWidth = 800;
        grid.requestUpdate();
        await grid.updateComplete;
        const midCards = grid.querySelectorAll('[data-image-card]');
        expect(midCards.length).toBeGreaterThan(0);
        expect(midCards.length).toBeLessThan(180);

        // Extreme scroll past end must clamp cleanly and never leave grid blank
        internal.viewportScrollTop = count * 1000;
        internal.containerWidth = 1440;
        grid.requestUpdate();
        await grid.updateComplete;
        const bottomCards = grid.querySelectorAll('[data-image-card]');
        expect(bottomCards.length).toBeGreaterThan(0);

        // Scroll back to top
        internal.viewportScrollTop = 0;
        internal.containerWidth = 1280;
        grid.requestUpdate();
        await grid.updateComplete;
        expect(grid.querySelectorAll('[data-image-card]').length).toBeGreaterThan(0);
      }
    }
  );

  it('preserves keyed DOM & thumbnail identity across reorders and broken thumbnail fallbacks', async () => {
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    const imgA: ImageCardItem = {
      id: 'key-a',
      name: 'alpha.jpg',
      folderName: 'Set',
      src: '/images/Set/alpha.jpg',
      dimensions: '800×600',
      format: 'JPG',
      thumbnailStatus: 'Ready',
      thumbnailKey: 'th-a',
      thumbnailUrl: '/api/thumbnails/th-a',
    };
    const imgB: ImageCardItem = {
      id: 'key-b',
      name: 'beta.jpg',
      folderName: 'Set',
      src: '/images/Set/beta.jpg',
      dimensions: '800×600',
      format: 'JPG',
      thumbnailStatus: 'Ready',
      thumbnailKey: 'th-b',
      thumbnailUrl: '/api/thumbnails/th-b',
    };

    grid.allImages = [imgA, imgB];
    await grid.updateComplete;

    const elA = grid.querySelector('#image-card-key-a img') as HTMLImageElement;
    elA.dispatchEvent(new Event('error'));
    await grid.updateComplete;

    // Reverse sort order: key-b should still have its own healthy thumbnail URL while key-a keeps its fallback
    uiStore.getState().setSortOption('name-desc');
    await grid.updateComplete;

    const cards = Array.from(grid.querySelectorAll('[data-image-card]'));
    expect(cards.map((c) => c.getAttribute('data-image-id'))).toEqual(['key-b', 'key-a']);
    expect(grid.querySelector('#image-card-key-b img')?.getAttribute('src')).toBe('/api/thumbnails/th-b');
    expect(grid.querySelector('#image-card-key-a img')?.getAttribute('src')).toBe('/images/Set/alpha.jpg');
  });

  it('TEST A & G: rapid folder switching A -> B discards stale async query response from A', async () => {
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    let resolveA!: (res: PaginatedImagesResult) => void;
    let resolveB!: (res: PaginatedImagesResult) => void;

    vi.spyOn(platformBridge, 'queryImages').mockImplementation((query) => {
      if (query.folderId === 'f-A') {
        return new Promise((resolve) => {
          resolveA = resolve;
        });
      }
      if (query.folderId === 'f-B') {
        return new Promise((resolve) => {
          resolveB = resolve;
        });
      }
      return Promise.resolve({
        items: [],
        totalCount: 0,
        totalSizeBytes: 0,
        offset: 0,
        limit: 120,
        hasMore: false,
      });
    });

    // Switch to Folder A (slow), then immediately switch to Folder B (fast)
    window.dispatchEvent(
      new CustomEvent('folder-selected', {
        detail: { activeView: 'folder', folderId: 'f-A', folderName: 'FolderA' },
      })
    );
    window.dispatchEvent(
      new CustomEvent('folder-selected', {
        detail: { activeView: 'folder', folderId: 'f-B', folderName: 'FolderB' },
      })
    );

    // Folder B resolves first
    resolveB({
      items: makeBulkImages(3, 'f-B', 'FolderB'),
      totalCount: 3,
      totalSizeBytes: 3000,
      offset: 0,
      limit: 120,
      hasMore: false,
    });
    await new Promise((r) => setTimeout(r, 20));
    await grid.updateComplete;

    expect(grid.querySelectorAll('[data-image-card]').length).toBe(3);

    // Now Folder A's stale response arrives LATE — must be ignored!
    resolveA({
      items: makeBulkImages(7, 'f-A', 'FolderA'),
      totalCount: 7,
      totalSizeBytes: 7000,
      offset: 0,
      limit: 120,
      hasMore: false,
    });
    await new Promise((r) => setTimeout(r, 20));
    await grid.updateComplete;

    expect(grid.querySelectorAll('[data-image-card]').length).toBe(3);
    expect(libraryStore.getState().allImages.every((i) => i.folderId === 'f-B')).toBe(true);
  });

  it('TEST C & D: live sync events add only matching active-folder images and remove deleted images cleanly', () => {
    libraryStore.getState().setSelection({
      activeView: 'folder',
      folderId: 'f-B',
      folderName: 'FolderB',
      subfolderName: 'Sub1',
    });
    libraryStore.getState().setAllImages([
      {
        id: 'b-1',
        name: 'keep.png',
        folderId: 'f-B',
        folderName: 'FolderB',
        subfolderName: 'Sub1',
        src: '/images/FolderB/Sub1/keep.png',
        dimensions: '100×100',
        format: 'PNG',
      },
    ]);

    // Add event belonging to Folder A must NOT pollute Folder B
    libraryStore.getState().applySyncEvent({
      type: 'file-added',
      folderId: 'f-A',
      image: {
        id: 'a-1',
        name: 'intruder.png',
        folderId: 'f-A',
        folderName: 'FolderA',
        src: '/images/FolderA/intruder.png',
        dimensions: '100×100',
        format: 'PNG',
      },
    });
    expect(libraryStore.getState().allImages.map((i) => i.id)).toEqual(['b-1']);

    // Add event in nested subfolder Sub1/Child must NOT leak into Sub1 direct view
    libraryStore.getState().applySyncEvent({
      type: 'file-added',
      folderId: 'f-B',
      image: {
        id: 'b-child',
        name: 'nested.png',
        folderId: 'f-B',
        folderName: 'FolderB',
        subfolderName: 'Sub1/Child',
        src: '/images/FolderB/Sub1/Child/nested.png',
        dimensions: '100×100',
        format: 'PNG',
      },
    });
    expect(libraryStore.getState().allImages.map((i) => i.id)).toEqual(['b-1']);

    // Add event matching exact active folder & subfolder DOES appear
    libraryStore.getState().applySyncEvent({
      type: 'file-added',
      folderId: 'f-B',
      image: {
        id: 'b-2',
        name: 'new.png',
        folderId: 'f-B',
        folderName: 'FolderB',
        subfolderName: 'Sub1',
        src: '/images/FolderB/Sub1/new.png',
        dimensions: '100×100',
        format: 'PNG',
      },
    });
    expect(libraryStore.getState().allImages.map((i) => i.id)).toEqual(['b-1', 'b-2']);

    // Delete event removes target image cleanly
    libraryStore.getState().applySyncEvent({
      type: 'file-deleted',
      folderId: 'f-B',
      imageId: 'b-1',
    });
    expect(libraryStore.getState().allImages.map((i) => i.id)).toEqual(['b-2']);
  });

  it('TEST B: stale thumbnail batch response after navigationEpoch advance is ignored', async () => {
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    let resolveThumbs!: (val: { results: Array<{ imageId: string; status: 'Ready'; thumbnailUrl: string; thumbnailKey: string }> }) => void;
    vi.spyOn(platformBridge, 'requestThumbnails').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveThumbs = resolve;
        })
    );

    libraryStore.getState().setSelection({
      activeView: 'folder',
      folderId: 'f-old',
      folderName: 'OldFolder',
    });
    grid.allImages = [
      {
        id: 'old-img-1',
        name: 'old.png',
        folderId: 'f-old',
        folderName: 'OldFolder',
        src: '/images/OldFolder/old.png',
        dimensions: '100×100',
        format: 'PNG',
        thumbnailStatus: 'Missing',
      },
    ];
    await grid.updateComplete;
    await new Promise((r) => setTimeout(r, 50));

    // Switch folders BEFORE thumbnail batch resolves
    libraryStore.getState().setSelection({
      activeView: 'folder',
      folderId: 'f-new',
      folderName: 'NewFolder',
    });
    const newImg: ImageCardItem = {
      id: 'new-img-1',
      name: 'new.png',
      folderId: 'f-new',
      folderName: 'NewFolder',
      src: '/images/NewFolder/new.png',
      dimensions: '100×100',
      format: 'PNG',
      thumbnailStatus: 'Missing',
    };
    libraryStore.getState().setAllImages([newImg]);
    await grid.updateComplete;

    // Resolve stale batch from old epoch
    if (resolveThumbs) {
      resolveThumbs({
        results: [
          {
            imageId: 'old-img-1',
            status: 'Ready',
            thumbnailUrl: '/api/thumbnails/stale',
            thumbnailKey: 'stale',
          },
        ],
      });
    }
    await new Promise((r) => setTimeout(r, 30));
    expect(libraryStore.getState().allImages[0].id).toBe('new-img-1');
    expect(libraryStore.getState().allImages[0].thumbnailStatus).toBe('Missing');
  });
});
