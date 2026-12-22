import type {
  CopyImagesRequest,
  CopyImagesResponse,
  DeleteImagesRequest,
  DeleteImagesResponse,
  DetectedImageFormat,
  DirectoryImportResult,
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
} from '../../shared/types/domain.js';
import type { FavoritesResponse, WindowStatusResponse } from '../../shared/types/ipc.js';

function getHttpOrigin(): string {
  if (
    typeof window !== 'undefined' &&
    window.location?.origin &&
    window.location.origin !== 'null' &&
    window.location.origin !== 'about:blank' &&
    !window.location.origin.startsWith('file://')
  ) {
    return window.location.origin;
  }
  return 'http://localhost:3000';
}

export function isElectronRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.electronAPI);
}

function safeDecodeSegment(seg: string): string {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

/**
 * Resolves image URLs for either Express `/images/...` or Electron custom `media://local/...`.
 */
export function resolveImageSrc(src: string): string {
  if (!src) return '';
  if (src.startsWith('/images/')) {
    const encodedSuffix = src
      .slice('/images/'.length)
      .split('/')
      .map((seg) => encodeURIComponent(safeDecodeSegment(seg)))
      .join('/');
    if (isElectronRuntime()) {
      return `media://local/${encodedSuffix}`;
    }
    return `/images/${encodedSuffix}`;
  }
  return src;
}

/**
 * Resolves persistent WebP thumbnail URLs across Electron (`media://thumb/...`) and HTTP (`/api/thumbnails/...`).
 */
export function resolveThumbnailSrc(thumbnailUrl?: string, thumbnailKey?: string): string {
  if (isElectronRuntime()) {
    if (thumbnailKey) {
      return `media://thumb/${encodeURIComponent(thumbnailKey)}`;
    }
    if (thumbnailUrl?.startsWith('/api/thumbnails/')) {
      return `media://thumb/${thumbnailUrl.slice('/api/thumbnails/'.length)}`;
    }
  }
  if (thumbnailUrl) return thumbnailUrl;
  if (thumbnailKey) return `/api/thumbnails/${encodeURIComponent(thumbnailKey)}`;
  return '';
}

export function resolveIconSrc(): string {
  return isElectronRuntime() ? './icon.png' : '/icon.png';
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const origin = getHttpOrigin();
  const targetUrl = origin && path.startsWith('/') ? `${origin}${path}` : path;
  const response = await fetch(targetUrl, init);
  if (!response.ok) {
    throw new Error(`Request failed (${response.status}): ${path}`);
  }
  return (await response.json()) as T;
}

/**
 * Unified renderer-to-backend bridge:
 * routes to Electron `window.electronAPI` IPC when available,
 * or falls back cleanly to HTTP endpoints in web preview / Vitest.
 */
export const platformBridge = {
  // Window controls
  async getWindowStatus(): Promise<WindowStatusResponse> {
    if (window.electronAPI) {
      const isMaximized = await window.electronAPI.isMaximized();
      return { isElectron: true, isMaximized };
    }
    try {
      return await fetchJson<WindowStatusResponse>('/api/window/status');
    } catch {
      return { isElectron: false, isMaximized: false };
    }
  },

  async minimizeWindow(): Promise<void> {
    if (window.electronAPI) {
      window.electronAPI.minimize();
      return;
    }
    await fetch('/api/window/minimize', { method: 'POST' });
  },

  async maximizeWindow(): Promise<boolean> {
    if (window.electronAPI) {
      const res = await window.electronAPI.maximize();
      return typeof res === 'boolean' ? res : true;
    }
    const res = await fetch('/api/window/maximize', { method: 'POST' });
    const data = (await res.json()) as { isMaximized?: boolean };
    if (typeof data?.isMaximized === 'boolean') {
      return data.isMaximized;
    }
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen().catch(() => {});
      return true;
    }
    if (document.fullscreenElement && document.exitFullscreen) {
      await document.exitFullscreen().catch(() => {});
    }
    return false;
  },

  async closeWindow(): Promise<void> {
    if (window.electronAPI) {
      window.electronAPI.close();
      return;
    }
    await fetch('/api/window/close', { method: 'POST' });
  },

  onWindowStateChanged(callback: (isMaximized: boolean) => void): () => void {
    if (window.electronAPI?.onWindowStateChanged) {
      return window.electronAPI.onWindowStateChanged(callback);
    }
    return () => {};
  },

  // Folders & images
  async openDirectoryDialog(): Promise<DirectoryImportResult | null> {
    if (window.electronAPI?.openDirectoryDialog) {
      return window.electronAPI.openDirectoryDialog();
    }
    return null;
  },

  async getFolders(): Promise<FolderItem[]> {
    if (window.electronAPI) {
      return window.electronAPI.getFolders();
    }
    const data = await fetchJson<{ success: boolean; folders: FolderItem[] }>('/api/folders');
    return Array.isArray(data.folders) ? data.folders : [];
  },

  async saveFolders(folders: FolderItem[]): Promise<void> {
    if (window.electronAPI) {
      await window.electronAPI.saveFolders(folders);
      return;
    }
    await fetchJson('/api/folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folders }),
    });
  },

  async deleteFolder(id: string): Promise<FolderItem[]> {
    if (window.electronAPI) {
      return window.electronAPI.deleteFolder(id);
    }
    const data = await fetchJson<{ success: boolean; folders: FolderItem[] }>(
      `/api/folders/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
    return Array.isArray(data.folders) ? data.folders : [];
  },

  async getImages(folder?: string | null, subfolder?: string | null): Promise<ImageCardItem[]> {
    if (window.electronAPI) {
      return window.electronAPI.getImages(folder || undefined, subfolder || undefined);
    }
    const params = new URLSearchParams();
    if (folder) params.set('folder', folder);
    if (subfolder) params.set('subfolder', subfolder);
    const qs = params.toString();
    const data = await fetchJson<{ success: boolean; images: ImageCardItem[] }>(
      qs ? `/api/images?${qs}` : '/api/images'
    );
    return Array.isArray(data.images) ? data.images : [];
  },

  async queryImages(query: PaginatedImagesQuery): Promise<PaginatedImagesResult> {
    if (window.electronAPI?.queryImages) {
      return window.electronAPI.queryImages(query);
    }
    return fetchJson<PaginatedImagesResult & { success?: boolean }>('/api/images/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(query),
    });
  },

  async reconcileLibrary(folderId?: string): Promise<ReconciliationSummary> {
    if (window.electronAPI?.reconcileLibrary) {
      return window.electronAPI.reconcileLibrary(folderId);
    }
    const res = await fetchJson<{ success: boolean; summary: ReconciliationSummary }>(
      '/api/reconcile',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderId }),
      }
    );
    return res.summary;
  },

  async requestThumbnails(
    items: ThumbnailRequestItem[],
    navigationEpoch?: number
  ): Promise<ThumbnailBatchResponse> {
    if (window.electronAPI?.requestThumbnails) {
      return window.electronAPI.requestThumbnails(items, navigationEpoch);
    }
    return fetchJson<ThumbnailBatchResponse & { success?: boolean }>('/api/thumbnails/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items, navigationEpoch }),
    });
  },

  async cancelThumbnailTasks(imageIds?: string[]): Promise<void> {
    if (window.electronAPI?.cancelThumbnailTasks) {
      await window.electronAPI.cancelThumbnailTasks(imageIds);
      return;
    }
    await fetchJson('/api/thumbnails/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageIds }),
    });
  },

  onSyncEvent(callback: (event: SyncEventPayload) => void): () => void {
    if (window.electronAPI?.onSyncEvent) {
      return window.electronAPI.onSyncEvent(callback);
    }
    if (typeof EventSource !== 'undefined') {
      const origin = getHttpOrigin();
      const source = new EventSource(`${origin}/api/events`);
      const handler = (ev: MessageEvent) => {
        try {
          const parsed = JSON.parse(ev.data) as SyncEventPayload;
          callback(parsed);
        } catch {
          // Ignore malformed SSE event
        }
      };
      source.addEventListener('sync', handler as EventListener);
      return () => {
        source.removeEventListener('sync', handler as EventListener);
        source.close();
      };
    }
    return () => {};
  },

  async uploadImages(payload: {
    folder: string;
    folderId?: string;
    subfolder?: string;
    files: UploadFilePayload[];
  }): Promise<ImageCardItem[]> {
    if (window.electronAPI) {
      return window.electronAPI.uploadImages(payload);
    }
    const data = await fetchJson<{ success: boolean; images: ImageCardItem[] }>(
      '/api/upload-images',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
    return Array.isArray(data.images) ? data.images : [];
  },

  // Galleries
  async getGalleries(): Promise<GalleryItemCategory[]> {
    if (window.electronAPI) {
      return window.electronAPI.getGalleries();
    }
    const data = await fetchJson<{ success: boolean; galleries: GalleryItemCategory[] }>(
      '/api/galleries'
    );
    return Array.isArray(data.galleries) ? data.galleries : [];
  },

  async saveGalleries(galleries: GalleryItemCategory[]): Promise<void> {
    if (window.electronAPI) {
      await window.electronAPI.saveGalleries(galleries);
      return;
    }
    await fetchJson('/api/galleries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ galleries }),
    });
  },

  async getGalleryRelations(): Promise<GalleryImageRelation[]> {
    if (window.electronAPI) {
      return window.electronAPI.getGalleryRelations();
    }
    const data = await fetchJson<{ success: boolean; relations: GalleryImageRelation[] }>(
      '/api/gallery-image-relations'
    );
    return Array.isArray(data.relations) ? data.relations : [];
  },

  async addGalleryImageRelation(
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
  ): Promise<void> {
    if (window.electronAPI) {
      await window.electronAPI.addGalleryImageRelation(galleryName, image);
      return;
    }
    await fetchJson('/api/gallery-image-relation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ galleryName, image }),
    });
  },

  async removeGalleryImageRelation(galleryName: string, imageId: string): Promise<void> {
    if (window.electronAPI) {
      await window.electronAPI.removeGalleryImageRelation(galleryName, imageId);
      return;
    }
    await fetchJson('/api/gallery-image-relation', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ galleryName, imageId }),
    });
  },

  // Tags
  async getAllImageTags(): Promise<ImageTagRelation[]> {
    if (window.electronAPI) {
      return window.electronAPI.getAllImageTags();
    }
    const data = await fetchJson<{ success: boolean; relations: ImageTagRelation[] }>(
      '/api/image-tags'
    );
    return Array.isArray(data.relations) ? data.relations : [];
  },

  async getImageTags(imageId: string): Promise<string[]> {
    if (window.electronAPI) {
      return window.electronAPI.getImageTags(imageId);
    }
    const data = await fetchJson<{ success: boolean; tags: string[] }>(
      `/api/image-tags/${encodeURIComponent(imageId)}`
    );
    return Array.isArray(data.tags) ? data.tags : [];
  },

  async addImageTag(
    tagName: string,
    image: Pick<ImageCardItem, 'id' | 'name' | 'folderName' | 'src'>
  ): Promise<string[]> {
    if (window.electronAPI) {
      return window.electronAPI.addImageTag(tagName, image);
    }
    const data = await fetchJson<{ success: boolean; tags: string[] }>('/api/image-tags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tagName, image }),
    });
    return Array.isArray(data.tags) ? data.tags : [];
  },

  async removeImageTag(tagName: string, imageId: string): Promise<string[]> {
    if (window.electronAPI) {
      return window.electronAPI.removeImageTag(tagName, imageId);
    }
    const data = await fetchJson<{ success: boolean; tags: string[] }>('/api/image-tags', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tagName, imageId }),
    });
    return Array.isArray(data.tags) ? data.tags : [];
  },

  // Favorites
  async getFavorites(): Promise<FavoritesResponse> {
    if (window.electronAPI) {
      return window.electronAPI.getFavorites();
    }
    return fetchJson<FavoritesResponse>('/api/favorites');
  },

  async setFavorite(payload: {
    imageId: string;
    isFavorite: boolean;
    imageName?: string;
    relativePath?: string;
    folderId?: string;
  }): Promise<FavoritesResponse> {
    if (window.electronAPI) {
      return window.electronAPI.setFavorite(payload);
    }
    return fetchJson<FavoritesResponse>('/api/favorites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },

  // File operations, real format detection & Save As
  async pickDestinationFolder(options?: {
    title?: string;
    defaultPath?: string;
  }): Promise<string | null> {
    if (window.electronAPI?.pickDestinationFolder) {
      return window.electronAPI.pickDestinationFolder(options);
    }
    return null;
  },

  async deleteImages(request: DeleteImagesRequest): Promise<DeleteImagesResponse> {
    if (window.electronAPI?.deleteImages) {
      return window.electronAPI.deleteImages(request);
    }
    return fetchJson<DeleteImagesResponse>('/api/fileops/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
  },

  async copyImages(request: CopyImagesRequest): Promise<CopyImagesResponse> {
    if (window.electronAPI?.copyImages) {
      return window.electronAPI.copyImages(request);
    }
    return fetchJson<CopyImagesResponse>('/api/fileops/copy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
  },

  async cancelFileOperation(operationId: string): Promise<void> {
    if (window.electronAPI?.cancelFileOperation) {
      await window.electronAPI.cancelFileOperation(operationId);
      return;
    }
    await fetchJson('/api/fileops/cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operationId }),
    }).catch(() => {});
  },

  async detectImageFormat(params: {
    id?: string;
    absolutePath?: string;
    relativePath?: string;
  }): Promise<DetectedImageFormat> {
    if (window.electronAPI?.detectImageFormat) {
      return window.electronAPI.detectImageFormat(params);
    }
    try {
      return await fetchJson<DetectedImageFormat>('/api/fileops/detect-format', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
    } catch {
      return { format: 'Unknown', source: 'unknown' };
    }
  },

  async getSupportedSaveFormats(): Promise<SaveFormatCapability[]> {
    if (window.electronAPI?.getSupportedSaveFormats) {
      return window.electronAPI.getSupportedSaveFormats();
    }
    try {
      const data = await fetchJson<{ success: boolean; formats: SaveFormatCapability[] }>(
        '/api/fileops/supported-formats'
      );
      return Array.isArray(data.formats) ? data.formats : [];
    } catch {
      return [
        {
          id: 'original',
          label: 'Original Format (Lossless Copy)',
          extension: '',
          lossy: false,
          supportsAlpha: true,
          supportsAnimation: true,
          available: true,
        },
      ];
    }
  },

  async saveImageAs(request: SaveImageAsRequest): Promise<SaveImageAsResponse> {
    if (window.electronAPI?.saveImageAs) {
      return window.electronAPI.saveImageAs(request);
    }
    return fetchJson<SaveImageAsResponse>('/api/fileops/save-as', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
  },
};
