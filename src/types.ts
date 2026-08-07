export interface AppStatus {
  status: string;
  app: string;
}

export type ViewMode = 'grid' | 'list';

export type SortOrder = 'name-asc' | 'name-desc' | 'date-desc' | 'size-desc' | 'rating-desc';

export interface ExifData {
  camera?: string;
  lens?: string;
  focalLength?: string;
  aperture?: string;
  iso?: number;
  shutterSpeed?: string;
}

export interface GalleryItem {
  id: string;
  title: string;
  filename: string;
  category: string;
  url: string;
  thumbnailUrl?: string;
  width: number;
  height: number;
  fileSize: string; // e.g., "4.2 MB"
  fileSizeBytes: number;
  format: 'JPEG' | 'PNG' | 'WEBP' | 'AVIF' | 'RAW';
  dateAdded: string; // ISO string or formatted date
  tags: string[];
  rating: number; // 0-5
  isFavorite: boolean;
  exif?: ExifData;
}

export interface CategoryFolder {
  id: string;
  name: string;
  path: string;
  itemCount: number;
  icon?: string;
}

export interface CollectionTag {
  id: string;
  name: string;
  color: string;
  itemCount: number;
}

export interface FilterOptions {
  searchQuery: string;
  category: string | null;
  tag: string | null;
  sortBy: SortOrder;
  viewMode: ViewMode;
  showFavoritesOnly: boolean;
}

export interface GallerySelection {
  selectedIds: string[];
  activeItemId: string | null;
}

export interface AppTheme {
  mode: 'dark' | 'light';
}
