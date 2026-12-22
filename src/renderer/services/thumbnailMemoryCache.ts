import type { ImageCardItem } from '../../shared/types/domain.js';
import { resolveImageSrc, resolveThumbnailSrc } from './bridge.js';

export type ThumbnailCacheState =
  | 'unloaded'
  | 'pending'
  | 'ready'
  | 'loading'
  | 'loaded'
  | 'failed';

export interface ThumbnailMemoryEntry {
  imageId: string;
  cacheKey?: string;
  url: string;
  isThumbnail: boolean;
  state: ThumbnailCacheState;
  sourceSizeBytes: number;
  sourceMtimeMs: number;
  width?: number;
  height?: number;
  lastAccess: number;
  imageEl?: HTMLImageElement;
}

export interface ThumbnailMemoryCacheStats {
  entries: number;
  loadedCount: number;
  loadingCount: number;
  failedCount: number;
  retainedElements: number;
  maxEntries: number;
}

export const DEFAULT_RENDERER_THUMB_CACHE_MAX_ENTRIES = 360;

function signatureMatches(
  entry: ThumbnailMemoryEntry,
  img: Pick<ImageCardItem, 'sizeBytes' | 'mtimeMs' | 'thumbnailKey'>
): boolean {
  const incomingSize = img.sizeBytes ?? 0;
  const incomingMtime = Math.round(img.mtimeMs ?? 0);

  if (incomingSize > 0 && entry.sourceSizeBytes > 0 && entry.sourceSizeBytes !== incomingSize) {
    return false;
  }
  if (incomingMtime > 0 && entry.sourceMtimeMs > 0 && Math.abs(entry.sourceMtimeMs - incomingMtime) > 1) {
    return false;
  }
  if (img.thumbnailKey && entry.cacheKey && img.thumbnailKey !== entry.cacheKey) {
    return false;
  }
  return true;
}

/**
 * Independent renderer-level LRU cache that tracks thumbnail availability
 * and retains decoded HTMLImageElement instances across virtualised grid
 * mount/unmount cycles so reverse scrolling displays cached thumbnails immediately.
 */
export class ThumbnailMemoryCache {
  private entries = new Map<string, ThumbnailMemoryEntry>();
  private maxEntries: number;
  private accessTick = 0;

  constructor(maxEntries = DEFAULT_RENDERER_THUMB_CACHE_MAX_ENTRIES) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  public configure(maxEntries: number): void {
    this.maxEntries = Math.max(1, maxEntries);
    this.evictIfNeeded();
  }

  private touch(entry: ThumbnailMemoryEntry): void {
    entry.lastAccess = ++this.accessTick;
    // Move to most-recently-used tail of Map iteration order
    this.entries.delete(entry.imageId);
    this.entries.set(entry.imageId, entry);
  }

