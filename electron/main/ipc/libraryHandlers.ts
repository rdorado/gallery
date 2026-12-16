import { BrowserWindow, dialog, ipcMain } from 'electron';
import {
  deleteFolderById,
  getAllFolders,
  getFavoriteImageIds,
  saveAllFolders,
} from '../../../src/shared/database/db.js';
import type { FolderItem, UploadFilePayload } from '../../../src/shared/types/domain.js';
import type { ImageProcessTask } from '../../../src/shared/types/ipc.js';
import {
  deleteFolderFromDisk,
  saveUploadedImages,
  scanExternalDirectory,
  scanFoldersFromDisk,
  scanImagesFromDisk,
} from '../services/fileScanner.js';
import { imageWorkerHost } from '../services/imageWorkerHost.js';
import { IPC_CHANNELS } from './channels.js';

let foldersHydrated = false;

export function registerLibraryHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.LIBRARY_OPEN_DIALOG, async (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    const result = owner
      ? await dialog.showOpenDialog(owner, { properties: ['openDirectory'] })
      : await dialog.showOpenDialog({ properties: ['openDirectory'] });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    return scanExternalDirectory(result.filePaths[0]);
  });

  ipcMain.handle(IPC_CHANNELS.LIBRARY_GET_FOLDERS, async () => {
    let folders = await getAllFolders();
    if (!foldersHydrated && folders.length === 0) {
      foldersHydrated = true;
      const diskFolders = scanFoldersFromDisk();
      if (diskFolders.length > 0) {
        await saveAllFolders(diskFolders);
        folders = diskFolders;
      }
    }
    return folders;
  });

  ipcMain.handle(IPC_CHANNELS.LIBRARY_SAVE_FOLDERS, async (_event, folders: unknown) => {
    if (!Array.isArray(folders)) {
      throw new Error('Invalid folders payload');
    }
    foldersHydrated = true;
    await saveAllFolders(folders as FolderItem[]);
    return folders as FolderItem[];
  });

  ipcMain.handle(IPC_CHANNELS.LIBRARY_DELETE_FOLDER, async (_event, id: unknown) => {
    if (typeof id !== 'string' || !id.trim()) {
      throw new Error('Folder ID is required');
    }
    const dbFolders = await getAllFolders();
    const target = dbFolders.find((f) => f.id === id);
    if (target) {
      deleteFolderFromDisk(target.name);
    }
    return deleteFolderById(id);
  });

  ipcMain.handle(
    IPC_CHANNELS.LIBRARY_GET_IMAGES,
    async (_event, folder?: unknown, subfolder?: unknown) => {
      const folderArg = typeof folder === 'string' && folder.trim() ? folder : undefined;
      const subfolderArg = typeof subfolder === 'string' && subfolder.trim() ? subfolder : undefined;
      const images = scanImagesFromDisk(folderArg, subfolderArg);
      const { ids, names } = await getFavoriteImageIds();
      return images.map((img) => ({
        ...img,
        isFavorite: ids.has(img.id) || names.has(img.name),
      }));
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.LIBRARY_UPLOAD_IMAGES,
    async (
      _event,
      payload: { folder?: string; subfolder?: string; files?: UploadFilePayload[] }
    ) => {
      if (!payload || !Array.isArray(payload.files) || payload.files.length === 0) {
        throw new Error('No files provided for upload');
      }
      return saveUploadedImages(payload.folder, payload.subfolder, payload.files);
    }
  );

  ipcMain.handle(IPC_CHANNELS.WORKER_PROCESS_IMAGE, async (_event, task: ImageProcessTask) => {
    if (!task || typeof task.filePath !== 'string') {
      return { success: false, error: 'Invalid worker task payload' };
    }
    return imageWorkerHost.runTask(task);
  });
}
