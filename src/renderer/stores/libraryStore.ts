import { createStore } from 'zustand/vanilla';
import type {
  ActiveViewType,
  FolderItem,
  ImageCardItem,
  PaginatedImagesQuery,
  SubfolderItem,
  SyncEventPayload,
} from '../../shared/types/domain.js';
import { platformBridge, resolveThumbnailSrc } from '../services/bridge.js';
import { thumbnailMemoryCache } from '../services/thumbnailMemoryCache.js';
import {
  areFoldersSameLocation,
  findSubfolderWithPath,
  normalizeCanonicalPath,
  normalizeSubfolderPath,
} from '../../shared/utils/pathUtils.js';

export interface SidebarNotification {
  message: string;
  undoAction?: () => void;
}

export interface LibraryState {
  folders: FolderItem[];
  allImages: ImageCardItem[];
  totalCount: number;
  totalSizeBytes: number;
  hasMore: boolean;
  isLoadingPage: boolean;
  navigationEpoch: number;
  activeView: ActiveViewType;
  selectedFolderId: string | null;
  selectedSubfolderId: string | null;
  selectedFolderName: string | null;
  selectedSubfolderName: string | null;
  favoriteCount: number;
  notification: SidebarNotification | null;

  setFolders: (folders: FolderItem[]) => void;
  setAllImages: (images: ImageCardItem[]) => void;
  mergeImages: (images: ImageCardItem[]) => void;
  replaceFolderImages: (
    folderName: string,
    folderId: string | null | undefined,
    incoming: ImageCardItem[]
  ) => void;
  setSelection: (payload: {
    activeView: ActiveViewType;
    folderId?: string | null;
    subfolderId?: string | null;
    folderName?: string | null;
    subfolderName?: string | null;
  }) => void;
  toggleFolderExpand: (id: string) => void;
  toggleSubfolderExpand: (subfolderId: string) => void;
  addFolder: (folder: FolderItem, persist?: boolean) => void;
  upsertFolder: (folder: FolderItem, select?: boolean) => void;
  deleteFolder: (id: string) => void;
  updateFolderCountsFromImages: (images: ImageCardItem[]) => void;
  toggleFavorite: (imageId: string, forcedState?: boolean, explicitImage?: ImageCardItem) => Promise<void>;
  setFavoriteCount: (count: number) => void;
  showNotification: (message: string, undoAction?: () => void) => void;
  clearNotification: () => void;
  loadFolders: () => Promise<void>;
  loadImages: (folder?: string | null, subfolder?: string | null) => Promise<void>;
  loadImagesPage: (
    query: PaginatedImagesQuery,
    reset?: boolean,
    expectedEpoch?: number
  ) => Promise<{ nextOffset: number; hasMore: boolean; applied: boolean } | null>;
  clearImagesForNavigation: () => void;
  applySyncEvent: (event: SyncEventPayload) => void;
  applyThumbnailBatchUpdates: (
    updates: Array<{
      imageId: string;
      status: ImageCardItem['thumbnailStatus'];
      thumbnailUrl?: string;
      thumbnailKey?: string;
      width?: number;
      height?: number;
    }>
  ) => void;
  loadFavoriteCount: () => Promise<void>;
  persistFolders: () => Promise<void>;
  resetLibrary: () => void;
}

function findSubfolderInTree(list: SubfolderItem[], targetId: string): SubfolderItem | null {
  for (const item of list) {
    if (item.id === targetId) return item;
    if (item.subfolders) {
      const found = findSubfolderInTree(item.subfolders, targetId);
      if (found) return found;
    }
  }
  return null;
}

function toggleSubfolderInTree(list: SubfolderItem[], targetId: string): SubfolderItem[] {
  return list.map((sf) => {
    if (sf.id === targetId) {
      return { ...sf, expanded: !(sf.expanded !== false) };
    }
    if (sf.subfolders) {
      return { ...sf, subfolders: toggleSubfolderInTree(sf.subfolders, targetId) };
    }
    return sf;
  });
}

