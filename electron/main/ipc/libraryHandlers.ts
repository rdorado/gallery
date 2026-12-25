import { BrowserWindow, dialog } from 'electron';
import { getFavoriteImageIds } from '../../../src/shared/database/db.js';
import type {
  FolderItem,
  PaginatedImagesQuery,
  ThumbnailRequestItem,
  UploadFilePayload,
} from '../../../src/shared/types/domain.js';
import type { ImageProcessTask } from '../../../src/shared/types/ipc.js';
import {
  saveUploadedImages,
  scanExternalDirectory,
  scanImagesFromDisk,
} from '../services/fileScanner.js';
import { galleryDataService } from '../services/galleryDataService.js';
import { imageWorkerHost } from '../services/imageWorkerHost.js';
import { IPC_CHANNELS } from './channels.js';
import { handleTrustedIpc } from './security.js';

let syncSubscribed = false;

const ALLOWED_WORKER_TASK_TYPES = new Set([
  'generate-thumbnail',
  'extract-metadata',
  'python-pipeline',
]);

function ensureSyncBroadcast(): void {
  if (syncSubscribed) return;
  syncSubscribed = true;

  galleryDataService.subscribeSyncEvents((payload) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send(IPC_CHANNELS.LIBRARY_SYNC_EVENT, payload);
      }
    }
  });
}

export function registerLibraryHandlers(): void {
  ensureSyncBroadcast();

  handleTrustedIpc(IPC_CHANNELS.LIBRARY_OPEN_DIALOG, async (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    const result = owner
      ? await dialog.showOpenDialog(owner, { properties: ['openDirectory'] })
      : await dialog.showOpenDialog({ properties: ['openDirectory'] });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    const imported = scanExternalDirectory(result.filePaths[0]);
    return galleryDataService.registerDirectoryImport(imported);
  });

  handleTrustedIpc(IPC_CHANNELS.LIBRARY_GET_FOLDERS, async () => {
    return galleryDataService.getFolders();
  });

  handleTrustedIpc(IPC_CHANNELS.LIBRARY_SAVE_FOLDERS, async (_event, folders: unknown) => {
    if (!Array.isArray(folders)) {
      throw new Error('Invalid folders payload');
    }
    return galleryDataService.saveFolders(folders as FolderItem[]);
  });

  handleTrustedIpc(IPC_CHANNELS.LIBRARY_DELETE_FOLDER, async (_event, id: unknown) => {
    if (typeof id !== 'string' || !id.trim()) {
      throw new Error('Folder ID is required');
    }
    return galleryDataService.deleteFolder(id);
  });

  handleTrustedIpc(
    IPC_CHANNELS.LIBRARY_GET_IMAGES,
    async (_event, folder?: unknown, subfolder?: unknown) => {
      const folderArg = typeof folder === 'string' && folder.trim() ? folder : undefined;
      const subfolderArg = typeof subfolder === 'string' && subfolder.trim() ? subfolder : undefined;

      // Ensure background indexing/reconciliation has populated SQLite first
      await galleryDataService.initialize();
      const page = await galleryDataService.queryImages({
        activeView: folderArg ? 'folder' : 'all',
        folderName: folderArg ?? null,
        subfolderName: subfolderArg ?? null,
        offset: 0,
        limit: 500,
      });

      if (page.items.length > 0) {
        return page.items;
      }

      const images = scanImagesFromDisk(folderArg, subfolderArg);
      const { ids, names } = await getFavoriteImageIds();
      return images.map((img) => ({
        ...img,
        isFavorite: ids.has(img.id) || names.has(img.name),
      }));
    }
  );

  handleTrustedIpc(
    IPC_CHANNELS.LIBRARY_QUERY_IMAGES,
    async (_event, query: PaginatedImagesQuery) => {
      if (!query || typeof query !== 'object') {
        return galleryDataService.queryImages({ activeView: 'all', offset: 0, limit: 100 });
      }
      return galleryDataService.queryImages(query);
    }
  );

  handleTrustedIpc(IPC_CHANNELS.LIBRARY_RECONCILE, async (_event, folderId?: unknown) => {
    const idArg = typeof folderId === 'string' && folderId.trim() ? folderId : undefined;
    return galleryDataService.reconcile(idArg);
  });

  handleTrustedIpc(
    IPC_CHANNELS.LIBRARY_UPLOAD_IMAGES,
    async (
      _event,
      payload: { folder?: string; folderId?: string; subfolder?: string; files?: UploadFilePayload[] }
    ) => {
      if (!payload || !Array.isArray(payload.files) || payload.files.length === 0) {
        throw new Error('No files provided for upload');
      }
      const saved = saveUploadedImages(payload.folder, payload.subfolder, payload.files);
      const ingested = await galleryDataService.ingestUploadedImages(
        payload.folder || 'General',
        saved,
        undefined,
        typeof payload.folderId === 'string' && payload.folderId.trim()
          ? payload.folderId.trim()
          : undefined
      );
      return ingested.images;
    }
  );

  handleTrustedIpc(
    IPC_CHANNELS.THUMBNAIL_REQUEST_BATCH,
    async (
      _event,
      payload: { items?: ThumbnailRequestItem[]; navigationEpoch?: number }
    ) => {
      if (!payload || !Array.isArray(payload.items)) {
        return { results: [] };
      }
      return galleryDataService.requestThumbnails(payload.items, payload.navigationEpoch);
    }
  );

  handleTrustedIpc(IPC_CHANNELS.THUMBNAIL_CANCEL, async (_event, imageIds?: unknown) => {
    const list = Array.isArray(imageIds)
      ? imageIds.filter((id): id is string => typeof id === 'string')
      : undefined;
    galleryDataService.cancelThumbnailTasks(list);
  });

  handleTrustedIpc(IPC_CHANNELS.THUMBNAIL_INVALIDATE, async (_event, imageId?: unknown) => {
    const idArg = typeof imageId === 'string' && imageId.trim() ? imageId : undefined;
    await galleryDataService.invalidateThumbnailCache(idArg);
  });

  handleTrustedIpc(IPC_CHANNELS.WORKER_PROCESS_IMAGE, async (_event, task: ImageProcessTask) => {
    if (
      !task ||
      typeof task.filePath !== 'string' ||
      !task.filePath.trim() ||
      !ALLOWED_WORKER_TASK_TYPES.has(task.type)
    ) {
      return { success: false, error: 'Invalid worker task payload' };
    }
    return imageWorkerHost.runTask(task);
  });
}
