import fs from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import { open } from 'sqlite';
import sqlite3 from 'sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ThumbnailCacheService } from '../electron/main/services/thumbnailCacheService.js';
import { ThumbnailService } from '../electron/main/services/thumbnailService.js';
import { ThumbnailTaskQueue, thumbnailTaskQueue } from '../electron/main/services/thumbnailTaskQueue.js';
import { ensureTables } from '../src/shared/database/db.js';

describe('Thumbnail Cache, Task Queue, and Sharp WebP Generator', () => {
  let tmpRoot = '';
  let sourceDir = '';
  let cacheDir = '';
  let dbPath = '';

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-thumb-test-'));
    sourceDir = path.join(tmpRoot, 'sources');
    cacheDir = path.join(tmpRoot, 'cache');
    dbPath = path.join(tmpRoot, 'test.db');
    fs.mkdirSync(sourceDir, { recursive: true });
    fs.mkdirSync(cacheDir, { recursive: true });
  });

  afterEach(() => {
    thumbnailTaskQueue.cancelTasks();
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('orders jobs by priority, deduplicates, reprioritizes, and cancels stale epochs', async () => {
    const queue = new ThumbnailTaskQueue();
    queue.setConcurrency(2);
    const executionOrder: string[] = [];

    // Gatekeeper barrier to keep jobs queued until all enqueues complete
    let releaseFirst!: () => void;
    const gate = new Promise<void>((r) => {
      releaseFirst = r;
    });

    queue.enqueue({
      imageId: 'blocker-1',
      variant: 'grid-320',
      priority: 'CRITICAL',
      execute: async () => gate,
    });
    queue.enqueue({
      imageId: 'blocker-2',
      variant: 'grid-320',
      priority: 'CRITICAL',
      execute: async () => gate,
    });

    queue.enqueue({
      imageId: 'img-low',
      variant: 'grid-320',
      priority: 'LOW',
      execute: async () => {
        executionOrder.push('img-low');
      },
    });
    queue.enqueue({
      imageId: 'img-med',
      variant: 'grid-320',
      priority: 'MEDIUM',
      execute: async () => {
        executionOrder.push('img-med');
      },
    });
    queue.enqueue({
      imageId: 'img-crit',
      variant: 'grid-320',
      priority: 'CRITICAL',
      execute: async () => {
        executionOrder.push('img-crit');
      },
    });
    // Reprioritize img-low -> HIGH and verify deduplication returns false
    const duplicateAdded = queue.enqueue({
      imageId: 'img-low',
      variant: 'grid-320',
      priority: 'HIGH',
      execute: async () => {
        executionOrder.push('img-low');
      },
    });
    expect(duplicateAdded).toBe(false);

    releaseFirst();
    await queue.waitForIdle();

    expect(executionOrder).toEqual(['img-crit', 'img-low', 'img-med']);

    // Deleted image guard prevents scheduling
    queue.markImageDeleted('img-deleted');
    const deletedAdded = queue.enqueue({
      imageId: 'img-deleted',
      variant: 'grid-320',
      priority: 'CRITICAL',
      execute: async () => {},
    });
    expect(deletedAdded).toBe(false);
  });

  it('generates <=320px WebP thumbnails, uses L1+L2 caches, recovers from corruption, and enforces LRU eviction', async () => {
    const db = await open({ filename: dbPath, driver: sqlite3.Database });
    await db.exec('PRAGMA foreign_keys = ON;');
    await ensureTables(db);

    const largeImgPath = path.join(sourceDir, 'wide_banner.png');
    await sharp({
      create: { width: 800, height: 400, channels: 4, background: { r: 30, g: 120, b: 220, alpha: 0.75 } },
    })
      .png()
      .toFile(largeImgPath);

    const smallImgPath = path.join(sourceDir, 'tiny_icon.png');
    await sharp({
      create: { width: 120, height: 90, channels: 3, background: { r: 220, g: 60, b: 60 } },
    })
      .png()
      .toFile(smallImgPath);

    const statLarge = fs.statSync(largeImgPath);
    const statSmall = fs.statSync(smallImgPath);

    await db.run(
      `INSERT INTO folders (id, name, path) VALUES ('f-src', 'Sources', ?)`,
      sourceDir
    );
    await db.run(
      `INSERT INTO images (id, name, folder_id, absolute_path, relative_path, extension, size_bytes, mtime_ms, format)
       VALUES ('img-large', 'wide_banner.png', 'f-src', ?, 'wide_banner.png', '.png', ?, ?, 'PNG')`,
      largeImgPath,
      statLarge.size,
      statLarge.mtimeMs
    );
    await db.run(
      `INSERT INTO images (id, name, folder_id, absolute_path, relative_path, extension, size_bytes, mtime_ms, format)
       VALUES ('img-small', 'tiny_icon.png', 'f-src', ?, 'tiny_icon.png', '.png', ?, ?, 'PNG')`,
      smallImgPath,
      statSmall.size,
      statSmall.mtimeMs
    );

    // Wire singleton cache service to isolated test directory
    const { thumbnailCacheService } = await import(
      '../electron/main/services/thumbnailCacheService.js'
    );
    thumbnailCacheService.configure({ cacheDir, maxDiskBytes: 256 * 1024 * 1024 });

    const service = new ThumbnailService();
    const events: string[] = [];
    const unsub = service.subscribe((ev) => events.push(`${ev.type}:${ev.imageId}`));

    const res = await service.requestThumbnails(
      [
        { imageId: 'img-large', priority: 'CRITICAL' },
        { imageId: 'img-small', priority: 'HIGH' },
      ],
      1,
      db
    );
    expect(res.results).toHaveLength(2);
    expect(res.results.every((r) => r.status === 'Queued' || r.status === 'Processing')).toBe(true);

    await thumbnailTaskQueue.waitForIdle();
    unsub();

    expect(events).toContain('thumbnail-ready:img-large');
    expect(events).toContain('thumbnail-ready:img-small');

    // Source directory must NEVER receive cached thumbnails
    expect(fs.readdirSync(sourceDir).sort()).toEqual(['tiny_icon.png', 'wide_banner.png']);

    // Verify generated WebP dimensions preserve aspect ratio & avoid upscaling
    const recLarge = await thumbnailCacheService.getValidatedRecord(
      'img-large',
      'grid-320',
      statLarge.size,
      statLarge.mtimeMs,
      db
    );
    expect(recLarge?.status).toBe('Ready');
    const largeMeta = await sharp(recLarge!.cachePath).metadata();
    expect(largeMeta.format).toBe('webp');
    expect(largeMeta.width).toBe(320);
    expect(largeMeta.height).toBe(160);

    const recSmall = await thumbnailCacheService.getValidatedRecord(
      'img-small',
      'grid-320',
      statSmall.size,
      statSmall.mtimeMs,
      db
    );
    const smallMeta = await sharp(recSmall!.cachePath).metadata();
    expect(smallMeta.width).toBe(120);
    expect(smallMeta.height).toBe(90);

    // L1 cache hit -> L2 reload after L1 clear -> corruption detection
    const memHit = thumbnailCacheService.getFromMemory(recLarge!.id);
    expect(memHit).not.toBeNull();

    const isolatedCache = new ThumbnailCacheService();
    isolatedCache.configure({ cacheDir, maxDiskBytes: 256 * 1024 * 1024 });
    const l2Buf = await isolatedCache.getCachedThumbnailBuffer(recLarge!.id, db);
    expect(l2Buf).not.toBeNull();
    expect(isolatedCache.getFromMemory(recLarge!.id)).not.toBeNull();

    // Corrupt L2 file on disk -> clearing memory should invalidate corrupt file cleanly
    isolatedCache.deleteFromMemoryByKey(recLarge!.id);
    fs.writeFileSync(recLarge!.cachePath, Buffer.from('CORRUPTED'));
    const corruptResult = await isolatedCache.getCachedThumbnailBuffer(recLarge!.id, db);
    expect(corruptResult).toBeNull();
    const corruptRow = await db.get<{ status: string }>(
      'SELECT status FROM thumbnails WHERE id = ?',
      recLarge!.id
    );
    expect(corruptRow?.status).toBe('Invalidated');

    // Enforce tiny disk budget to verify LRU eviction removes old entries
    isolatedCache.configure({ cacheDir, maxDiskBytes: 10 });
    const evicted = await isolatedCache.evictIfNeeded(db);
    expect(evicted).toBeGreaterThanOrEqual(1);

    await thumbnailCacheService.clearAll(db);
    await db.close();
  });

  it('does not re-queue unchanged images whose thumbnail generation already Failed', async () => {
    const db = await open({ filename: dbPath, driver: sqlite3.Database });
    await db.exec('PRAGMA foreign_keys = ON;');
    await ensureTables(db);

    const corruptPath = path.join(sourceDir, 'corrupt.jpg');
    fs.writeFileSync(corruptPath, Buffer.from('not-a-valid-jpeg'));
    const stat = fs.statSync(corruptPath);

    await db.run(
      `INSERT INTO folders (id, name, path) VALUES ('f-bad', 'Bad', ?)`,
      sourceDir
    );
    await db.run(
      `INSERT INTO images (id, name, folder_id, absolute_path, relative_path, extension, size_bytes, mtime_ms, format)
       VALUES ('img-bad', 'corrupt.jpg', 'f-bad', ?, 'corrupt.jpg', '.jpg', ?, ?, 'JPG')`,
      corruptPath,
      stat.size,
      stat.mtimeMs
    );

    const { thumbnailCacheService } = await import(
      '../electron/main/services/thumbnailCacheService.js'
    );
    thumbnailCacheService.configure({ cacheDir, maxDiskBytes: 64 * 1024 * 1024 });

    const service = new ThumbnailService();
    const first = await service.requestThumbnails(
      [{ imageId: 'img-bad', priority: 'CRITICAL' }],
      1,
      db
    );
    expect(first.results[0].status).toBe('Queued');
    await thumbnailTaskQueue.waitForIdle();

    const second = await service.requestThumbnails(
      [{ imageId: 'img-bad', priority: 'CRITICAL' }],
      2,
      db
    );
    expect(second.results).toEqual([{ imageId: 'img-bad', status: 'Failed' }]);
    expect(thumbnailTaskQueue.getStats()).toEqual({ queued: 0, active: 0, epoch: 1 });

    await thumbnailCacheService.clearAll(db);
    await db.close();
  });
});
