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
import { handleTrustedIpc } from './security.js';

export function registerGalleryHandlers(): void {
  handleTrustedIpc(IPC_CHANNELS.GALLERIES_GET_ALL, async () => getAllGalleries());

  handleTrustedIpc(IPC_CHANNELS.GALLERIES_SAVE_ALL, async (_event, galleries: unknown) => {
    if (!Array.isArray(galleries)) {
      throw new Error('Invalid galleries payload');
    }
    await saveAllGalleries(galleries as GalleryItemCategory[]);
    return galleries as GalleryItemCategory[];
  });

  handleTrustedIpc(IPC_CHANNELS.GALLERIES_DELETE, async (_event, id: unknown) => {
    if (typeof id !== 'string' || !id.trim()) {
      throw new Error('Gallery ID is required');
    }
    return deleteGalleryById(id);
  });

  handleTrustedIpc(IPC_CHANNELS.GALLERIES_GET_RELATIONS, async () => getGalleryImageRelations());

  handleTrustedIpc(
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
      if (
        typeof payload?.galleryName !== 'string' ||
        !payload.galleryName.trim() ||
        typeof payload?.image?.id !== 'string' ||
        !payload.image.id.trim() ||
        typeof payload?.image?.name !== 'string' ||
        !payload.image.name.trim()
      ) {
        throw new Error('galleryName and valid image are required');
      }
      await saveGalleryImageRelation(payload.galleryName, payload.image);
    }
  );

  handleTrustedIpc(
    IPC_CHANNELS.GALLERIES_REMOVE_RELATION,
    async (_event, payload: { galleryName: string; imageId: string }) => {
      if (
        typeof payload?.galleryName !== 'string' ||
        !payload.galleryName.trim() ||
        typeof payload?.imageId !== 'string' ||
        !payload.imageId.trim()
      ) {
        throw new Error('galleryName and imageId are required');
      }
      await removeGalleryImageRelation(payload.galleryName, payload.imageId);
    }
  );
}
