import { getDb, type SqliteDb } from '../../../src/shared/database/db.js';
import type {
  DirectoryImportResult,
  FolderItem,
  ImageCardItem,
  PaginatedImagesQuery,
  PaginatedImagesResult,
  ReconciliationSummary,
  SyncEventPayload,
  ThumbnailBatchResponse,
  ThumbnailRequestItem,
} from '../../../src/shared/types/domain.js';
import { fileSystemSyncService, type SyncListener } from './fileSystemSyncService.js';
import { folderRegistryService } from './folderRegistryService.js';
import { imageIndexService } from './imageIndexService.js';
import { thumbnailCacheService } from './thumbnailCacheService.js';
import { thumbnailService } from './thumbnailService.js';
import { thumbnailTaskQueue } from './thumbnailTaskQueue.js';

export class GalleryDataService {
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private listeners = new Set<SyncListener>();
  private unsubSync: (() => void) | null = null;
  private unsubThumb: (() => void) | null = null;

  constructor() {
    this.ensureForwardingSubscriptions();
  }

  private ensureForwardingSubscriptions(): void {
    if (!this.unsubSync) {
      this.unsubSync = fileSystemSyncService.subscribe((ev) => this.broadcast(ev));
    }
    if (!this.unsubThumb) {
      this.unsubThumb = thumbnailService.subscribe((ev) => this.broadcast(ev));
    }
  }

