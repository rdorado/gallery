import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/renderer/features/gallery/ImageGrid.js';
import type { ImageGrid } from '../src/renderer/features/gallery/ImageGrid.js';
import { platformBridge } from '../src/renderer/services/bridge.js';
import {
  ThumbnailMemoryCache,
  thumbnailMemoryCache,
} from '../src/renderer/services/thumbnailMemoryCache.js';
import { galleryStore } from '../src/renderer/stores/galleryStore.js';
import { inspectorStore } from '../src/renderer/stores/inspectorStore.js';
import { libraryStore } from '../src/renderer/stores/libraryStore.js';
import { uiStore } from '../src/renderer/stores/uiStore.js';
import type { ImageCardItem, ThumbnailRequestItem } from '../src/shared/types/domain.js';

function makeReadyImages(count: number, status: ImageCardItem['thumbnailStatus'] = 'Ready'): ImageCardItem[] {
  return Array.from({ length: count }, (_, i) => {
    const id = `img-${String(i).padStart(4, '0')}`;
    const key = `key-${String(i).padStart(4, '0')}`;
    return {
      id,
      name: `photo_${String(i).padStart(4, '0')}.jpg`,
      folderId: 'f-rev',
      folderName: 'ReverseSet',
      src: `/images/ReverseSet/photo_${String(i).padStart(4, '0')}.jpg`,
      dimensions: '1920×1080',
      width: 1920,
      height: 1080,
      format: 'JPG',
      sizeBytes: 50000 + i,
      mtimeMs: 1700000000000 + i * 100,
      thumbnailStatus: status,
      thumbnailKey: status === 'Ready' ? key : undefined,
      thumbnailUrl: status === 'Ready' ? `/api/thumbnails/${key}` : undefined,
    };
  });
}

