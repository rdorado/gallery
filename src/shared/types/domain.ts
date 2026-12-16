export type ViewMode = 'grid' | 'masonry' | 'list';

export type SortOption = 'name-asc' | 'name-desc' | 'dimensions' | 'format';

export type ActiveViewType = 'all' | 'favorites' | 'folder' | 'gallery';

export type ThemeMode = 'dark' | 'light';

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
  dimensions: string;
  format: string;
  size?: string;
  sizeBytes?: number;
  modified?: string;
  isFavorite?: boolean;
  isInspected?: boolean;
  galleries?: string[];
  tags?: string[];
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
  subfolders: SubfolderItem[];
  directFileCount: number;
  images: ImageCardItem[];
}
