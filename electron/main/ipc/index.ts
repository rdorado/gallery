import { registerFavoriteHandlers } from './favoriteHandlers.js';
import { registerFileOpsHandlers } from './fileOpsHandlers.js';
import { registerGalleryHandlers } from './galleryHandlers.js';
import { registerLibraryHandlers } from './libraryHandlers.js';
import { registerTagHandlers } from './tagHandlers.js';
import { registerWindowHandlers } from './windowHandlers.js';

export function registerAllIpcHandlers(): void {
  registerWindowHandlers();
  registerLibraryHandlers();
  registerFileOpsHandlers();
  registerGalleryHandlers();
  registerTagHandlers();
  registerFavoriteHandlers();
}