function updateSubfolderCountsRecursively(
  subfolders: SubfolderItem[],
  folderImages: ImageCardItem[],
  parentParts: string[] = []
): SubfolderItem[] {
  return subfolders.map((sf) => {
    const nextParts = [...parentParts, sf.name];
    const relPathLower = (normalizeSubfolderPath(nextParts.join('/')) || sf.name).toLowerCase();
    const sfImages = folderImages.filter((img) => {
      if (img.subfolderId && sf.id) {
        return img.subfolderId === sf.id;
      }
      const imgSub = (normalizeSubfolderPath(img.subfolderName) || '').toLowerCase();
      return imgSub === relPathLower;
    });

    return {
      ...sf,
      itemCount: sfImages.length,
      subfolders: sf.subfolders?.length
        ? updateSubfolderCountsRecursively(sf.subfolders, folderImages, nextParts)
        : undefined,
    };
  });
}

function mergeImageLists(existing: ImageCardItem[], incoming: ImageCardItem[]): ImageCardItem[] {
  const byId = new Map<string, ImageCardItem>();
  for (const img of existing) {
    byId.set(img.id, img);
  }
  for (const img of incoming) {
    const prev = byId.get(img.id);
    byId.set(img.id, {
      ...(prev || {}),
      ...img,
      isFavorite: Boolean(img.isFavorite),
    });
  }
  return Array.from(byId.values());
}

function mergeExpandedState(
  existingSubfolders: SubfolderItem[] | undefined,
  incomingSubfolders: SubfolderItem[] | undefined
): SubfolderItem[] | undefined {
  if (!incomingSubfolders) return undefined;
  const expandedMap = new Map((existingSubfolders || []).map((s) => [s.id, s]));
  return incomingSubfolders.map((sf) => {
    const prev = expandedMap.get(sf.id);
    return {
      ...sf,
      expanded: prev ? prev.expanded : sf.expanded,
      subfolders: mergeExpandedState(prev?.subfolders, sf.subfolders),
    };
  });
}

const initialLibraryData = {
  folders: [] as FolderItem[],
  allImages: [] as ImageCardItem[],
  totalCount: 0,
  totalSizeBytes: 0,
  hasMore: false,
  isLoadingPage: false,
  navigationEpoch: 1,
  activeView: 'all' as ActiveViewType,
  selectedFolderId: null as string | null,
  selectedSubfolderId: null as string | null,
  selectedFolderName: null as string | null,
  selectedSubfolderName: null as string | null,
  favoriteCount: 0,
  notification: null as SidebarNotification | null,
};

let notificationTimer: ReturnType<typeof setTimeout> | null = null;
let latestQuerySeq = 0;

