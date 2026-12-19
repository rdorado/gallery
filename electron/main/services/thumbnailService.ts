import fs from 'fs';
import { getDb, type SqliteDb } from '../../../src/shared/database/db.js';
import type {
  SyncEventPayload,
  ThumbnailBatchResponse,
  ThumbnailRequestItem,
  ThumbnailStatus,
  ThumbnailVariant,
} from '../../../src/shared/types/domain.js';
import { imageIndexService } from './imageIndexService.js';
import { imageWorkerHost } from './imageWorkerHost.js';
import {
  THUMBNAIL_GENERATOR_VERSION,
  thumbnailCacheService,
} from './thumbnailCacheService.js';
import { thumbnailTaskQueue } from './thumbnailTaskQueue.js';

export type ThumbnailSyncListener = (event: SyncEventPayload) => void;

export const VARIANT_MAX_DIMENSION: Record<ThumbnailVariant, number> = {
  'grid-320': 320,
  'grid-640': 640,
};

export class ThumbnailService {
  private listeners = new Set<ThumbnailSyncListener>();

  public subscribe(listener: ThumbnailSyncListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: SyncEventPayload): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  public async requestThumbnails(
    items: ThumbnailRequestItem[],
    navigationEpoch?: number,
    customDb?: SqliteDb
  ): Promise<ThumbnailBatchResponse> {
    if (!Array.isArray(items) || items.length === 0) {
      return { results: [] };
    }

    const db = customDb || (await getDb());
    const results: ThumbnailBatchResponse['results'] = [];

    for (const req of items) {
      if (!req?.imageId) continue;
      const variant: ThumbnailVariant = req.variant || 'grid-320';
      const priority = req.priority || 'MEDIUM';

      const image = await imageIndexService.getImageById(req.imageId, db);
      if (!image || !image.absolutePath || !fs.existsSync(image.absolutePath)) {
        results.push({ imageId: req.imageId, status: 'Failed' });
        continue;
      }

      const sourceSize = image.sizeBytes ?? 0;
      const sourceMtime = image.mtimeMs ?? 0;
      const validated = await thumbnailCacheService.getValidatedRecord(
        image.id,
        variant,
        sourceSize,
        sourceMtime,
        db
      );

      if (validated && validated.status === 'Ready') {
        const url = `/api/thumbnails/${encodeURIComponent(validated.id)}`;
        results.push({
          imageId: image.id,
          status: 'Ready',
          thumbnailUrl: url,
          thumbnailKey: validated.id,
          width: validated.width ?? undefined,
          height: validated.height ?? undefined,
        });
        continue;
      }

      if (validated && validated.status === 'Failed') {
        const versionMatch = validated.generatorVersion === THUMBNAIL_GENERATOR_VERSION;
        const sizeMatch = sourceSize === 0 || validated.sourceSizeBytes === sourceSize;
        const mtimeMatch =
          sourceMtime === 0 || Math.abs(validated.sourceMtimeMs - sourceMtime) <= 1;
        if (versionMatch && sizeMatch && mtimeMatch) {
          results.push({ imageId: image.id, status: 'Failed' });
          continue;
        }
      }

      const cacheKey = thumbnailCacheService.computeCacheKey(
        image.id,
        variant,
        sourceSize,
        sourceMtime
      );

      const scheduled = thumbnailTaskQueue.enqueue({
        imageId: image.id,
        variant,
        priority,
        epoch: navigationEpoch,
        execute: async (isStillValid) => {
          await this.processThumbnailJob({
            imageId: image.id,
            sourcePath: image.absolutePath!,
            variant,
            cacheKey,
            sourceSizeBytes: sourceSize,
            sourceMtimeMs: sourceMtime,
            isStillValid,
            customDb: db,
          });
        },
      });

      const pendingStatus: ThumbnailStatus = scheduled ? 'Queued' : 'Processing';
      results.push({ imageId: image.id, status: pendingStatus });
    }

    return { results };
  }

