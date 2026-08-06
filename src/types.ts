export interface Gallery {
  id: string;
  name: string;
  imageIds: string[];
  createdAt: string;
}

export interface ExifData {
  camera: string;
  lens: string;
  iso: number;
  aperture: string;
  shutterSpeed: string;
  focalLength: string;
  colorSpace: string;
  flash: string;
  gps?: {
    lat: number;
    lng: number;
  };
}

export interface ImageItem {
  id: string;
  name: string;
  path: string;
  url: string;
  folder: string;
  size: number;
  sizeFormatted: string;
  extension: string;
  modifiedAt: string;
  width: number;
  height: number;
  aspectRatio: string;
  aspectRatioVal: number;
  exif?: ExifData;
  palette?: string[];
  tags?: string[];
  notes?: string;
  rating?: number;
  favorite?: boolean;
}

export type ViewMode = "grid" | "masonry" | "list" | "detail";

export type SortField = "name" | "date" | "size" | "dimensions" | "extension";
export type SortOrder = "asc" | "desc";

export interface FilterState {
  searchQuery: string;
  selectedFolder: string;
  selectedExtension: string;
  minWidth: number;
  aspectRatioFilter: string;
  favoritesOnly: boolean;
  tagFilter: string;
}

export interface FolderNode {
  name: string;
  path: string;
  count: number;
  children?: FolderNode[];
}