  private broadcast(payload: SyncEventPayload): void {
    for (const listener of this.listeners) {
      try {
        listener(payload);
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  public subscribeSyncEvents(listener: SyncListener): () => void {
    this.ensureForwardingSubscriptions();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public async initialize(customDb?: SqliteDb): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const db = customDb || (await getDb());
      const folders = await folderRegistryService.getRegisteredFolders(db);
      await fileSystemSyncService.reconcileAllFolders(undefined, db);

      for (const folder of folders) {
        const resolved = folderRegistryService.resolveDiskPath(folder);
        if (resolved) {
          fileSystemSyncService.startWatchingFolder(resolved);
        }
      }
      this.initialized = true;
    })().finally(() => {
      this.initPromise = null;
    });

    return this.initPromise;
  }

  public async getFolders(customDb?: SqliteDb): Promise<FolderItem[]> {
    const db = customDb || (await getDb());
    const folders = await folderRegistryService.getRegisteredFolders(db);
    if (!this.initialized && !this.initPromise) {
      void this.initialize(db);
    }
    return folders;
  }

  public async saveFolders(folders: FolderItem[], customDb?: SqliteDb): Promise<FolderItem[]> {
    const db = customDb || (await getDb());
    const saved = await folderRegistryService.saveFolders(folders, db);
    for (const folder of saved) {
      const resolved = folderRegistryService.resolveDiskPath(folder);
      if (resolved) {
        fileSystemSyncService.startWatchingFolder(resolved);
        // Schedule quick background reconciliation for newly registered external folders
        const existingCount = await db.get<{ cnt: number }>(
          'SELECT COUNT(*) as cnt FROM images WHERE folder_id = ?',
          folder.id
        );
        if ((existingCount?.cnt ?? 0) === 0) {
          await fileSystemSyncService.reconcileFolder(resolved, db);
        }
      }
    }
    return folderRegistryService.getRegisteredFolders(db);
  }

  public async deleteFolder(id: string, customDb?: SqliteDb): Promise<FolderItem[]> {
    const db = customDb || (await getDb());
    fileSystemSyncService.stopWatchingFolder(id);

    const indexed = await imageIndexService.getIndexedRowsForFolder(id, db);
    for (const row of indexed) {
      thumbnailTaskQueue.markImageDeleted(row.id);
      await thumbnailCacheService.removeImageCacheEntries(row.id, db);
    }

    return folderRegistryService.unregisterFolder(id, true, db);
  }

  public async registerDirectoryImport(
    imported: DirectoryImportResult,
    customDb?: SqliteDb
  ): Promise<DirectoryImportResult> {
    const db = customDb || (await getDb());
    const existingFolders = await folderRegistryService.getRegisteredFolders(db);
    const isWindows = process.platform === 'win32';
    const existing = existingFolders.find((f) => {
      const pathMatch =
        Boolean(f.path && imported.rootPath) &&
        (isWindows
          ? f.path!.toLowerCase() === imported.rootPath.toLowerCase()
          : f.path === imported.rootPath);
      return pathMatch || f.name.toLowerCase() === imported.folderName.toLowerCase();
    });

    const folderId = existing?.id || `f-${Date.now()}`;
    const folderItem: FolderItem = existing
      ? {
          ...existing,
          path: imported.rootPath,
          expanded: true,
          subfolders: imported.subfolders,
          itemCount: imported.images.length,
        }
      : {
          id: folderId,
          name: imported.folderName,
          path: imported.rootPath,
          itemCount: imported.images.length,
          expanded: true,
          subfolders: imported.subfolders,
        };

    if (!existing) {
      await folderRegistryService.registerDirectoryFolder(folderItem, db);
    } else {
      const nextFolders = existingFolders.map((f) => (f.id === existing.id ? folderItem : f));
      await folderRegistryService.saveFolders(nextFolders, db);
    }

    await imageIndexService.ensureFolderRow(folderItem, db);
    const scopedImages = imported.images.map((img) => ({ ...img, folderId }));
    await imageIndexService.upsertImages(folderId, scopedImages, db);
    const refreshed =
      (await folderRegistryService.refreshFolderTreeCounts(folderId, db)) || folderItem;

    const resolved = folderRegistryService.resolveDiskPath(refreshed);
    if (resolved) {
      fileSystemSyncService.startWatchingFolder(resolved);
    }

    return {
      ...imported,
      folder: refreshed,
      images: scopedImages,
    };
  }

  public async ingestUploadedImages(
    folderName: string,
    uploadedImages: ImageCardItem[],
    customDb?: SqliteDb
  ): Promise<{ folder: FolderItem; images: ImageCardItem[] }> {
    const db = customDb || (await getDb());
    const cleanName = folderName.trim() || 'General';
    const existingFolders = await folderRegistryService.getRegisteredFolders(db);
    const existing = existingFolders.find(
      (f) => f.name.toLowerCase() === cleanName.toLowerCase()
    );

    const folderId =
      existing?.id || `f-${cleanName}`.replace(/[^a-zA-Z0-9-]/g, '_');
    const folderItem: FolderItem = existing || {
      id: folderId,
      name: cleanName,
      path: `/local/${cleanName}`,
      itemCount: uploadedImages.length,
      expanded: true,
      subfolders: [],
    };

    if (!existing) {
      await folderRegistryService.registerDirectoryFolder(folderItem, db);
    }

    await imageIndexService.ensureFolderRow(folderItem, db);
    const scopedImages = uploadedImages.map((img) => ({
      ...img,
      folderId,
      folderName: cleanName,
    }));
    await imageIndexService.upsertImages(folderId, scopedImages, db);

    const refreshedFolder =
      (await folderRegistryService.refreshFolderTreeCounts(folderId, db)) || folderItem;

    const resolved = folderRegistryService.resolveDiskPath(refreshedFolder);
    if (resolved) {
      fileSystemSyncService.startWatchingFolder(resolved);
    }

    const hydratedImages: ImageCardItem[] = [];
    for (const img of scopedImages) {
      const fromDb = await imageIndexService.getImageById(img.id, db);
      hydratedImages.push(fromDb || img);
    }

    const updatedFolders = await folderRegistryService.getRegisteredFolders(db);
    this.broadcast({
      type: 'folder-counts-updated',
      folderId,
      folders: updatedFolders,
    });

    return { folder: refreshedFolder, images: hydratedImages };
  }

  public async queryImages(
    query: PaginatedImagesQuery,
    customDb?: SqliteDb
  ): Promise<PaginatedImagesResult> {
    const db = customDb || (await getDb());
    if (!this.initialized) {
      await this.initialize(db);
    }
    return imageIndexService.queryImagesPage(query, db);
  }

  public async reconcile(
    folderId?: string,
    customDb?: SqliteDb
  ): Promise<ReconciliationSummary> {
    return fileSystemSyncService.reconcileAllFolders(folderId, customDb);
  }

  public async requestThumbnails(
    items: ThumbnailRequestItem[],
    navigationEpoch?: number,
    customDb?: SqliteDb
  ): Promise<ThumbnailBatchResponse> {
    return thumbnailService.requestThumbnails(items, navigationEpoch, customDb);
  }

  public cancelThumbnailTasks(imageIds?: string[]): number {
    if (!imageIds || imageIds.length === 0) {
      thumbnailTaskQueue.advanceEpoch();
    }
    return thumbnailTaskQueue.cancelTasks(imageIds);
  }

  public async invalidateThumbnailCache(imageId?: string, customDb?: SqliteDb): Promise<void> {
    if (imageId) {
      await thumbnailCacheService.invalidateImage(imageId, customDb);
    } else {
      await thumbnailCacheService.clearAll(customDb);
    }
  }

  public async shutdown(): Promise<void> {
    if (this.initPromise) {
      await this.initPromise.catch(() => {});
    }
    this.initialized = false;
    await fileSystemSyncService.stopAllWatchers();
  }
}

export const galleryDataService = new GalleryDataService();
