export type ViewMode = 'grid' | 'masonry' | 'list';

export type SortOption = 'name-asc' | 'name-desc' | 'dimensions' | 'format';

export type ActiveViewType = 'all' | 'favorites' | 'folder' | 'gallery';

export type ThemeMode = 'dark' | 'light';

export type IndexingStatus = 'Indexed' | 'Pending' | 'Missing' | 'Error';

export type ThumbnailStatus =
  | 'Missing'
  | 'Queued'
  | 'Processing'
  | 'Ready'
  | 'Failed'
  | 'Invalidated';

export type ThumbnailVariant = 'grid-320' | 'grid-640';

export type TaskPriority = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export interface SubfolderItem {
  id: string;
  name: string;
  path?: string;
  itemCount?: number;
  expanded?: boolean;
  subfolders?: SubfolderItem[];
}

export interface FolderItem {
  id: string;
  name: string;
  path?: string;
  itemCount: number;
  expanded?: boolean;
  subfolders?: SubfolderItem[];
}

export interface GalleryItemCategory {
  id: string;
  name: string;
  itemCount: number;
  colorClass: string;
}

export interface ImageCardItem {
  id: string;
  name: string;
  folderId?: string;
  folderName: string;
  subfolderId?: string;
  subfolderName?: string;
  src: string;
  absolutePath?: string;
  relativePath?: string;
  extension?: string;
  dimensions: string;
  width?: number;
  height?: number;
  format: string;
  size?: string;
  sizeBytes?: number;
  mtimeMs?: number;
  modified?: string;
  indexingStatus?: IndexingStatus;
  lastVerifiedAt?: string;
  thumbnailUrl?: string;
  thumbnailStatus?: ThumbnailStatus;
  thumbnailKey?: string;
  isFavorite?: boolean;
  isInspected?: boolean;
  galleries?: string[];
  tags?: string[];
}

export interface ThumbnailRecord {
  id: string;
  imageId: string;
  variant: ThumbnailVariant;
  cachePath: string;
  sourceSizeBytes: number;
  sourceMtimeMs: number;
  generatorVersion: number;
  status: ThumbnailStatus;
  format: string;
  width?: number | null;
  height?: number | null;
  byteSize?: number;
  createdAt?: string;
  lastAccessedAt?: string;
  errorMessage?: string | null;
}

export interface PaginatedImagesQuery {
  activeView: ActiveViewType;
  folderId?: string | null;
  folderName?: string | null;
  subfolderName?: string | null;
  galleryId?: string | null;
  galleryName?: string | null;
  searchQuery?: string;
  formatFilter?: string;
  tagFilters?: string[];
  tagInputFilter?: string;
  sortOption?: SortOption;
  offset?: number;
  limit?: number;
}