  private evictIfNeeded(): void {
    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value as string | undefined;
      if (!oldestKey) break;
      const oldest = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      if (oldest) {
        oldest.imageEl = undefined;
      }
    }
  }

  public getEntry(imageId: string): ThumbnailMemoryEntry | null {
    const entry = this.entries.get(imageId);
    if (!entry) return null;
    this.touch(entry);
    return entry;
  }

  /**
   * Returns a previously loaded URL only when its source signature and cacheKey still match.
   * Never resets a loaded entry back to pending/unloaded due to DOM unmounting.
   */
  public getLoadedUrl(img: ImageCardItem): string | null {
    const entry = this.entries.get(img.id);
    if (!entry || entry.state !== 'loaded' || !entry.url) {
      return null;
    }
    if (!signatureMatches(entry, img)) {
      this.invalidate(img.id);
      return null;
    }
    this.touch(entry);
    return entry.url;
  }

  public isLoaded(img: ImageCardItem): boolean {
    return this.getLoadedUrl(img) !== null;
  }

  public getExpectedUrl(img: ImageCardItem): { url: string; isThumbnail: boolean } | null {
    if (img.thumbnailStatus === 'Ready' && (img.thumbnailUrl || img.thumbnailKey)) {
      const url = resolveThumbnailSrc(img.thumbnailUrl, img.thumbnailKey);
      if (url) return { url, isThumbnail: true };
    }
    if (
      !img.thumbnailStatus ||
      img.thumbnailStatus === 'Failed' ||
      img.format === 'SVG' ||
      img.src.startsWith('blob:') ||
      img.src.startsWith('data:')
    ) {
      const url = resolveImageSrc(img.src);
      if (url) return { url, isThumbnail: false };
    }
    return null;
  }

  public markPending(
    imageId: string,
    meta?: { sourceSizeBytes?: number; sourceMtimeMs?: number; cacheKey?: string }
  ): void {
    const existing = this.entries.get(imageId);
    if (existing) {
      const incomingSize = meta?.sourceSizeBytes ?? 0;
      const incomingMtime = Math.round(meta?.sourceMtimeMs ?? 0);
      const changed =
        (incomingSize > 0 && existing.sourceSizeBytes > 0 && existing.sourceSizeBytes !== incomingSize) ||
        (incomingMtime > 0 && existing.sourceMtimeMs > 0 && Math.abs(existing.sourceMtimeMs - incomingMtime) > 1) ||
        Boolean(meta?.cacheKey && existing.cacheKey && meta.cacheKey !== existing.cacheKey);

      if (existing.state === 'loaded' && !changed) {
        this.touch(existing);
        return;
      }
      if (existing.state === 'loading' && !changed) {
        this.touch(existing);
        return;
      }
      if (changed) {
        existing.imageEl = undefined;
        existing.url = '';
        existing.cacheKey = meta?.cacheKey;
        existing.sourceSizeBytes = incomingSize;
        existing.sourceMtimeMs = incomingMtime;
      }
      existing.state = 'pending';
      this.touch(existing);
      return;
    }

    this.entries.set(imageId, {
      imageId,
      cacheKey: meta?.cacheKey,
      url: '',
      isThumbnail: true,
      state: 'pending',
      sourceSizeBytes: meta?.sourceSizeBytes ?? 0,
      sourceMtimeMs: Math.round(meta?.sourceMtimeMs ?? 0),
      lastAccess: ++this.accessTick,
    });
    this.evictIfNeeded();
  }

  public markReady(
    imageId: string,
    url: string,
    meta?: {
      cacheKey?: string;
      sourceSizeBytes?: number;
      sourceMtimeMs?: number;
      width?: number;
      height?: number;
      isThumbnail?: boolean;
    }
  ): void {
    if (!url) return;
    const existing = this.entries.get(imageId);
    if (existing) {
      const sameUrl = existing.url === url;
      const sameKey = !meta?.cacheKey || !existing.cacheKey || meta.cacheKey === existing.cacheKey;
      if (existing.state === 'loaded' && sameUrl && sameKey) {
        if (meta?.width) existing.width = meta.width;
        if (meta?.height) existing.height = meta.height;
        if (meta?.sourceSizeBytes) existing.sourceSizeBytes = meta.sourceSizeBytes;
        if (meta?.sourceMtimeMs) existing.sourceMtimeMs = Math.round(meta.sourceMtimeMs);
        this.touch(existing);
        return;
      }
      if (!sameUrl || !sameKey) {
        existing.imageEl = undefined;
      }
      existing.url = url;
      existing.cacheKey = meta?.cacheKey ?? existing.cacheKey;
      existing.isThumbnail = meta?.isThumbnail ?? true;
      existing.state = sameUrl && sameKey && existing.state === 'loading' ? 'loading' : 'ready';
      existing.sourceSizeBytes = meta?.sourceSizeBytes ?? existing.sourceSizeBytes;
      existing.sourceMtimeMs =
        meta?.sourceMtimeMs !== undefined ? Math.round(meta.sourceMtimeMs) : existing.sourceMtimeMs;
      existing.width = meta?.width ?? existing.width;
      existing.height = meta?.height ?? existing.height;
      this.touch(existing);
      return;
    }

    this.entries.set(imageId, {
      imageId,
      cacheKey: meta?.cacheKey,
      url,
      isThumbnail: meta?.isThumbnail ?? true,
      state: 'ready',
      sourceSizeBytes: meta?.sourceSizeBytes ?? 0,
      sourceMtimeMs: Math.round(meta?.sourceMtimeMs ?? 0),
      width: meta?.width,
      height: meta?.height,
      lastAccess: ++this.accessTick,
    });
    this.evictIfNeeded();
  }

  public markLoading(
    img: ImageCardItem,
    url: string,
    isThumbnail = true,
    imageEl?: HTMLImageElement
  ): void {
    if (!url) return;
    const existing = this.entries.get(img.id);
    if (existing && existing.state === 'loaded' && existing.url === url && signatureMatches(existing, img)) {
      if (imageEl && !existing.imageEl) {
        existing.imageEl = imageEl;
      }
      this.touch(existing);
      return;
    }

    this.entries.set(img.id, {
      imageId: img.id,
      cacheKey: img.thumbnailKey,
      url,
      isThumbnail,
      state: 'loading',
      sourceSizeBytes: img.sizeBytes ?? existing?.sourceSizeBytes ?? 0,
      sourceMtimeMs: Math.round(img.mtimeMs ?? existing?.sourceMtimeMs ?? 0),
      width: img.width ?? existing?.width,
      height: img.height ?? existing?.height,
      lastAccess: ++this.accessTick,
      imageEl: imageEl ?? existing?.imageEl,
    });
    this.evictIfNeeded();
  }

  public markLoaded(
    img: ImageCardItem,
    url: string,
    options?: {
      isThumbnail?: boolean;
      width?: number;
      height?: number;
      imageEl?: HTMLImageElement;
    }
  ): void {
    if (!url) return;
    const existing = this.entries.get(img.id);
    // Keep a dedicated retained HTMLImageElement reference only if provided or already retained
    // (avoid leaking detached DOM trees from ImageGrid cards by cloning only via preload or keeping lightweight Image).
    let retainedEl = existing?.url === url ? existing.imageEl : undefined;
    if (options?.imageEl) {
      retainedEl = options.imageEl;
    }

    const entry: ThumbnailMemoryEntry = {
      imageId: img.id,
      cacheKey: img.thumbnailKey,
      url,
      isThumbnail: options?.isThumbnail ?? (img.thumbnailStatus === 'Ready'),
      state: 'loaded',
      sourceSizeBytes: img.sizeBytes ?? 0,
      sourceMtimeMs: Math.round(img.mtimeMs ?? 0),
      width: options?.width ?? img.width ?? existing?.width,
      height: options?.height ?? img.height ?? existing?.height,
      lastAccess: ++this.accessTick,
      imageEl: retainedEl,
    };

    if (existing) {
      this.entries.delete(img.id);
    }
    this.entries.set(img.id, entry);
    this.evictIfNeeded();
  }

  public markFailed(imageId: string, cacheKey?: string): void {
    const existing = this.entries.get(imageId);
    if (existing) {
      existing.imageEl = undefined;
      existing.url = '';
      existing.cacheKey = cacheKey ?? existing.cacheKey;
      existing.state = 'failed';
      this.touch(existing);
      return;
    }
    this.entries.set(imageId, {
      imageId,
      cacheKey,
      url: '',
      isThumbnail: true,
      state: 'failed',
      sourceSizeBytes: 0,
      sourceMtimeMs: 0,
      lastAccess: ++this.accessTick,
    });
    this.evictIfNeeded();
  }

  /**
   * Synchronizes incoming metadata without regressing an already-loaded thumbnail
   * back to pending/unloaded when source metadata has not changed.
   */
  public syncImageMetadata(img: ImageCardItem): void {
    const existing = this.entries.get(img.id);
    if (existing && !signatureMatches(existing, img)) {
      this.invalidate(img.id);
      return;
    }

    if (img.thumbnailStatus === 'Ready' && (img.thumbnailUrl || img.thumbnailKey)) {
      const url = resolveThumbnailSrc(img.thumbnailUrl, img.thumbnailKey);
      if (url) {
        this.markReady(img.id, url, {
          cacheKey: img.thumbnailKey,
          sourceSizeBytes: img.sizeBytes,
          sourceMtimeMs: img.mtimeMs,
          width: img.width,
          height: img.height,
          isThumbnail: true,
        });
      }
      return;
    }

    if (img.thumbnailStatus === 'Failed') {
      // Only mark failed if no valid loaded thumbnail is stored for the same signature
      if (!existing || existing.state !== 'loaded' || !existing.isThumbnail) {
        this.markFailed(img.id, img.thumbnailKey);
      }
      return;
    }

    if (img.thumbnailStatus === 'Queued' || img.thumbnailStatus === 'Processing') {
      if (!existing || existing.state !== 'loaded') {
        this.markPending(img.id, {
          sourceSizeBytes: img.sizeBytes,
          sourceMtimeMs: img.mtimeMs,
          cacheKey: img.thumbnailKey,
        });
      }
    }
  }

  /**
   * Warms the browser HTTP cache and retains decoded bitmap references in memory
   * for nearby offscreen thumbnails in the active scroll direction.
   */
  public preloadImages(items: ImageCardItem[]): void {
    if (typeof Image === 'undefined') return;
    for (const img of items) {
      if (!img || img.thumbnailStatus !== 'Ready' || (!img.thumbnailUrl && !img.thumbnailKey)) {
        continue;
      }
      const url = resolveThumbnailSrc(img.thumbnailUrl, img.thumbnailKey);
      if (!url) continue;

      const existing = this.entries.get(img.id);
      if (
        existing &&
        (existing.state === 'loaded' || existing.state === 'loading' || existing.state === 'failed') &&
        existing.url === url &&
        signatureMatches(existing, img)
      ) {
        this.touch(existing);
        continue;
      }

      const preloader = new Image();
      preloader.decoding = 'async';
      this.markLoading(img, url, true, preloader);

      const handleDone = () => {
        const current = this.entries.get(img.id);
        if (!current || current.url !== url || current.state === 'failed') {
          return;
        }
        this.markLoaded(img, url, {
          isThumbnail: true,
          width: preloader.naturalWidth || img.width,
          height: preloader.naturalHeight || img.height,
          imageEl: preloader,
        });
      };

      const handleErr = () => {
        const current = this.entries.get(img.id);
        if (!current || current.url !== url) return;
        this.markFailed(img.id, img.thumbnailKey);
      };

      preloader.onload = () => {
        if (typeof preloader.decode === 'function') {
          preloader.decode().then(handleDone, handleDone);
        } else {
          handleDone();
        }
      };
      preloader.onerror = handleErr;
      preloader.src = url;
    }
  }

  /**
   * Retains a lightweight detached Image reference when a rendered thumbnail completes
   * so Chromium keeps the decoded bitmap warm even after the grid card unmounts.
   */
  public retainLoadedUrl(img: ImageCardItem, url: string, width?: number, height?: number): void {
    const existing = this.entries.get(img.id);
    if (existing?.state === 'loaded' && existing.url === url && existing.imageEl) {
      this.touch(existing);
      return;
    }

    let retainedEl: HTMLImageElement | undefined;
    if (typeof Image !== 'undefined' && url) {
      retainedEl = new Image();
      retainedEl.decoding = 'async';
      retainedEl.src = url;
    }

    this.markLoaded(img, url, {
      isThumbnail: img.thumbnailStatus === 'Ready' && url === resolveThumbnailSrc(img.thumbnailUrl, img.thumbnailKey),
      width,
      height,
      imageEl: retainedEl,
    });
  }

  public invalidate(imageId: string): void {
    const existing = this.entries.get(imageId);
    if (!existing) return;
    existing.imageEl = undefined;
    this.entries.delete(imageId);
  }

  public clear(): void {
    for (const entry of this.entries.values()) {
      entry.imageEl = undefined;
    }
    this.entries.clear();
    this.accessTick = 0;
  }

  public getStats(): ThumbnailMemoryCacheStats {
    let loadedCount = 0;
    let loadingCount = 0;
    let failedCount = 0;
    let retainedElements = 0;
    for (const entry of this.entries.values()) {
      if (entry.state === 'loaded') loadedCount += 1;
      else if (entry.state === 'loading') loadingCount += 1;
      else if (entry.state === 'failed') failedCount += 1;
      if (entry.imageEl) retainedElements += 1;
    }
    return {
      entries: this.entries.size,
      loadedCount,
      loadingCount,
      failedCount,
      retainedElements,
      maxEntries: this.maxEntries,
    };
  }
}

export const thumbnailMemoryCache = new ThumbnailMemoryCache();
