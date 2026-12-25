import { BrowserWindow, dialog, shell } from 'electron';
import type {
  CopyImagesRequest,
  DeleteImagesRequest,
  SaveImageAsRequest,
} from '../../../src/shared/types/domain.js';
import { fileOperationsService } from '../services/fileOperationsService.js';
import { galleryDataService } from '../services/galleryDataService.js';
import { IPC_CHANNELS } from './channels.js';
import { handleTrustedIpc } from './security.js';

export function registerFileOpsHandlers(): void {
  fileOperationsService.configureDefaults({
    trashItem: (filePath) => shell.trashItem(filePath),
    onSyncEvent: (event) => galleryDataService.emitSyncEvent(event),
  });

  handleTrustedIpc(
    IPC_CHANNELS.FILEOPS_PICK_DESTINATION,
    async (event, options?: { title?: string; defaultPath?: string }) => {
      const owner = BrowserWindow.fromWebContents(event.sender);
      const dialogOpts: Electron.OpenDialogOptions = {
        title:
          typeof options?.title === 'string' && options.title.trim()
            ? options.title.trim()
            : 'Select Destination Folder',
        defaultPath:
          typeof options?.defaultPath === 'string' && options.defaultPath.trim()
            ? options.defaultPath.trim()
            : undefined,
        properties: ['openDirectory', 'createDirectory'],
      };
      const result = owner
        ? await dialog.showOpenDialog(owner, dialogOpts)
        : await dialog.showOpenDialog(dialogOpts);
      if (result.canceled || result.filePaths.length === 0) {
        return null;
      }
      return result.filePaths[0];
    }
  );

  handleTrustedIpc(IPC_CHANNELS.FILEOPS_DELETE_IMAGES, async (_event, request: DeleteImagesRequest) => {
    if (!request || !Array.isArray(request.items)) {
      throw new Error('Invalid delete request payload');
    }
    return fileOperationsService.deleteImages(request);
  });

  handleTrustedIpc(IPC_CHANNELS.FILEOPS_COPY_IMAGES, async (_event, request: CopyImagesRequest) => {
    if (!request || !Array.isArray(request.items) || typeof request.destinationDir !== 'string') {
      throw new Error('Invalid copy request payload');
    }
    return fileOperationsService.copyImages(request);
  });

  handleTrustedIpc(IPC_CHANNELS.FILEOPS_CANCEL_OPERATION, async (_event, operationId: unknown) => {
    if (typeof operationId === 'string' && operationId.trim()) {
      fileOperationsService.cancelOperation(operationId.trim());
    }
  });

  handleTrustedIpc(
    IPC_CHANNELS.FILEOPS_DETECT_FORMAT,
    async (_event, params: { id?: string; absolutePath?: string; relativePath?: string }) => {
      if (!params || typeof params !== 'object') {
        return { format: 'Unknown', source: 'unknown' };
      }
      return fileOperationsService.detectRealImageFormat(params);
    }
  );

  handleTrustedIpc(IPC_CHANNELS.FILEOPS_SUPPORTED_FORMATS, async () => {
    return fileOperationsService.getSupportedSaveFormats();
  });

  handleTrustedIpc(IPC_CHANNELS.FILEOPS_SAVE_IMAGE_AS, async (_event, request: SaveImageAsRequest) => {
    if (!request || !request.sourceImage || typeof request.destinationDir !== 'string') {
      throw new Error('Invalid Save As request payload');
    }
    return fileOperationsService.saveImageAs(request);
  });
}