  private async processThumbnailJob(params: {
    imageId: string;
    sourcePath: string;
    variant: ThumbnailVariant;
    cacheKey: string;
    sourceSizeBytes: number;
    sourceMtimeMs: number;
    isStillValid: () => boolean;
    customDb?: SqliteDb;
  }): Promise<void> {
    const {
      imageId,
      sourcePath,
      variant,
      cacheKey,
      sourceSizeBytes,
      sourceMtimeMs,
      isStillValid,
      customDb,
    } = params;

    if (!isStillValid() || !fs.existsSync(sourcePath)) {
      return;
    }

    const db = customDb || (await getDb());
    const tempOutputPath = thumbnailCacheService.getTempOutputPath(cacheKey);

    try {
      await thumbnailCacheService.markStatus(
        imageId,
        variant,
        'Processing',
        cacheKey,
        sourceSizeBytes,
        sourceMtimeMs,
        null,
        db
      );

      const result = await imageWorkerHost.runTask({
        type: 'generate-thumbnail',
        filePath: sourcePath,
        outputPath: tempOutputPath,
        options: {
          maxDimension: VARIANT_MAX_DIMENSION[variant] || 320,
          quality: 80,
          format: 'webp',
        },
      });

      // Stale-result guard: discard result if image was deleted or task cancelled while worker ran
      if (!isStillValid() || thumbnailTaskQueue.isImageDeleted(imageId)) {
        if (fs.existsSync(tempOutputPath)) {
          fs.unlinkSync(tempOutputPath);
        }
        return;
      }

      if (!result.success) {
        if (fs.existsSync(tempOutputPath)) {
          fs.unlinkSync(tempOutputPath);
        }
        await thumbnailCacheService.markStatus(
          imageId,
          variant,
          'Failed',
          cacheKey,
          sourceSizeBytes,
          sourceMtimeMs,
          result.error || 'Thumbnail worker failed',
          db
        );
        this.emit({
          type: 'thumbnail-failed',
          imageId,
          thumbnailStatus: 'Failed',
        });
        return;
      }

      // Check current source file signature to guard against mid-flight edits
      if (fs.existsSync(sourcePath)) {
        const latestStat = fs.statSync(sourcePath);
        if (
          latestStat.size !== sourceSizeBytes ||
          Math.abs(latestStat.mtimeMs - sourceMtimeMs) > 5
        ) {
          if (fs.existsSync(tempOutputPath)) {
            fs.unlinkSync(tempOutputPath);
          }
          await thumbnailCacheService.markStatus(
            imageId,
            variant,
            'Invalidated',
            cacheKey,
            latestStat.size,
            latestStat.mtimeMs,
            null,
            db
          );
          return;
        }
      }

      // Re-verify record still exists in SQLite before committing so deleted rows are never resurrected
      const stillIndexed = await imageIndexService.getImageById(imageId, db);
      if (!stillIndexed || !isStillValid() || thumbnailTaskQueue.isImageDeleted(imageId)) {
        if (fs.existsSync(tempOutputPath)) {
          fs.unlinkSync(tempOutputPath);
        }
        return;
      }

      const committed = await thumbnailCacheService.commitGeneratedThumbnail({
        imageId,
        variant,
        cacheKey,
        tempFilePath: tempOutputPath,
        sourceSizeBytes,
        sourceMtimeMs,
        width: result.width,
        height: result.height,
        customDb: db,
      });

      if (result.width && result.height) {
        await imageIndexService.updateImageDimensions(
          imageId,
          result.width,
          result.height,
          db
        );
      }

      this.emit({
        type: 'thumbnail-ready',
        imageId,
        thumbnailKey: committed.id,
        thumbnailUrl: `/api/thumbnails/${encodeURIComponent(committed.id)}`,
        thumbnailStatus: 'Ready',
        width: result.width,
        height: result.height,
      });
    } catch (err: unknown) {
      if (fs.existsSync(tempOutputPath)) {
        try {
          fs.unlinkSync(tempOutputPath);
        } catch {
          // Ignore cleanup error
        }
      }
      const message = err instanceof Error ? err.message : String(err);
      await thumbnailCacheService
        .markStatus(
          imageId,
          variant,
          'Failed',
          cacheKey,
          sourceSizeBytes,
          sourceMtimeMs,
          message,
          db
        )
        .catch(() => {});

      this.emit({
        type: 'thumbnail-failed',
        imageId,
        thumbnailStatus: 'Failed',
      });
    }
  }
}

export const thumbnailService = new ThumbnailService();
