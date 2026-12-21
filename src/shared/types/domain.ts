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
