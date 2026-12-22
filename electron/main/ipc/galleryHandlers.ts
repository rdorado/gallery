import { ipcMain } from 'electron';
import {
  deleteGalleryById,
  getAllGalleries,
  getGalleryImageRelations,
  removeGalleryImageRelation,
  saveAllGalleries,
  saveGalleryImageRelation,
} from '../../../src/shared/database/db.js';
import type { GalleryItemCategory } from '../../../src/shared/types/domain.js';
import { IPC_CHANNELS } from './channels.js';

export function registerGalleryHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.GALLERIES_GET_ALL, async () => getAllGalleries());

  ipcMain.handle(IPC_CHANNELS.GALLERIES_SAVE_ALL, async (_event, galleries: unknown) => {
    if (!Array.isArray(galleries)) {
      throw new Error('Invalid galleries payload');
    }
    await saveAllGalleries(galleries as GalleryItemCategory[]);
    return galleries as GalleryItemCategory[];
  });

  ipcMain.handle(IPC_CHANNELS.GALLERIES_DELETE, async (_event, id: unknown) => {
    if (typeof id !== 'string' || !id.trim()) {
      throw new Error('Gallery ID is required');
    }
    return deleteGalleryById(id);
  });

  ipcMain.handle(IPC_CHANNELS.GALLERIES_GET_RELATIONS, async () => getGalleryImageRelations());

  ipcMain.handle(
    IPC_CHANNELS.GALLERIES_ADD_RELATION,
    async (
      _event,
      payload: {
        galleryName: string;
        image: {
          id: string;
          name: string;
          folderId?: string;
          folderName?: string;
          src?: string;
          absolutePath?: string;
          subfolderName?: string;
          dimensions?: string;
          format?: string;
          sizeBytes?: number;
          mtimeMs?: number;
          width?: number;
          height?: number;
        };
      }
    ) => {
      if (!payload?.galleryName || !payload?.image?.id || !payload?.image?.name) {
        throw new Error('galleryName and valid image are required');
      }
      await saveGalleryImageRelation(payload.galleryName, payload.image);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.GALLERIES_REMOVE_RELATION,
    async (_event, payload: { galleryName: string; imageId: string }) => {
      if (!payload?.galleryName || !payload?.imageId) {
        throw new Error('galleryName and imageId are required');
      }
      await removeGalleryImageRelation(payload.galleryName, payload.imageId);
    }
  );
}