describe('Reverse-Scroll Thumbnail Retention & Directional Preloading', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    thumbnailMemoryCache.clear();
    uiStore.getState().resetUi();
    libraryStore.getState().resetLibrary();
    galleryStore.getState().resetGalleries();
    inspectorStore.getState().resetInspector();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    thumbnailMemoryCache.clear();
  });

  it('retains loaded state in ThumbnailMemoryCache across pending regressions and invalidates on signature change', () => {
    const cache = new ThumbnailMemoryCache(3);
    const img: ImageCardItem = {
      id: 'i-1',
      name: 'one.jpg',
      folderName: 'F',
      src: '/images/F/one.jpg',
      dimensions: '800×600',
      format: 'JPG',
      sizeBytes: 1024,
      mtimeMs: 1700001000,
      thumbnailStatus: 'Ready',
      thumbnailKey: 'k-1',
      thumbnailUrl: '/api/thumbnails/k-1',
    };

    cache.markLoaded(img, '/api/thumbnails/k-1', { isThumbnail: true });
    expect(cache.getLoadedUrl(img)).toBe('/api/thumbnails/k-1');

    // Transient pending status with identical source signature must NOT clear loaded state
    cache.markPending('i-1', { sourceSizeBytes: 1024, sourceMtimeMs: 1700001000, cacheKey: 'k-1' });
    expect(cache.getLoadedUrl(img)).toBe('/api/thumbnails/k-1');

    cache.syncImageMetadata({
      ...img,
      thumbnailStatus: 'Queued',
      thumbnailKey: undefined,
      thumbnailUrl: undefined,
    });
    expect(cache.getLoadedUrl(img)).toBe('/api/thumbnails/k-1');

    // Changed file size invalidates cached entry immediately
    expect(cache.getLoadedUrl({ ...img, sizeBytes: 2048 })).toBeNull();
    expect(cache.getEntry('i-1')).toBeNull();

    // Verify LRU eviction bound
    const items = makeReadyImages(4);
    for (const item of items) {
      cache.markLoaded(item, item.thumbnailUrl!, { isThumbnail: true });
    }
    expect(cache.getStats().entries).toBe(3);
    expect(cache.getEntry(items[0].id)).toBeNull();
    expect(cache.getEntry(items[3].id)?.state).toBe('loaded');

    // Explicit invalidate clears entry
    cache.invalidate(items[3].id);
    expect(cache.getEntry(items[3].id)).toBeNull();
  });

  it('immediately renders cached thumbnails with eager loading and sync decoding after unmount/remount on reverse scroll', async () => {
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    const items = makeReadyImages(240, 'Ready');
    grid.allImages = items;

    const internal = grid as unknown as {
      viewportHeight: number;
      containerWidth: number;
      viewportScrollTop: number;
      scrollDirection: 'up' | 'down' | 'idle';
    };
    internal.viewportHeight = 720;
    internal.containerWidth = 1280;
    internal.viewportScrollTop = 0;
    grid.requestUpdate();
    await grid.updateComplete;

    // Simulate top image finishing load
    const firstImgEl = grid.querySelector('#image-card-img-0000 img') as HTMLImageElement;
    expect(firstImgEl).not.toBeNull();
    expect(firstImgEl.getAttribute('loading')).toBe('eager');
    expect(firstImgEl.getAttribute('decoding')).toBe('async');
    firstImgEl.dispatchEvent(new Event('load'));
    expect(thumbnailMemoryCache.getLoadedUrl(items[0])).toBe('/api/thumbnails/key-0000');

    // Scroll far down so top cards unmount from the virtualised DOM
    internal.scrollDirection = 'down';
    internal.viewportScrollTop = 5500;
    grid.requestUpdate();
    await grid.updateComplete;
    expect(grid.querySelector('#image-card-img-0000')).toBeNull();

    // Even if store briefly reverts status to Queued/Missing for the same source signature
    libraryStore.setState({
      allImages: items.map((item, idx) =>
        idx === 0
          ? { ...item, thumbnailStatus: 'Queued', thumbnailKey: undefined, thumbnailUrl: undefined }
          : item
      ),
    });
    await grid.updateComplete;

    // Scroll back up to top — cached thumbnail must appear immediately without placeholder flash
    internal.scrollDirection = 'up';
    internal.viewportScrollTop = 0;
    grid.requestUpdate();
    await grid.updateComplete;

    const remountedCard = grid.querySelector('#image-card-img-0000');
    expect(remountedCard).not.toBeNull();
    expect(remountedCard?.querySelector('[data-thumb-status]')).toBeNull();
    const remountedImg = remountedCard?.querySelector('img') as HTMLImageElement;
    expect(remountedImg).not.toBeNull();
    expect(remountedImg.getAttribute('src')).toBe('/api/thumbnails/key-0000');
    expect(remountedImg.getAttribute('loading')).toBe('eager');
    expect(remountedImg.getAttribute('decoding')).toBe('sync');
  });

  it('invalidates cached thumbnails on file-modified and file-deleted sync events', async () => {
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    const items = makeReadyImages(2, 'Ready');
    grid.allImages = items;
    await grid.updateComplete;

    const img0 = grid.querySelector('#image-card-img-0000 img') as HTMLImageElement;
    const img1 = grid.querySelector('#image-card-img-0001 img') as HTMLImageElement;
    img0.dispatchEvent(new Event('load'));
    img1.dispatchEvent(new Event('load'));
    expect(thumbnailMemoryCache.getLoadedUrl(items[0])).toBe('/api/thumbnails/key-0000');
    expect(thumbnailMemoryCache.getLoadedUrl(items[1])).toBe('/api/thumbnails/key-0001');

    libraryStore.getState().applySyncEvent({
      type: 'file-modified',
      imageId: items[0].id,
      thumbnailStatus: 'Invalidated',
      image: { ...items[0], sizeBytes: items[0].sizeBytes! + 500, mtimeMs: items[0].mtimeMs! + 5000 },
    });
    await grid.updateComplete;

    expect(thumbnailMemoryCache.getEntry(items[0].id)).toBeNull();
    expect(grid.querySelector('#image-card-img-0000 [data-thumb-status="Invalidated"]')).not.toBeNull();

    libraryStore.getState().applySyncEvent({
      type: 'file-deleted',
      imageId: items[1].id,
    });
    await grid.updateComplete;
    expect(thumbnailMemoryCache.getEntry(items[1].id)).toBeNull();
    expect(grid.querySelector('#image-card-img-0001')).toBeNull();
  });

  it('detects scroll direction and prioritizes upward preloading when scrolling up', async () => {
    let capturedRequests: ThumbnailRequestItem[] = [];
    vi.spyOn(platformBridge, 'requestThumbnails').mockImplementation(async (requests) => {
      capturedRequests = requests;
      return { results: [] };
    });

    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    const items = makeReadyImages(400, 'Missing');
    grid.allImages = items;

    const internal = grid as unknown as {
      viewportHeight: number;
      containerWidth: number;
      viewportScrollTop: number;
      scrollDirection: 'up' | 'down' | 'idle';
      computeGridWindow: (total: number, cols: number) => {
        startIndex: number;
        endIndex: number;
        preloadStartIndex: number;
        preloadEndIndex: number;
      };
    };

    internal.viewportHeight = 720;
    internal.containerWidth = 1280;
    internal.viewportScrollTop = 5500;

    internal.scrollDirection = 'down';
    const downWin = internal.computeGridWindow(400, 4);

    internal.scrollDirection = 'up';
    const upWin = internal.computeGridWindow(400, 4);

    // Upward scroll extends startIndex and preloadStartIndex further above the viewport
    expect(upWin.startIndex).toBeLessThan(downWin.startIndex);
    expect(upWin.preloadStartIndex).toBeLessThan(downWin.preloadStartIndex);
    expect(upWin.endIndex).toBeLessThan(downWin.endIndex);

    grid.requestUpdate();
    await grid.updateComplete;
    await new Promise((r) => setTimeout(r, 60));

    // When scrolling up, missing thumbnails just above upWin.startIndex must be requested as HIGH before rows below upWin.endIndex
    const aboveReq = capturedRequests.find(
      (r) => r.imageId === `img-${String(upWin.startIndex - 1).padStart(4, '0')}`
    );
    const belowReq = capturedRequests.find(
      (r) => r.imageId === `img-${String(upWin.endIndex).padStart(4, '0')}`
    );
    expect(aboveReq?.priority).toBe('HIGH');
    expect(belowReq?.priority).toBe('MEDIUM');
  });

  it('invalidates cached thumbnail entry on @error and keeps direct fallback', async () => {
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    const items = makeReadyImages(1, 'Ready');
    thumbnailMemoryCache.markLoaded(items[0], '/api/thumbnails/key-0000', { isThumbnail: true });
    grid.allImages = items;
    await grid.updateComplete;

    const el = grid.querySelector('#image-card-img-0000 img') as HTMLImageElement;
    expect(el.getAttribute('decoding')).toBe('sync');

    el.dispatchEvent(new Event('error'));
    await grid.updateComplete;

    expect(thumbnailMemoryCache.getLoadedUrl(items[0])).toBeNull();
    const fallbackEl = grid.querySelector('#image-card-img-0000 img') as HTMLImageElement;
    expect(fallbackEl.getAttribute('src')).toBe('/images/ReverseSet/photo_0000.jpg');
  });

  it('clamps extreme viewportScrollTop in computeListWindow and preserves visible rows', async () => {
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    uiStore.getState().setLayoutMode('list');
    const items = makeReadyImages(200, 'Ready');
    grid.allImages = items;

    const internal = grid as unknown as {
      viewportHeight: number;
      viewportScrollTop: number;
      scrollDirection: 'up' | 'down' | 'idle';
      computeListWindow: (total: number) => {
        startIndex: number;
        endIndex: number;
        preloadStartIndex: number;
        preloadEndIndex: number;
      };
    };

    internal.viewportHeight = 640;
    internal.viewportScrollTop = 9999999;
    internal.scrollDirection = 'up';
    const win = internal.computeListWindow(200);
    expect(win.endIndex).toBe(200);
    expect(win.startIndex).toBeLessThan(200);
    expect(win.preloadStartIndex).toBeLessThan(win.startIndex);

    grid.requestUpdate();
    await grid.updateComplete;
    expect(grid.querySelectorAll('[data-image-card]').length).toBeGreaterThan(0);
  });
});
