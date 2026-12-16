import { createStore } from 'zustand/vanilla';
import type {
  GalleryImageRelation,
  GalleryItemCategory,
  ImageCardItem,
  ImageTagRelation,
} from '../../shared/types/domain.js';
import { platformBridge } from '../services/bridge.js';
import { libraryStore } from './libraryStore.js';

export interface GalleryState {
  galleries: GalleryItemCategory[];
  galleryRelations: GalleryImageRelation[];
  tagRelations: ImageTagRelation[];
  imageGalleriesMap: Record<string, string[]>;
  imageTagsMap: Record<string, string[]>;
  selectedGalleryId: string | null;
  selectedGalleryName: string | null;

  setGalleries: (galleries: GalleryItemCategory[]) => void;
  selectGallery: (id: string | null) => void;
  createGallery: (name: string) => GalleryItemCategory | null;
  renameGallery: (id: string, newName: string) => void;
  deleteGallery: (id: string) => void;
  setImageGalleries: (
    image: ImageCardItem,
    nextGalleries: string[]
  ) => { added: string[]; removed: string[] };
  addImageTag: (tagName: string, image: ImageCardItem) => Promise<void>;
  removeImageTag: (tagName: string, imageId: string) => Promise<void>;
  getExistingTags: () => string[];
  loadGalleries: () => Promise<void>;
  loadGalleryRelations: () => Promise<void>;
  loadAllTags: () => Promise<void>;
  loadImageTags: (imageId: string) => Promise<string[]>;
  persistGalleries: () => Promise<void>;
  resetGalleries: () => void;
}

const DEFAULT_GALLERIES_SEED: GalleryItemCategory[] = [
  { id: 'gal-1', name: 'Featured Highlights', itemCount: 6, colorClass: 'text-indigo-400' },
  { id: 'gal-2', name: 'Cyberpunk Collection', itemCount: 4, colorClass: 'text-cyan-400' },
  { id: 'gal-3', name: 'Architectural Gems', itemCount: 8, colorClass: 'text-amber-400' },
  { id: 'gal-4', name: 'Fine Art Portfolio', itemCount: 2, colorClass: 'text-rose-400' },
];

const GALLERY_COLOR_PALETTE = [
  'text-indigo-400',
  'text-cyan-400',
  'text-amber-400',
  'text-purple-400',
  'text-emerald-400',
  'text-rose-400',
];

const initialGalleryData = {
  galleries: [...DEFAULT_GALLERIES_SEED],
  galleryRelations: [] as GalleryImageRelation[],
  tagRelations: [] as ImageTagRelation[],
  imageGalleriesMap: {} as Record<string, string[]>,
  imageTagsMap: {} as Record<string, string[]>,
  selectedGalleryId: null as string | null,
  selectedGalleryName: null as string | null,
};