export interface PaginatedImagesResult {
  items: ImageCardItem[];
  totalCount: number;
  totalSizeBytes: number;
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface ThumbnailRequestItem {
  imageId: string;
  priority: TaskPriority;
  variant?: ThumbnailVariant;
}

export interface ThumbnailBatchResponse {
  results: Array<{
    imageId: string;
    status: ThumbnailStatus;
    thumbnailUrl?: string;
    thumbnailKey?: string;
    width?: number;
    height?: number;
  }>;
}

export interface ReconciliationSummary {
  folderId?: string;
  added: number;
  modified: number;
  deleted: number;
  renamed: number;
  durationMs: number;
}

export type SyncEventType =
  | 'file-added'
  | 'file-deleted'
  | 'file-modified'
  | 'file-renamed'
  | 'directory-added'
  | 'directory-deleted'
  | 'reconciled'
  | 'thumbnail-ready'
  | 'thumbnail-failed'
  | 'folder-counts-updated'
  | 'permission-denied';

export interface SyncEventPayload {
  type: SyncEventType;
  folderId?: string;
  folderName?: string;
  image?: ImageCardItem;
  imageId?: string;
  oldImageId?: string;
  thumbnailUrl?: string;
  thumbnailStatus?: ThumbnailStatus;
  thumbnailKey?: string;
  width?: number;
  height?: number;
  folders?: FolderItem[];
  summary?: ReconciliationSummary;
  errorMessage?: string;
  path?: string;
}

export interface GalleryImageRelation {
  id?: number;
  gallery_id: string;
  image_id: string;
  gallery_name?: string;
  image_name?: string;
  relative_path?: string;
  folder_id?: string;
  created_at?: string;
}

export interface ImageTagRelation {
  id?: number;
  tag_id: string;
  image_id: string;
  tag_name?: string;
  image_name?: string;
  relative_path?: string;
  created_at?: string;
}

export interface FavoriteRecord {
  image_id: string;
  image_name: string | null;
  relative_path: string | null;
  folder_id: string | null;
  created_at?: string;
}

export interface AppStatus {
  status: string;
  app: string;
}

export interface UploadFilePayload {
  name: string;
  data: string;
  subfolder?: string;
}

export interface DirectoryImportResult {
  folderName: string;
  rootPath: string;
  folder?: FolderItem;
  subfolders: SubfolderItem[];
  directFileCount: number;
  images: ImageCardItem[];
}

export interface FileOpItemRef {
  id: string;
  name: string;
  absolutePath?: string;
  relativePath?: string;
  folderId?: string;
  folderName?: string;
}

export interface DeleteItemResult {
  id: string;
  name: string;
  path?: string;
  success: boolean;
  method?: 'trash' | 'permanent';
  trashUnavailable?: boolean;
  errorCode?: string;
  errorMessage?: string;
}

export interface DeleteImagesRequest {
  items: FileOpItemRef[];
  allowPermanent?: boolean;
}

export interface DeleteImagesResponse {
  succeeded: DeleteItemResult[];
  failed: DeleteItemResult[];
  trashUnavailableCount: number;
  folders?: FolderItem[];
}

export type CopyConflictStrategy = 'ask' | 'skip' | 'replace' | 'keep-both' | 'cancel';

export interface CopyConflictInfo {
  id: string;
  name: string;
  sourcePath: string;
  destinationPath: string;
  sourceSizeBytes: number;
  destinationSizeBytes: number;
}

export interface CopyItemResult {
  id: string;
  name: string;
  sourcePath?: string;
  destinationPath?: string;
  status: 'copied' | 'skipped' | 'conflict' | 'failed' | 'cancelled';
  errorCode?: string;
  errorMessage?: string;
  indexedImage?: ImageCardItem;
}

export interface CopyImagesRequest {
  items: FileOpItemRef[];
  destinationDir: string;
  conflictStrategy: CopyConflictStrategy;
  operationId?: string;
  perFileDecisions?: Record<string, 'skip' | 'replace' | 'keep-both' | 'cancel'>;
}

export interface CopyImagesResponse {
  cancelled: boolean;
  destinationDir: string;
  copied: CopyItemResult[];
  skipped: CopyItemResult[];
  conflicts: CopyConflictInfo[];
  failed: CopyItemResult[];
  folders?: FolderItem[];
}

export interface DetectedImageFormat {
  format: string;
  mimeType?: string;
  extension?: string;
  source: 'magic-bytes' | 'sharp-metadata' | 'unknown';
  width?: number;
  height?: number;
  hasAlpha?: boolean;
  isAnimated?: boolean;
  pages?: number;
}

export interface SaveFormatCapability {
  id: 'original' | 'jpeg' | 'png' | 'webp' | 'tiff' | 'gif' | 'avif';
  label: string;
  extension: string;
  lossy: boolean;
  supportsAlpha: boolean;
  supportsAnimation: boolean;
  available: boolean;
}

export interface SaveImageAsRequest {
  sourceImage: FileOpItemRef;
  destinationDir: string;
  fileName: string;
  outputFormat: SaveFormatCapability['id'];
  quality?: number;
  confirmOverwrite?: boolean;
}

export interface SaveImageAsResponse {
  success: boolean;
  cancelled?: boolean;
  requiresOverwriteConfirmation?: boolean;
  isOriginalFile?: boolean;
  destinationPath?: string;
  outputFormat?: string;
  sizeBytes?: number;
  warnings: string[];
  errorCode?: string;
  errorMessage?: string;
  indexedImage?: ImageCardItem;
  folders?: FolderItem[];
}

