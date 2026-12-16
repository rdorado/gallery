import { contextBridge, ipcRenderer } from 'electron';
import type { ElectronAPI } from '../../src/shared/types/ipc.js';
import { IPC_CHANNELS } from '../main/ipc/channels.js';

const electronAPI: ElectronAPI = {
  minimize: () => ipcRenderer.send(IPC_CHANNELS.WINDOW_MINIMIZE),
  maximize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MAXIMIZE),
  close: () => ipcRenderer.send(IPC_CHANNELS.WINDOW_CLOSE),
  isMaximized: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_IS_MAXIMIZED),
  onWindowStateChanged: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, isMaximized: boolean) => {
      callback(isMaximized);
    };
    ipcRenderer.on(IPC_CHANNELS.WINDOW_STATE_CHANGED, listener);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.WINDOW_STATE_CHANGED, listener);
  },

  openDirectoryDialog: () => ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_OPEN_DIALOG),
  getFolders: () => ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_GET_FOLDERS),
  saveFolders: (folders) => ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_SAVE_FOLDERS, folders),
  deleteFolder: (id) => ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_DELETE_FOLDER, id),
  getImages: (folder, subfolder) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_GET_IMAGES, folder, subfolder),
  uploadImages: (payload) => ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_UPLOAD_IMAGES, payload),

  getGalleries: () => ipcRenderer.invoke(IPC_CHANNELS.GALLERIES_GET_ALL),
  saveGalleries: (galleries) => ipcRenderer.invoke(IPC_CHANNELS.GALLERIES_SAVE_ALL, galleries),
  deleteGallery: (id) => ipcRenderer.invoke(IPC_CHANNELS.GALLERIES_DELETE, id),
  getGalleryRelations: () => ipcRenderer.invoke(IPC_CHANNELS.GALLERIES_GET_RELATIONS),
  addGalleryImageRelation: (galleryName, image) =>
    ipcRenderer.invoke(IPC_CHANNELS.GALLERIES_ADD_RELATION, { galleryName, image }),
  removeGalleryImageRelation: (galleryName, imageId) =>
    ipcRenderer.invoke(IPC_CHANNELS.GALLERIES_REMOVE_RELATION, { galleryName, imageId }),

  getAllImageTags: () => ipcRenderer.invoke(IPC_CHANNELS.TAGS_GET_ALL),
  getImageTags: (imageId) => ipcRenderer.invoke(IPC_CHANNELS.TAGS_GET_BY_IMAGE, imageId),
  addImageTag: (tagName, image) =>
    ipcRenderer.invoke(IPC_CHANNELS.TAGS_ADD, { tagName, image }),
  removeImageTag: (tagName, imageId) =>
    ipcRenderer.invoke(IPC_CHANNELS.TAGS_REMOVE, { tagName, imageId }),

  getFavorites: () => ipcRenderer.invoke(IPC_CHANNELS.FAVORITES_GET_ALL),
  setFavorite: (payload) => ipcRenderer.invoke(IPC_CHANNELS.FAVORITES_SET, payload),

  processImageTask: (task) => ipcRenderer.invoke(IPC_CHANNELS.WORKER_PROCESS_IMAGE, task),
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