export const galleryStore = createStore<GalleryState>((set, get) => ({
  ...initialGalleryData,

  setGalleries: (galleries) => set({ galleries }),

  selectGallery: (id) => {
    if (!id) {
      set({ selectedGalleryId: null, selectedGalleryName: null });
      return;
    }
    const target = get().galleries.find((g) => g.id === id);
    if (!target) return;
    set({
      selectedGalleryId: target.id,
      selectedGalleryName: target.name,
    });
    libraryStore.getState().setSelection({ activeView: 'gallery' });
  },

  createGallery: (rawName) => {
    const trimmed = rawName.trim();
    if (!trimmed) return null;

    const current = get().galleries;
    const colorClass = GALLERY_COLOR_PALETTE[current.length % GALLERY_COLOR_PALETTE.length];
    const newGallery: GalleryItemCategory = {
      id: `gal-${Date.now()}`,
      name: trimmed,
      itemCount: 0,
      colorClass,
    };

    set({ galleries: [...current, newGallery] });
    libraryStore.getState().showNotification(`Created gallery "${trimmed}"`);
    void get().persistGalleries();
    return newGallery;
  },

  renameGallery: (id, rawNewName) => {
    const trimmed = rawNewName.trim();
    const target = get().galleries.find((g) => g.id === id);
    if (!target || !trimmed || target.name === trimmed) return;

    const oldName = target.name;
    set((state) => ({
      galleries: state.galleries.map((g) => (g.id === id ? { ...g, name: trimmed } : g)),
      selectedGalleryName:
        state.selectedGalleryId === id ? trimmed : state.selectedGalleryName,
      imageGalleriesMap: Object.fromEntries(
        Object.entries(state.imageGalleriesMap).map(([imgId, list]) => [
          imgId,
          list.map((name) => (name === oldName ? trimmed : name)),
        ])
      ),
    }));

    libraryStore.getState().showNotification(`Renamed gallery to "${trimmed}"`);
    void get().persistGalleries();
  },

  deleteGallery: (id) => {
    const state = get();
    const target = state.galleries.find((g) => g.id === id);
    if (!target) return;

    const previousGalleries = [...state.galleries];
    set({
      galleries: state.galleries.filter((g) => g.id !== id),
      selectedGalleryId: state.selectedGalleryId === id ? null : state.selectedGalleryId,
      selectedGalleryName: state.selectedGalleryId === id ? null : state.selectedGalleryName,
      imageGalleriesMap: Object.fromEntries(
        Object.entries(state.imageGalleriesMap).map(([imgId, list]) => [
          imgId,
          list.filter((name) => name !== target.name),
        ])
      ),
    });

    libraryStore.getState().showNotification(`Removed gallery "${target.name}"`, () => {
      set({ galleries: previousGalleries });
      void get().persistGalleries();
    });

    void get().persistGalleries();
  },

  setImageGalleries: (image, nextGalleries) => {
    const previous = get().imageGalleriesMap[image.id] ?? image.galleries ?? ['Featured Highlights'];
    const added = nextGalleries.filter((g) => !previous.includes(g));
    const removed = previous.filter((g) => !nextGalleries.includes(g));

    set((state) => ({
      imageGalleriesMap: {
        ...state.imageGalleriesMap,
        [image.id]: [...nextGalleries],
      },
      galleries: state.galleries.map((g) => {
        let count = g.itemCount || 0;
        if (added.some((ag) => ag.toLowerCase() === g.name.toLowerCase() || ag === g.id)) {
          count += 1;
        }
        if (removed.some((rg) => rg.toLowerCase() === g.name.toLowerCase() || rg === g.id)) {
          count = Math.max(0, count - 1);
        }
        return { ...g, itemCount: count };
      }),
    }));

    libraryStore.setState((libState) => ({
      allImages: libState.allImages.map((img) =>
        img.id === image.id ? { ...img, galleries: [...nextGalleries] } : img
      ),
    }));

    for (const galName of added) {
      void platformBridge
        .addGalleryImageRelation(galName, {
          id: image.id,
          name: image.name,
          folderName: image.folderName || 'General',
          src: image.src,
        })
        .catch(() => {});
    }
    for (const galName of removed) {
      void platformBridge.removeGalleryImageRelation(galName, image.id).catch(() => {});
    }

    return { added, removed };
  },

  addImageTag: async (rawTag, image) => {
    const tagName = rawTag.trim().replace(/^#/, '');
    if (!tagName) return;

    const current = get().imageTagsMap[image.id] || image.tags || [];
    if (current.some((t) => t.toLowerCase() === tagName.toLowerCase())) return;

    const updatedTags = [...current, tagName];
    set((state) => ({
      imageTagsMap: {
        ...state.imageTagsMap,
        [image.id]: updatedTags,
      },
      tagRelations: [
        ...state.tagRelations,
        { tag_id: `tag-${tagName}`, tag_name: tagName, image_id: image.id, image_name: image.name },
      ],
    }));

    try {
      const persistedTags = await platformBridge.addImageTag(tagName, {
        id: image.id,
        name: image.name,
        folderName: image.folderName,
        src: image.src,
      });
      if (Array.isArray(persistedTags) && persistedTags.length > 0) {
        set((state) => ({
          imageTagsMap: {
            ...state.imageTagsMap,
            [image.id]: persistedTags,
          },
        }));
      }
    } catch {
      // Offline / test fallback retains optimistic tag state
    }
  },

  removeImageTag: async (tagToRemove, imageId) => {
    const current = get().imageTagsMap[imageId] || [];
    const updatedTags = current.filter(
      (t) => t.toLowerCase() !== tagToRemove.toLowerCase()
    );

    set((state) => ({
      imageTagsMap: {
        ...state.imageTagsMap,
        [imageId]: updatedTags,
      },
      tagRelations: state.tagRelations.filter(
        (r) => !(r.image_id === imageId && (r.tag_name || '').toLowerCase() === tagToRemove.toLowerCase())
      ),
    }));

    try {
      await platformBridge.removeImageTag(tagToRemove, imageId);
    } catch {
      // Ignore offline errors
    }
  },

  getExistingTags: () => {
    const tagSet = new Set<string>();
    for (const rel of get().tagRelations) {
      if (rel.tag_name?.trim()) {
        tagSet.add(rel.tag_name.trim().toLowerCase());
      }
    }
    for (const img of libraryStore.getState().allImages) {
      for (const tag of img.tags || []) {
        if (tag.trim()) tagSet.add(tag.trim().toLowerCase());
      }
    }
    for (const list of Object.values(get().imageTagsMap)) {
      for (const tag of list) {
        if (tag.trim()) tagSet.add(tag.trim().toLowerCase());
      }
    }
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b));
  },

  loadGalleries: async () => {
    try {
      const galleries = await platformBridge.getGalleries();
      if (Array.isArray(galleries)) {
        set({ galleries });
      }
    } catch {
      // Keep default galleries offline
    }
  },

  loadGalleryRelations: async () => {
    try {
      const galleryRelations = await platformBridge.getGalleryRelations();
      if (Array.isArray(galleryRelations)) {
        set({ galleryRelations });
      }
    } catch {
      // Ignore offline errors
    }
  },

  loadAllTags: async () => {
    try {
      const tagRelations = await platformBridge.getAllImageTags();
      if (Array.isArray(tagRelations)) {
        set({ tagRelations });
      }
    } catch {
      // Ignore offline errors
    }
  },

  loadImageTags: async (imageId) => {
    try {
      const tags = await platformBridge.getImageTags(imageId);
      if (Array.isArray(tags)) {
        set((state) => ({
          imageTagsMap: {
            ...state.imageTagsMap,
            [imageId]: tags,
          },
        }));
        return tags;
      }
    } catch {
      // Ignore offline errors
    }
    return get().imageTagsMap[imageId] || [];
  },

  persistGalleries: async () => {
    try {
      await platformBridge.saveGalleries(get().galleries);
    } catch {
      // Ignore offline errors
    }
  },

  resetGalleries: () => set({ ...initialGalleryData, galleries: [...DEFAULT_GALLERIES_SEED] }),
}));
