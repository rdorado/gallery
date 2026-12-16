import { ipcMain } from 'electron';
import {
  getAllFavorites,
  getFavoriteImageIds,
  saveFavorite,
} from '../../../src/shared/database/db.js';
import { IPC_CHANNELS } from './channels.js';

export function registerFavoriteHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.FAVORITES_GET_ALL, async () => {
    const { ids, names } = await getFavoriteImageIds();
    const favorites = await getAllFavorites();
    return {
      success: true,
      favoriteIds: Array.from(ids),
      favoriteNames: Array.from(names),
      favorites,
    };
  });

  ipcMain.handle(
    IPC_CHANNELS.FAVORITES_SET,
    async (
      _event,
      payload: {
        imageId: string;
        isFavorite: boolean;
        imageName?: string;
        relativePath?: string;
        folderId?: string;
      }
    ) => {
      if (!payload?.imageId) {
        throw new Error('imageId is required');
      }
      await saveFavorite(
        payload.imageId,
        Boolean(payload.isFavorite),
        payload.imageName,
        payload.relativePath,
        payload.folderId
      );
      const { ids, names } = await getFavoriteImageIds();
      return {
        success: true,
        favoriteIds: Array.from(ids),
        favoriteNames: Array.from(names),
      };
    }
  );
}
