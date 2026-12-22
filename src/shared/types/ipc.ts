import type {
  CopyImagesRequest,
  CopyImagesResponse,
  DeleteImagesRequest,
  DeleteImagesResponse,
  DetectedImageFormat,
  DirectoryImportResult,
  FavoriteRecord,
  FolderItem,
  GalleryImageRelation,
  GalleryItemCategory,
  ImageCardItem,
  ImageTagRelation,
  PaginatedImagesQuery,
  PaginatedImagesResult,
  ReconciliationSummary,
  SaveFormatCapability,
  SaveImageAsRequest,
  SaveImageAsResponse,
  SyncEventPayload,
  ThumbnailBatchResponse,
  ThumbnailRequestItem,
  UploadFilePayload,
} from './domain.js';

export interface ApiSuccessResponse<T = Record<string, unknown>> {
  success: boolean;
  error?: string;
  data?: T;
}

export interface WindowStatusResponse {
  isElectron: boolean;
  isMaximized: boolean;
}

export interface FavoritesResponse {
  success: boolean;
  favoriteIds: string[];
  favoriteNames: string[];
  favorites?: FavoriteRecord[];
}

export interface ImageProcessTask {
  type: 'extract-metadata' | 'generate-thumbnail' | 'python-pipeline';
  filePath: string;
  outputPath?: string;
  options?: {
    maxDimension?: number;
    quality?: number;
    format?: 'webp';
  };
}

export interface ImageProcessResult {
  success: boolean;
  width?: number;
  height?: number;
  dimensions?: string;
  sizeBytes?: number;
  byteSize?: number;
  format?: string;
  outputPath?: string;
  error?: string;
}

export interface ElectronAPI {
  // Window controls
  minimize: () => void;
  maximize: () => Promise<boolean> | void;
  close: () => void;
  isMaximized: () => Promise<boolean>;
  onWindowStateChanged?: (callback: (isMaximized: boolean) => void) => () => void;

  // Library & native filesystem
  openDirectoryDialog: () => Promise<DirectoryImportResult | null>;
  getFolders: () => Promise<FolderItem[]>;
  saveFolders: (folders: FolderItem[]) => Promise<FolderItem[]>;
  deleteFolder: (id: string) => Promise<FolderItem[]>;
  getImages: (folder?: string, subfolder?: string) => Promise<ImageCardItem[]>;
  queryImages: (query: PaginatedImagesQuery) => Promise<PaginatedImagesResult>;
  reconcileLibrary: (folderId?: string) => Promise<ReconciliationSummary>;
  uploadImages: (payload: {
    folder: string;
    folderId?: string;
    subfolder?: string;
    files: UploadFilePayload[];
  }) => Promise<ImageCardItem[]>;

  // Thumbnail pipeline & cache
  requestThumbnails: (
    items: ThumbnailRequestItem[],
    navigationEpoch?: number
  ) => Promise<ThumbnailBatchResponse>;
  cancelThumbnailTasks: (imageIds?: string[]) => Promise<void>;
  invalidateThumbnailCache: (imageId?: string) => Promise<void>;

  // Incremental filesystem & thumbnail sync events
  onSyncEvent?: (callback: (event: SyncEventPayload) => void) => () => void;

  // Galleries
  getGalleries: () => Promise<GalleryItemCategory[]>;
  saveGalleries: (galleries: GalleryItemCategory[]) => Promise<GalleryItemCategory[]>;
  deleteGallery: (id: string) => Promise<GalleryItemCategory[]>;
  getGalleryRelations: () => Promise<GalleryImageRelation[]>;
  addGalleryImageRelation: (
    galleryName: string,
    image: Pick<ImageCardItem, 'id' | 'name' | 'folderName' | 'src'> &
      Partial<
        Pick<
          ImageCardItem,
          | 'folderId'
          | 'absolutePath'
          | 'subfolderName'
          | 'dimensions'
          | 'format'
          | 'sizeBytes'
          | 'mtimeMs'
          | 'width'
          | 'height'
        >
      >
  ) => Promise<void>;
  removeGalleryImageRelation: (galleryName: string, imageId: string) => Promise<void>;

  // Tags
  getAllImageTags: () => Promise<ImageTagRelation[]>;
  getImageTags: (imageId: string) => Promise<string[]>;
  addImageTag: (
    tagName: string,
    image: Pick<ImageCardItem, 'id' | 'name' | 'folderName' | 'src'>
  ) => Promise<string[]>;
  removeImageTag: (tagName: string, imageId: string) => Promise<string[]>;

  // Favorites
  getFavorites: () => Promise<FavoritesResponse>;
  setFavorite: (payload: {
    imageId: string;
    isFavorite: boolean;
    imageName?: string;
    relativePath?: string;
    folderId?: string;
  }) => Promise<FavoritesResponse>;

  // Worker & Processing Graph bridge
  processImageTask?: (task: ImageProcessTask) => Promise<ImageProcessResult>;

  // File management, format detection & Save As
  pickDestinationFolder?: (options?: { title?: string; defaultPath?: string }) => Promise<string | null>;
  deleteImages?: (request: DeleteImagesRequest) => Promise<DeleteImagesResponse>;
  copyImages?: (request: CopyImagesRequest) => Promise<CopyImagesResponse>;
  cancelFileOperation?: (operationId: string) => Promise<void>;
  detectImageFormat?: (params: { id?: string; absolutePath?: string; relativePath?: string }) => Promise<DetectedImageFormat>;
  getSupportedSaveFormats?: () => Promise<SaveFormatCapability[]>;
  saveImageAs?: (request: SaveImageAsRequest) => Promise<SaveImageAsResponse>;
}
