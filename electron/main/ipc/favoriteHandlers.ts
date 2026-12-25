import {
  getAllFavorites,
  getFavoriteImageIds,
  saveFavorite,
} from '../../../src/shared/database/db.js';
import { IPC_CHANNELS } from './channels.js';
import { handleTrustedIpc } from './security.js';

export function registerFavoriteHandlers(): void {
  handleTrustedIpc(IPC_CHANNELS.FAVORITES_GET_ALL, async () => {
    const { ids, names } = await getFavoriteImageIds();
    const favorites = await getAllFavorites();
    return {
      success: true,
      favoriteIds: Array.from(ids),
      favoriteNames: Array.from(names),
      favorites,
    };
  });

  handleTrustedIpc(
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
      if (typeof payload?.imageId !== 'string' || !payload.imageId.trim()) {
        throw new Error('imageId is required');
      }
      await saveFavorite(
        payload.imageId,
        Boolean(payload.isFavorite),
        typeof payload.imageName === 'string' ? payload.imageName : undefined,
        typeof payload.relativePath === 'string' ? payload.relativePath : undefined,
        typeof payload.folderId === 'string' ? payload.folderId : undefined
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
