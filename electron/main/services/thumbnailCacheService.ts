import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getDb, runInTransaction, type SqliteDb } from '../../../src/shared/database/db.js';
import type {
  ThumbnailRecord,
  ThumbnailStatus,
  ThumbnailVariant,
} from '../../../src/shared/types/domain.js';
import { resolveSafePath } from './fileScanner.js';

export const THUMBNAIL_GENERATOR_VERSION = 1;
export const DEFAULT_MAX_DISK_BYTES = 256 * 1024 * 1024; // 256 MB
export const DEFAULT_MAX_MEMORY_ENTRIES = 1000;
export const DEFAULT_MAX_MEMORY_BYTES = 32 * 1024 * 1024; // 32 MB

export interface MemoryThumbnailEntry {
  key: string;
  buffer: Buffer;
  byteSize: number;
  width?: number | null;
  height?: number | null;
  sourceSizeBytes: number;
  sourceMtimeMs: number;
  generatorVersion: number;
}

export interface ThumbnailCacheConfig {
  cacheDir?: string;
  maxDiskBytes?: number;
  maxMemoryEntries?: number;
  maxMemoryBytes?: number;
}

let configuredCacheDir: string | null = null;

export function configureThumbnailCacheDir(dirPath: string): void {
  if (dirPath && dirPath.trim()) {
    configuredCacheDir = path.resolve(dirPath.trim());
  }
}

export function getThumbnailCacheDir(): string {
  if (configuredCacheDir) return configuredCacheDir;
  if (process.env.THUMBNAIL_CACHE_DIR?.trim()) {
    return path.resolve(process.env.THUMBNAIL_CACHE_DIR.trim());
  }
  return path.join(os.tmpdir(), 'gallery-thumb-cache');
}

function isValidWebpBuffer(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  return buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
}

export class ThumbnailCacheService {
  private memoryCache = new Map<string, MemoryThumbnailEntry>();
  private currentMemoryBytes = 0;
  private maxDiskBytes = DEFAULT_MAX_DISK_BYTES;
  private maxMemoryEntries = DEFAULT_MAX_MEMORY_ENTRIES;
  private maxMemoryBytes = DEFAULT_MAX_MEMORY_BYTES;

  public configure(config: ThumbnailCacheConfig): void {
    if (config.cacheDir) {
      configureThumbnailCacheDir(config.cacheDir);
    }
    if (typeof config.maxDiskBytes === 'number' && config.maxDiskBytes > 0) {
      this.maxDiskBytes = config.maxDiskBytes;
    }
    if (typeof config.maxMemoryEntries === 'number' && config.maxMemoryEntries > 0) {
      this.maxMemoryEntries = config.maxMemoryEntries;
    }
    if (typeof config.maxMemoryBytes === 'number' && config.maxMemoryBytes > 0) {
      this.maxMemoryBytes = config.maxMemoryBytes;
    }
  }

  public ensureCacheDir(): string {
    const dir = getThumbnailCacheDir();
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  /**
   * Produces a deterministic cache key incorporating source size, mtime, and generator version
   * so stale HTTP URLs or disk artifacts never collide after source modifications.
   */
  public computeCacheKey(
    imageId: string,
    variant: ThumbnailVariant = 'grid-320',
    sourceSizeBytes = 0,
    sourceMtimeMs = 0,
    generatorVersion = THUMBNAIL_GENERATOR_VERSION
  ): string {
    const raw = `${imageId}|${variant}|${sourceSizeBytes}|${Math.round(sourceMtimeMs)}|v${generatorVersion}`;
    return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24);
  }

