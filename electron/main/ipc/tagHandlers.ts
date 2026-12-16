import { ipcMain } from 'electron';
import {
  getAllImageTagRelations,
  getImageTags,
  removeImageTagRelation,
  saveImageTagRelation,
} from '../../../src/shared/database/db.js';
import { IPC_CHANNELS } from './channels.js';

export function registerTagHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.TAGS_GET_ALL, async () => getAllImageTagRelations());

  ipcMain.handle(IPC_CHANNELS.TAGS_GET_BY_IMAGE, async (_event, imageId: unknown) => {
    if (typeof imageId !== 'string' || !imageId.trim()) {
      return [];
    }
    return getImageTags(imageId);
  });

  ipcMain.handle(
    IPC_CHANNELS.TAGS_ADD,
    async (
      _event,
      payload: {
        tagName: string;
        image: { id: string; name: string; folderName?: string; src?: string };
      }
    ) => {
      if (!payload?.tagName || !payload?.image?.id) {
        throw new Error('tagName and image are required');
      }
      await saveImageTagRelation(payload.tagName, payload.image);
      return getImageTags(payload.image.id);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.TAGS_REMOVE,
    async (_event, payload: { tagName: string; imageId: string }) => {
      if (!payload?.tagName || !payload?.imageId) {
        throw new Error('tagName and imageId are required');
      }
      await removeImageTagRelation(payload.tagName, payload.imageId);
      return getImageTags(payload.imageId);
    }
  );
}
