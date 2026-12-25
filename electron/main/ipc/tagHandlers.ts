import {
  getAllImageTagRelations,
  getImageTags,
  removeImageTagRelation,
  saveImageTagRelation,
} from '../../../src/shared/database/db.js';
import { IPC_CHANNELS } from './channels.js';
import { handleTrustedIpc } from './security.js';

export function registerTagHandlers(): void {
  handleTrustedIpc(IPC_CHANNELS.TAGS_GET_ALL, async () => getAllImageTagRelations());

  handleTrustedIpc(IPC_CHANNELS.TAGS_GET_BY_IMAGE, async (_event, imageId: unknown) => {
    if (typeof imageId !== 'string' || !imageId.trim()) {
      return [];
    }
    return getImageTags(imageId);
  });

  handleTrustedIpc(
    IPC_CHANNELS.TAGS_ADD,
    async (
      _event,
      payload: {
        tagName: string;
        image: { id: string; name: string; folderName?: string; src?: string };
      }
    ) => {
      if (
        typeof payload?.tagName !== 'string' ||
        !payload.tagName.trim() ||
        typeof payload?.image?.id !== 'string' ||
        !payload.image.id.trim()
      ) {
        throw new Error('tagName and image are required');
      }
      await saveImageTagRelation(payload.tagName, payload.image);
      return getImageTags(payload.image.id);
    }
  );

  handleTrustedIpc(
    IPC_CHANNELS.TAGS_REMOVE,
    async (_event, payload: { tagName: string; imageId: string }) => {
      if (
        typeof payload?.tagName !== 'string' ||
        !payload.tagName.trim() ||
        typeof payload?.imageId !== 'string' ||
        !payload.imageId.trim()
      ) {
        throw new Error('tagName and imageId are required');
      }
      await removeImageTagRelation(payload.tagName, payload.imageId);
      return getImageTags(payload.imageId);
    }
  );
}