export const libraryStore = createStore<LibraryState>((set, get) => ({
  ...initialLibraryData,

  setFolders: (folders) => set({ folders }),

  setAllImages: (allImages) => {
    ++latestQuerySeq;
    set({
      allImages,
      totalCount: allImages.length,
      totalSizeBytes: allImages.reduce((sum, img) => sum + (img.sizeBytes || 0), 0),
      hasMore: false,
      favoriteCount: allImages.filter((img) => img.isFavorite).length,
    });
  },

  mergeImages: (incoming) => {
    ++latestQuerySeq;
    set((state) => {
      const merged = mergeImageLists(state.allImages, incoming);
      return {
        allImages: merged,
        totalCount: Math.max(state.totalCount, merged.length),
        totalSizeBytes: merged.reduce((sum, img) => sum + (img.sizeBytes || 0), 0),
        favoriteCount: merged.filter((img) => img.isFavorite).length,
      };
    });
  },

  replaceFolderImages: (folderName, folderId, incoming) => {
    ++latestQuerySeq;
    const normName = folderName.toLowerCase().trim();
    set((state) => {
      const kept = state.allImages.filter((img) => {
        const isClientUrl = img.src.startsWith('blob:') || img.src.startsWith('data:');
        const matchName = img.folderName?.toLowerCase().trim() === normName;
        // Evict stale client-side preview entries for the same folder even if IDs changed on sync
        if (isClientUrl && matchName) {
          return false;
        }
        if (folderId && img.folderId) {
          return img.folderId !== folderId;
        }
        const matchId = Boolean(folderId && img.folderId === folderId);
        return !matchName && !matchId;
      });
      const merged = mergeImageLists(kept, incoming);
      return {
        allImages: merged,
        totalCount: merged.length,
        totalSizeBytes: merged.reduce((sum, img) => sum + (img.sizeBytes || 0), 0),
        favoriteCount: merged.filter((img) => img.isFavorite).length,
      };
    });
  },

  clearImagesForNavigation: () => {
    ++latestQuerySeq;
    set({
      allImages: [],
      totalCount: 0,
      totalSizeBytes: 0,
      hasMore: false,
      isLoadingPage: false,
    });
  },

  setSelection: ({ activeView, folderId = null, subfolderId = null, folderName = null, subfolderName = null }) =>
    set((state) => ({
      activeView,
      selectedFolderId: folderId,
      selectedSubfolderId: subfolderId,
      selectedFolderName: folderName,
      selectedSubfolderName: normalizeSubfolderPath(subfolderName),
      navigationEpoch: state.navigationEpoch + 1,
    })),

  toggleFolderExpand: (id) => {
    set((state) => ({
      folders: state.folders.map((f) => (f.id === id ? { ...f, expanded: !f.expanded } : f)),
    }));
    void get().persistFolders();
  },

  toggleSubfolderExpand: (subfolderId) => {
    set((state) => ({
      folders: state.folders.map((f) =>
        f.subfolders ? { ...f, subfolders: toggleSubfolderInTree(f.subfolders, subfolderId) } : f
      ),
    }));
  },

  addFolder: (folder, persist = true) => {
    set((state) => {
      const existing = state.folders.find((f) => areFoldersSameLocation(f, folder));
      if (existing) {
        const updatedExisting: FolderItem = {
          ...existing,
          path: folder.path || existing.path,
          expanded: true,
          itemCount:
            typeof folder.itemCount === 'number' && folder.itemCount > 0
              ? folder.itemCount
              : existing.itemCount,
          subfolders:
            folder.subfolders && folder.subfolders.length > 0
              ? folder.subfolders
              : existing.subfolders,
        };
        return {
          folders: state.folders.map((f) => (f.id === existing.id ? updatedExisting : f)),
          activeView: 'folder' as ActiveViewType,
          selectedFolderId: existing.id,
          selectedSubfolderId: null,
          selectedFolderName: existing.name,
          selectedSubfolderName: null,
          navigationEpoch: state.navigationEpoch + 1,
        };
      }
      return {
        folders: [...state.folders, folder],
        activeView: 'folder' as ActiveViewType,
        selectedFolderId: folder.id,
        selectedSubfolderId: null,
        selectedFolderName: folder.name,
        selectedSubfolderName: null,
        navigationEpoch: state.navigationEpoch + 1,
      };
    });
    if (persist) {
      void get().persistFolders();
    }
  },

  upsertFolder: (folder, select = false) => {
    set((state) => {
      const existing = state.folders.find((f) => areFoldersSameLocation(f, folder));
      const nextFolders = existing
        ? state.folders.map((f) => (f.id === existing.id ? { ...f, ...folder } : f))
        : [...state.folders, folder];
      if (!select) {
        return { folders: nextFolders };
      }
      return {
        folders: nextFolders,
        activeView: 'folder' as ActiveViewType,
        selectedFolderId: folder.id,
        selectedSubfolderId: null,
        selectedFolderName: folder.name,
        selectedSubfolderName: null,
        navigationEpoch: state.navigationEpoch + 1,
      };
    });
  },

  deleteFolder: (id) => {
    const state = get();
    const targetFolder = state.folders.find((f) => f.id === id);
    if (!targetFolder) return;

    const previousFolders = [...state.folders];
    const nextFolders = state.folders.filter((f) => f.id !== id);
    const nextSelectedId =
      state.selectedFolderId === id ? (nextFolders[0]?.id ?? null) : state.selectedFolderId;
    const nextSelectedFolder = nextFolders.find((f) => f.id === nextSelectedId);

    set({
      folders: nextFolders,
      selectedFolderId: nextSelectedId,
      selectedSubfolderId: state.selectedFolderId === id ? null : state.selectedSubfolderId,
      selectedFolderName:
        state.selectedFolderId === id ? (nextSelectedFolder?.name ?? null) : state.selectedFolderName,
      selectedSubfolderName: state.selectedFolderId === id ? null : state.selectedSubfolderName,
    });

    state.showNotification(`Removed folder "${targetFolder.name}"`, () => {
      set({ folders: previousFolders });
      void get().persistFolders();
    });

    void get().persistFolders();
  },

  updateFolderCountsFromImages: (images) => {
    if (!Array.isArray(images)) return;
    set((state) => ({
      folders: state.folders.map((folder) => {
        const folderNameLower = folder.name.toLowerCase().trim();
        const folderImages = images.filter((img) => {
          if (img.folderId) {
            return img.folderId === folder.id;
          }
          const imgFolder = (img.folderName || '').toLowerCase().trim();
          return imgFolder === folderNameLower;
        });

        return {
          ...folder,
          itemCount: folderImages.length,
          subfolders: folder.subfolders?.length
            ? updateSubfolderCountsRecursively(folder.subfolders, folderImages)
            : undefined,
        };
      }),
    }));
  },

  toggleFavorite: async (imageId, forcedState, explicitImage) => {
    const current = get().allImages;
    const target = explicitImage || current.find((img) => img.id === imageId);
    const nextFav = forcedState ?? !(target?.isFavorite ?? false);

    set((state) => {
      const nextImages = state.allImages.map((img) =>
        img.id === imageId ? { ...img, isFavorite: nextFav } : img
      );
      return {
        allImages: nextImages,
        favoriteCount: nextImages.filter((img) => img.isFavorite).length,
      };
    });

    if (target) {
      try {
        const res = await platformBridge.setFavorite({
          imageId: target.id,
          isFavorite: nextFav,
          imageName: target.name,
          relativePath: target.src,
          folderId: target.folderId || target.folderName,
        });
        if (Array.isArray(res?.favoriteIds)) {
          set({ favoriteCount: res.favoriteIds.length });
        }
      } catch {
        // Offline / unit-test fallback
      }
    }
  },

  setFavoriteCount: (favoriteCount) => set({ favoriteCount }),

  showNotification: (message, undoAction) => {
    if (notificationTimer) {
      clearTimeout(notificationTimer);
    }
    set({ notification: { message, undoAction } });
    notificationTimer = setTimeout(() => {
      if (get().notification?.message === message) {
        set({ notification: null });
      }
    }, 4000);
  },

  clearNotification: () => {
    if (notificationTimer) {
      clearTimeout(notificationTimer);
      notificationTimer = null;
    }
    set({ notification: null });
  },

  loadFolders: async () => {
    try {
      const folders = await platformBridge.getFolders();
      if (Array.isArray(folders) && folders.length > 0) {
        set((state) => {
          const matched =
            folders.find((f) => f.id === state.selectedFolderId) ||
            (state.selectedFolderName
              ? folders.find(
                  (f) => f.name.toLowerCase() === state.selectedFolderName!.toLowerCase()
                )
              : undefined);
          const first = folders[0];
          const keepView =
            Boolean(matched) ||
            state.activeView === 'favorites' ||
            state.activeView === 'gallery';
          return {
            folders,
            selectedFolderId: matched ? matched.id : keepView ? state.selectedFolderId : (first?.id ?? null),
            selectedFolderName: matched
              ? matched.name
              : keepView
                ? state.selectedFolderName
                : (first?.name ?? null),
            activeView: keepView ? state.activeView : 'folder',
          };
        });
      }
    } catch {
      // Ignore offline errors in test environments
    }
  },

  loadImages: async (folder, subfolder) => {
    try {
      const images = await platformBridge.getImages(folder, subfolder);
      if (Array.isArray(images)) {
        get().mergeImages(images);
        get().updateFolderCountsFromImages(get().allImages);
      }
    } catch {
      // Ignore offline errors in test environments
    }
  },

  loadImagesPage: async (query, reset = false, expectedEpoch?: number) => {
    if (get().isLoadingPage && !reset) return null;
    const seq = ++latestQuerySeq;
    const startEpoch = expectedEpoch ?? get().navigationEpoch;
    set({ isLoadingPage: true });
    try {
      const res = await platformBridge.queryImages(query);
      if (seq !== latestQuerySeq || get().navigationEpoch !== startEpoch) {
        if (seq === latestQuerySeq) {
          set({ isLoadingPage: false });
        }
        return { nextOffset: 0, hasMore: false, applied: false };
      }
      if (res && Array.isArray(res.items)) {
        const nextOffset = (res.offset ?? query.offset ?? 0) + res.items.length;
        set((state) => {
          const prevById = new Map(state.allImages.map((item) => [item.id, item]));
          const reconciledItems = res.items.map((item) => {
            const prev = prevById.get(item.id);
            const sameSource =
              prev &&
              (item.sizeBytes === undefined ||
                prev.sizeBytes === undefined ||
                item.sizeBytes === prev.sizeBytes) &&
              (item.mtimeMs === undefined ||
                prev.mtimeMs === undefined ||
                Math.abs(item.mtimeMs - prev.mtimeMs) <= 1);

            if (
              sameSource &&
              prev?.thumbnailStatus === 'Ready' &&
              (prev.thumbnailUrl || prev.thumbnailKey) &&
              (item.thumbnailStatus === 'Missing' ||
                item.thumbnailStatus === 'Queued' ||
                item.thumbnailStatus === 'Processing' ||
                !item.thumbnailStatus)
            ) {
              const preserved: ImageCardItem = {
                ...item,
                thumbnailStatus: 'Ready',
                thumbnailUrl: item.thumbnailUrl ?? prev.thumbnailUrl,
                thumbnailKey: item.thumbnailKey ?? prev.thumbnailKey,
              };
              thumbnailMemoryCache.syncImageMetadata(preserved);
              return preserved;
            }

            thumbnailMemoryCache.syncImageMetadata(item);
            return item;
          });

          const nextImages = reset
            ? reconciledItems
            : mergeImageLists(state.allImages, reconciledItems);
          const safeHasMore = Boolean(res.hasMore) && res.items.length > 0;
          return {
            allImages: nextImages,
            totalCount: Math.max(res.totalCount ?? 0, nextImages.length),
            totalSizeBytes:
              res.totalSizeBytes ??
              nextImages.reduce((sum, img) => sum + (img.sizeBytes || 0), 0),
            hasMore: safeHasMore,
            isLoadingPage: false,
          };
        });
        return {
          nextOffset,
          hasMore: Boolean(res.hasMore) && res.items.length > 0,
          applied: true,
        };
      }
    } catch {
      // Offline / unit-test fallback
    }
    if (seq === latestQuerySeq) {
      set({ isLoadingPage: false });
    }
    return null;
  },

  applyThumbnailBatchUpdates: (updates) => {
    if (!Array.isArray(updates) || updates.length === 0) return;
    const byId = new Map(updates.map((u) => [u.imageId, u]));
    for (const u of updates) {
      if (u.status === 'Ready' && (u.thumbnailUrl || u.thumbnailKey)) {
        const url = resolveThumbnailSrc(u.thumbnailUrl, u.thumbnailKey);
        if (url) {
          thumbnailMemoryCache.markReady(u.imageId, url, {
            cacheKey: u.thumbnailKey,
            width: u.width,
            height: u.height,
            isThumbnail: true,
          });
        }
      } else if (u.status === 'Failed') {
        thumbnailMemoryCache.markFailed(u.imageId, u.thumbnailKey);
      } else if (u.status === 'Invalidated') {
        thumbnailMemoryCache.invalidate(u.imageId);
      } else if (u.status === 'Queued' || u.status === 'Processing') {
        thumbnailMemoryCache.markPending(u.imageId, { cacheKey: u.thumbnailKey });
      }
    }
    set((state) => {
      let changed = false;
      const nextImages = state.allImages.map((img) => {
        const u = byId.get(img.id);
        if (!u) return img;
        const nextUrl = u.status === 'Ready' ? (u.thumbnailUrl ?? img.thumbnailUrl) : undefined;
        const nextKey = u.status === 'Ready' ? (u.thumbnailKey ?? img.thumbnailKey) : undefined;
        const nextWidth = u.width ?? img.width;
        const nextHeight = u.height ?? img.height;
        const nextDims =
          u.width && u.height ? `${u.width}×${u.height}` : img.dimensions;

        if (
          img.thumbnailStatus === u.status &&
          img.thumbnailUrl === nextUrl &&
          img.thumbnailKey === nextKey &&
          img.width === nextWidth &&
          img.height === nextHeight &&
          img.dimensions === nextDims
        ) {
          return img;
        }

        changed = true;
        return {
          ...img,
          thumbnailStatus: u.status,
          thumbnailUrl: nextUrl,
          thumbnailKey: nextKey,
          width: nextWidth,
          height: nextHeight,
          dimensions: nextDims,
        };
      });
      return changed ? { allImages: nextImages } : state;
    });
  },

  applySyncEvent: (event) => {
    if (!event || !event.type) return;

    if (event.type === 'folder-counts-updated' && Array.isArray(event.folders)) {
      set((state) => {
        const existingMap = new Map(state.folders.map((f) => [f.id, f]));
        const nextFolders = event.folders!.map((incoming) => {
          const prev = existingMap.get(incoming.id);
          return {
            ...incoming,
            expanded: prev ? prev.expanded : incoming.expanded,
            subfolders: mergeExpandedState(prev?.subfolders, incoming.subfolders),
          };
        });
        return { folders: nextFolders };
      });
      return;
    }

    if (event.type === 'file-added' && event.image) {
      set((state) => {
        const incomingAbs = normalizeCanonicalPath(event.image!.absolutePath);
        if (
          state.allImages.some(
            (i) =>
              i.id === event.image!.id ||
              (incomingAbs !== null &&
                normalizeCanonicalPath(i.absolutePath) === incomingAbs)
          )
        ) {
          return state;
        }
        // Only insert into the visible grid list when the added file belongs to the active view
        if (state.activeView === 'folder') {
          const sameFolder =
            state.selectedFolderId && event.image!.folderId
              ? state.selectedFolderId === event.image!.folderId
              : state.selectedFolderName?.toLowerCase().trim() ===
                event.image!.folderName?.toLowerCase().trim();
          const selectedSub = (normalizeSubfolderPath(state.selectedSubfolderName) || '').toLowerCase();
          const imgSub = (normalizeSubfolderPath(event.image!.subfolderName) || '').toLowerCase();
          if (!sameFolder || selectedSub !== imgSub) {
            return state;
          }
        } else if (state.activeView === 'favorites' && !event.image!.isFavorite) {
          return state;
        }
        return {
          allImages: [...state.allImages, event.image!],
          totalCount: state.totalCount + 1,
          totalSizeBytes: state.totalSizeBytes + (event.image!.sizeBytes || 0),
        };
      });
      return;
    }

    if (event.type === 'file-deleted' && event.imageId) {
      thumbnailMemoryCache.invalidate(event.imageId);
      set((state) => {
        const removed = state.allImages.find((i) => i.id === event.imageId);
        if (!removed) return state;
        const nextImages = state.allImages.filter((i) => i.id !== event.imageId);
        return {
          allImages: nextImages,
          totalCount: Math.max(0, state.totalCount - 1),
          totalSizeBytes: Math.max(0, state.totalSizeBytes - (removed.sizeBytes || 0)),
          favoriteCount: removed.isFavorite
            ? Math.max(0, state.favoriteCount - 1)
            : state.favoriteCount,
        };
      });
      return;
    }

    if (event.type === 'file-modified' && (event.image || event.imageId)) {
      const targetId = event.image?.id || event.imageId!;
      thumbnailMemoryCache.invalidate(targetId);
      set((state) => ({
        allImages: state.allImages.map((img) =>
          img.id === targetId
            ? {
                ...img,
                ...(event.image || {}),
                thumbnailStatus: event.thumbnailStatus || 'Invalidated',
                thumbnailUrl: undefined,
                thumbnailKey: undefined,
              }
            : img
        ),
      }));
      return;
    }

    if (event.type === 'file-renamed' && event.image) {
      const matchId = event.oldImageId || event.imageId || event.image.id;
      if (matchId !== event.image.id) {
        thumbnailMemoryCache.invalidate(matchId);
      }
      set((state) => ({
        allImages: state.allImages.map((img) =>
          img.id === matchId
            ? {
                ...img,
                ...event.image!,
                id: event.image!.id,
              }
            : img
        ),
      }));
      return;
    }

    if (event.type === 'thumbnail-ready' && event.imageId) {
      get().applyThumbnailBatchUpdates([
        {
          imageId: event.imageId,
          status: 'Ready',
          thumbnailUrl: event.thumbnailUrl,
          thumbnailKey: event.thumbnailKey,
          width: event.width,
          height: event.height,
        },
      ]);
      return;
    }

    if (event.type === 'thumbnail-failed' && event.imageId) {
      get().applyThumbnailBatchUpdates([
        {
          imageId: event.imageId,
          status: 'Failed',
        },
      ]);
    }
  },

  loadFavoriteCount: async () => {
    try {
      const res = await platformBridge.getFavorites();
      if (res?.success && Array.isArray(res.favoriteIds)) {
        set({ favoriteCount: res.favoriteIds.length });
      }
    } catch {
      // Ignore offline errors
    }
  },

  persistFolders: async () => {
    try {
      await platformBridge.saveFolders(get().folders);
    } catch {
      // Ignore offline errors
    }
  },

  resetLibrary: () => {
    thumbnailMemoryCache.clear();
    set(initialLibraryData);
  },
}));

export { findSubfolderInTree, findSubfolderWithPath };
