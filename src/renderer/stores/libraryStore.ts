import { createStore } from 'zustand/vanilla';
import type {
  ActiveViewType,
  FolderItem,
  ImageCardItem,
  SubfolderItem,
} from '../../shared/types/domain.js';
import { platformBridge } from '../services/bridge.js';

export interface SidebarNotification {
  message: string;
  undoAction?: () => void;
}

export interface LibraryState {
  folders: FolderItem[];
  allImages: ImageCardItem[];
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
  deleteFolder: (id: string) => void;
  updateFolderCountsFromImages: (images: ImageCardItem[]) => void;
  toggleFavorite: (imageId: string, forcedState?: boolean, explicitImage?: ImageCardItem) => Promise<void>;
  setFavoriteCount: (count: number) => void;
  showNotification: (message: string, undoAction?: () => void) => void;
  clearNotification: () => void;
  loadFolders: () => Promise<void>;
  loadImages: (folder?: string | null, subfolder?: string | null) => Promise<void>;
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
  folderImages: ImageCardItem[]
): SubfolderItem[] {
  return subfolders.map((sf) => {
    const sfNameLower = sf.name.toLowerCase().trim();
    const sfImages = folderImages.filter((img) => {
      const imgSub = (img.subfolderName || '').toLowerCase().trim();
      return imgSub === sfNameLower || img.subfolderId === sf.id;
    });

    return {
      ...sf,
      itemCount: sfImages.length,
      subfolders: sf.subfolders?.length
        ? updateSubfolderCountsRecursively(sf.subfolders, folderImages)
        : undefined,
    };
  });
}

function mergeImageLists(existing: ImageCardItem[], incoming: ImageCardItem[]): ImageCardItem[] {
  const byName = new Map<string, ImageCardItem>();
  for (const img of existing) {
    byName.set(img.name, img);
  }
  for (const img of incoming) {
    byName.set(img.name, { ...img, isFavorite: Boolean(img.isFavorite) });
  }
  return Array.from(byName.values());
}

const initialLibraryData = {
  folders: [] as FolderItem[],
  allImages: [] as ImageCardItem[],
  activeView: 'all' as ActiveViewType,
  selectedFolderId: null as string | null,
  selectedSubfolderId: null as string | null,
  selectedFolderName: null as string | null,
  selectedSubfolderName: null as string | null,
  favoriteCount: 0,
  notification: null as SidebarNotification | null,
};

let notificationTimer: ReturnType<typeof setTimeout> | null = null;

export const libraryStore = createStore<LibraryState>((set, get) => ({
  ...initialLibraryData,

  setFolders: (folders) => set({ folders }),

  setAllImages: (allImages) =>
    set({
      allImages,
      favoriteCount: allImages.filter((img) => img.isFavorite).length,
    }),

  mergeImages: (incoming) =>
    set((state) => {
      const merged = mergeImageLists(state.allImages, incoming);
      return {
        allImages: merged,
        favoriteCount: merged.filter((img) => img.isFavorite).length,
      };
    }),

  setSelection: ({ activeView, folderId = null, subfolderId = null, folderName = null, subfolderName = null }) =>
    set({
      activeView,
      selectedFolderId: folderId,
      selectedSubfolderId: subfolderId,
      selectedFolderName: folderName,
      selectedSubfolderName: subfolderName,
    }),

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
      const existing = state.folders.find(
        (f) => f.name.toLowerCase() === folder.name.toLowerCase()
      );
      if (existing) {
        return {
          activeView: 'folder' as ActiveViewType,
          selectedFolderId: existing.id,
          selectedSubfolderId: null,
          selectedFolderName: existing.name,
          selectedSubfolderName: null,
        };
      }
      return {
        folders: [...state.folders, folder],
        activeView: 'folder' as ActiveViewType,
        selectedFolderId: folder.id,
        selectedSubfolderId: null,
        selectedFolderName: folder.name,
        selectedSubfolderName: null,
      };
    });
    if (persist) {
      void get().persistFolders();
    }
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
          const imgFolder = (img.folderName || '').toLowerCase().trim();
          return imgFolder === folderNameLower || img.folderId === folder.id;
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
          const validSelection = folders.some((f) => f.id === state.selectedFolderId);
          const first = folders[0];
          return {
            folders,
            selectedFolderId: validSelection ? state.selectedFolderId : (first?.id ?? null),
            selectedFolderName: validSelection ? state.selectedFolderName : (first?.name ?? null),
            activeView: validSelection ? state.activeView : 'folder',
          };
        });
      }
      await get().loadImages();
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

  resetLibrary: () => set(initialLibraryData),
}));

export { findSubfolderInTree };