  public getCacheFilePath(cacheKey: string): string {
    const cacheDir = this.ensureCacheDir();
    const cleanKey = cacheKey.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleanKey) {
      throw new Error('Invalid thumbnail cache key');
    }
    return resolveSafePath(cacheDir, `${cleanKey}.webp`);
  }

  public getTempOutputPath(cacheKey: string): string {
    const cacheDir = this.ensureCacheDir();
    const cleanKey = cacheKey.replace(/[^a-zA-Z0-9_-]/g, '');
    const nonce = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    return resolveSafePath(cacheDir, `.tmp-${cleanKey}-${nonce}.webp`);
  }

  public getFromMemory(cacheKey: string): MemoryThumbnailEntry | null {
    const entry = this.memoryCache.get(cacheKey);
    if (!entry) return null;
    // Promote to most-recently-used position
    this.memoryCache.delete(cacheKey);
    this.memoryCache.set(cacheKey, entry);
    return entry;
  }

  public setInMemory(entry: MemoryThumbnailEntry): void {
    const existing = this.memoryCache.get(entry.key);
    if (existing) {
      this.currentMemoryBytes -= existing.byteSize;
      this.memoryCache.delete(entry.key);
    }

    this.memoryCache.set(entry.key, entry);
    this.currentMemoryBytes += entry.byteSize;

    while (
      this.memoryCache.size > this.maxMemoryEntries ||
      this.currentMemoryBytes > this.maxMemoryBytes
    ) {
      const oldestKey = this.memoryCache.keys().next().value as string | undefined;
      if (!oldestKey) break;
      const oldest = this.memoryCache.get(oldestKey);
      this.memoryCache.delete(oldestKey);
      if (oldest) {
        this.currentMemoryBytes = Math.max(0, this.currentMemoryBytes - oldest.byteSize);
      }
    }
  }

  public deleteFromMemoryByKey(cacheKey: string): void {
    const existing = this.memoryCache.get(cacheKey);
    if (!existing) return;
    this.memoryCache.delete(cacheKey);
    this.currentMemoryBytes = Math.max(0, this.currentMemoryBytes - existing.byteSize);
  }

  public getMemoryStats(): { entries: number; bytes: number } {
    return { entries: this.memoryCache.size, bytes: this.currentMemoryBytes };
  }

  /**
   * Validates L2 disk record metadata against current source file metadata and file integrity.
   */
  public async getValidatedRecord(
    imageId: string,
    variant: ThumbnailVariant,
    sourceSizeBytes: number,
    sourceMtimeMs: number,
    customDb?: SqliteDb
  ): Promise<ThumbnailRecord | null> {
    const db = customDb || (await getDb());
    const row = await db.get<{
      id: string;
      image_id: string;
      variant: ThumbnailVariant;
      cache_path: string;
      source_size_bytes: number;
      source_mtime_ms: number;
      generator_version: number;
      status: ThumbnailStatus;
      format: string;
      width: number | null;
      height: number | null;
      byte_size: number;
      created_at: string;
      last_accessed_at: string;
      error_message: string | null;
    }>(
      `SELECT * FROM thumbnails WHERE image_id = ? AND variant = ?`,
      imageId,
      variant
    );

    if (!row) return null;

    const record: ThumbnailRecord = {
      id: row.id,
      imageId: row.image_id,
      variant: row.variant,
      cachePath: row.cache_path,
      sourceSizeBytes: row.source_size_bytes,
      sourceMtimeMs: row.source_mtime_ms,
      generatorVersion: row.generator_version,
      status: row.status,
      format: row.format,
      width: row.width,
      height: row.height,
      byteSize: row.byte_size,
      createdAt: row.created_at,
      lastAccessedAt: row.last_accessed_at,
      errorMessage: row.error_message,
    };

    if (record.status !== 'Ready') {
      return record;
    }

    const versionMismatch = record.generatorVersion !== THUMBNAIL_GENERATOR_VERSION;
    const sizeMismatch = sourceSizeBytes > 0 && record.sourceSizeBytes !== sourceSizeBytes;
    const mtimeMismatch =
      sourceMtimeMs > 0 && Math.abs(record.sourceMtimeMs - sourceMtimeMs) > 1;
    const diskMissing = !record.cachePath || !fs.existsSync(record.cachePath);

    if (versionMismatch || sizeMismatch || mtimeMismatch || diskMissing) {
      await this.invalidateImage(imageId, db);
      return { ...record, status: 'Invalidated' };
    }

    try {
      const stat = fs.statSync(record.cachePath);
      if (stat.size <= 0) {
        await this.invalidateImage(imageId, db);
        return { ...record, status: 'Invalidated' };
      }
    } catch {
      await this.invalidateImage(imageId, db);
      return { ...record, status: 'Invalidated' };
    }

    return record;
  }

  public async markStatus(
    imageId: string,
    variant: ThumbnailVariant,
    status: ThumbnailStatus,
    cacheKey: string,
    sourceSizeBytes: number,
    sourceMtimeMs: number,
    errorMessage?: string | null,
    customDb?: SqliteDb
  ): Promise<void> {
    const db = customDb || (await getDb());
    const finalPath = this.getCacheFilePath(cacheKey);
    await db.run(
      `INSERT INTO thumbnails (
        id, image_id, variant, cache_path, source_size_bytes, source_mtime_ms,
        generator_version, status, format, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'webp', ?)
      ON CONFLICT(image_id, variant) DO UPDATE SET
        id = excluded.id,
        cache_path = excluded.cache_path,
        source_size_bytes = excluded.source_size_bytes,
        source_mtime_ms = excluded.source_mtime_ms,
        generator_version = excluded.generator_version,
        status = excluded.status,
        error_message = excluded.error_message`,
      cacheKey,
      imageId,
      variant,
      finalPath,
      sourceSizeBytes,
      sourceMtimeMs,
      THUMBNAIL_GENERATOR_VERSION,
      status,
      errorMessage || null
    );
  }

  /**
   * Verifies a freshly rendered WebP temp file, atomically moves it into the cache directory,
   * updates SQLite metadata, populates L1 memory cache, and enforces disk LRU limits.
   */
  public async commitGeneratedThumbnail(params: {
    imageId: string;
    variant: ThumbnailVariant;
    cacheKey: string;
    tempFilePath: string;
    sourceSizeBytes: number;
    sourceMtimeMs: number;
    width?: number;
    height?: number;
    customDb?: SqliteDb;
  }): Promise<ThumbnailRecord> {
    const {
      imageId,
      variant,
      cacheKey,
      tempFilePath,
      sourceSizeBytes,
      sourceMtimeMs,
      width,
      height,
      customDb,
    } = params;

    if (!fs.existsSync(tempFilePath)) {
      throw new Error('Generated thumbnail temp file missing');
    }

    const buffer = fs.readFileSync(tempFilePath);
    if (!isValidWebpBuffer(buffer)) {
      try {
        fs.unlinkSync(tempFilePath);
      } catch {
        // Ignore cleanup failure
      }
      throw new Error('Corrupt WebP output generated');
    }

    const finalPath = this.getCacheFilePath(cacheKey);
    const db = customDb || (await getDb());

    const previous = await db.get<{ cache_path: string }>(
      'SELECT cache_path FROM thumbnails WHERE image_id = ? AND variant = ?',
      imageId,
      variant
    );

    try {
      fs.renameSync(tempFilePath, finalPath);
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY' || code === 'EXDEV') {
        fs.copyFileSync(tempFilePath, finalPath);
        try {
          fs.unlinkSync(tempFilePath);
        } catch {
          // Ignore temp cleanup failure on Windows lock
        }
      } else {
        throw err;
      }
    }

    if (previous?.cache_path && previous.cache_path !== finalPath && fs.existsSync(previous.cache_path)) {
      try {
        fs.unlinkSync(previous.cache_path);
      } catch {
        // Ignore best-effort cleanup
      }
    }

    await db.run(
      `INSERT INTO thumbnails (
        id, image_id, variant, cache_path, source_size_bytes, source_mtime_ms,
        generator_version, status, format, width, height, byte_size,
        created_at, last_accessed_at, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Ready', 'webp', ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, NULL)
      ON CONFLICT(image_id, variant) DO UPDATE SET
        id = excluded.id,
        cache_path = excluded.cache_path,
        source_size_bytes = excluded.source_size_bytes,
        source_mtime_ms = excluded.source_mtime_ms,
        generator_version = excluded.generator_version,
        status = 'Ready',
        format = 'webp',
        width = excluded.width,
        height = excluded.height,
        byte_size = excluded.byte_size,
        last_accessed_at = CURRENT_TIMESTAMP,
        error_message = NULL`,
      cacheKey,
      imageId,
      variant,
      finalPath,
      sourceSizeBytes,
      sourceMtimeMs,
      THUMBNAIL_GENERATOR_VERSION,
      width ?? null,
      height ?? null,
      buffer.length
    );

    this.setInMemory({
      key: cacheKey,
      buffer,
      byteSize: buffer.length,
      width: width ?? null,
      height: height ?? null,
      sourceSizeBytes,
      sourceMtimeMs,
      generatorVersion: THUMBNAIL_GENERATOR_VERSION,
    });

    await this.evictIfNeeded(db);

    return {
      id: cacheKey,
      imageId,
      variant,
      cachePath: finalPath,
      sourceSizeBytes,
      sourceMtimeMs,
      generatorVersion: THUMBNAIL_GENERATOR_VERSION,
      status: 'Ready',
      format: 'webp',
      width: width ?? null,
      height: height ?? null,
      byteSize: buffer.length,
    };
  }

  /**
   * Two-level lookup: L1 memory LRU first, then verified L2 disk cache with access tracking.
   */
  public async getCachedThumbnailBuffer(
    cacheKey: string,
    customDb?: SqliteDb
  ): Promise<Buffer | null> {
    const cleanKey = cacheKey.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleanKey) return null;

    const memHit = this.getFromMemory(cleanKey);
    if (memHit) {
      return memHit.buffer;
    }

    const db = customDb || (await getDb());
    const row = await db.get<{
      id: string;
      image_id: string;
      cache_path: string;
      source_size_bytes: number;
      source_mtime_ms: number;
      generator_version: number;
      status: ThumbnailStatus;
      width: number | null;
      height: number | null;
    }>(`SELECT * FROM thumbnails WHERE id = ?`, cleanKey);

    if (!row || row.status !== 'Ready' || !row.cache_path) {
      return null;
    }

    // Verify path confinement inside configured cache directory
    const expectedPath = this.getCacheFilePath(cleanKey);
    if (path.resolve(row.cache_path) !== path.resolve(expectedPath) || !fs.existsSync(expectedPath)) {
      await db.run(`UPDATE thumbnails SET status = 'Invalidated' WHERE id = ?`, cleanKey);
      return null;
    }

    try {
      const buffer = fs.readFileSync(expectedPath);
      if (!isValidWebpBuffer(buffer)) {
        try {
          fs.unlinkSync(expectedPath);
        } catch {
          // Ignore unlink failure
        }
        await db.run(`UPDATE thumbnails SET status = 'Invalidated' WHERE id = ?`, cleanKey);
        return null;
      }

      this.setInMemory({
        key: cleanKey,
        buffer,
        byteSize: buffer.length,
        width: row.width,
        height: row.height,
        sourceSizeBytes: row.source_size_bytes,
        sourceMtimeMs: row.source_mtime_ms,
        generatorVersion: row.generator_version,
      });

      await db.run(
        `UPDATE thumbnails SET last_accessed_at = CURRENT_TIMESTAMP WHERE id = ?`,
        cleanKey
      );
      return buffer;
    } catch {
      await db.run(`UPDATE thumbnails SET status = 'Invalidated' WHERE id = ?`, cleanKey);
      return null;
    }
  }

  public async invalidateImage(imageId: string, customDb?: SqliteDb): Promise<void> {
    const db = customDb || (await getDb());
    const rows = await db.all<Array<{ id: string; cache_path: string }>>(
      'SELECT id, cache_path FROM thumbnails WHERE image_id = ?',
      imageId
    );
    for (const row of rows || []) {
      this.deleteFromMemoryByKey(row.id);
      if (row.cache_path && fs.existsSync(row.cache_path)) {
        try {
          fs.unlinkSync(row.cache_path);
        } catch {
          // Ignore missing files
        }
      }
    }
    await db.run(`UPDATE thumbnails SET status = 'Invalidated' WHERE image_id = ?`, imageId);
  }

  public async removeImageCacheEntries(imageId: string, customDb?: SqliteDb): Promise<void> {
    const db = customDb || (await getDb());
    const rows = await db.all<Array<{ id: string; cache_path: string }>>(
      'SELECT id, cache_path FROM thumbnails WHERE image_id = ?',
      imageId
    );
    for (const row of rows || []) {
      this.deleteFromMemoryByKey(row.id);
      if (row.cache_path && fs.existsSync(row.cache_path)) {
        try {
          fs.unlinkSync(row.cache_path);
        } catch {
          // Ignore missing files
        }
      }
    }
    await db.run('DELETE FROM thumbnails WHERE image_id = ?', imageId);
  }

  public async evictIfNeeded(customDb?: SqliteDb): Promise<number> {
    const db = customDb || (await getDb());
    const sumRow = await db.get<{ totalBytes: number | null }>(
      `SELECT SUM(byte_size) AS totalBytes FROM thumbnails WHERE status = 'Ready'`
    );
    let totalBytes = sumRow?.totalBytes ?? 0;
    if (totalBytes <= this.maxDiskBytes) return 0;

    const candidates = await db.all<
      Array<{ id: string; cache_path: string; byte_size: number }>
    >(
      `SELECT id, cache_path, byte_size
       FROM thumbnails
       WHERE status = 'Ready'
       ORDER BY last_accessed_at ASC, created_at ASC`
    );

    let evictedCount = 0;
    const toDeleteIds: string[] = [];

    for (const row of candidates || []) {
      if (totalBytes <= this.maxDiskBytes) break;
      totalBytes -= row.byte_size || 0;
      toDeleteIds.push(row.id);
      this.deleteFromMemoryByKey(row.id);
      if (row.cache_path && fs.existsSync(row.cache_path)) {
        try {
          fs.unlinkSync(row.cache_path);
        } catch {
          // Ignore unlink failure
        }
      }
      evictedCount++;
    }

    if (toDeleteIds.length > 0) {
      await runInTransaction(db, async () => {
        for (const id of toDeleteIds) {
          await db.run('DELETE FROM thumbnails WHERE id = ?', id);
        }
      });
    }

    return evictedCount;
  }

  public async clearAll(customDb?: SqliteDb): Promise<void> {
    this.memoryCache.clear();
    this.currentMemoryBytes = 0;
    const cacheDir = getThumbnailCacheDir();
    if (fs.existsSync(cacheDir)) {
      fs.rmSync(cacheDir, { recursive: true, force: true });
    }
    const db = customDb || (await getDb());
    await db.run('DELETE FROM thumbnails');
  }
}

export const thumbnailCacheService = new ThumbnailCacheService();
