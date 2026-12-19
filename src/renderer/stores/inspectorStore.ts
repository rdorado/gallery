import { createStore } from 'zustand/vanilla';
import type { ImageCardItem } from '../../shared/types/domain.js';
import { galleryStore } from './galleryStore.js';
import { libraryStore } from './libraryStore.js';

export interface InspectorState {
  selectedImage: ImageCardItem | null;
  isVisible: boolean;
  isFullPageOpen: boolean;
  zoomLevel: number;
  panX: number;
  panY: number;
  isActualSize: boolean;
  rotationDeg: number;
  isFlippedH: boolean;
  isFlippedV: boolean;
  isCoverFit: boolean;

  selectImage: (image: ImageCardItem | null, openPanel?: boolean) => void;
  toggleVisible: (visible?: boolean) => void;
  openFullPage: () => void;
  closeFullPage: () => void;
  rotate90: () => void;
  toggleFlipH: () => void;
  toggleFlipV: () => void;
  toggleCoverFit: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  setPan: (x: number, y: number) => void;
  resetPan: () => void;
  toggleActualSize: () => void;
  resetTransforms: () => void;
  navigateImage: (direction: 'prev' | 'next') => void;
  resetInspector: () => void;
}

const initialInspectorData = {
  selectedImage: null as ImageCardItem | null,
  isVisible: false,
  isFullPageOpen: false,
  zoomLevel: 1,
  panX: 0,
  panY: 0,
  isActualSize: false,
  rotationDeg: 0,
  isFlippedH: false,
  isFlippedV: false,
  isCoverFit: false,
};

export const inspectorStore = createStore<InspectorState>((set, get) => ({
  ...initialInspectorData,

  selectImage: (image, openPanel = true) => {
    if (!image) {
      set({ selectedImage: null });
      return;
    }

    const libImages = libraryStore.getState().allImages;
    if (!libImages.some((item) => item.id === image.id)) {
      libraryStore.getState().mergeImages([image]);
    }

    if (image.galleries && Array.isArray(image.galleries)) {
      galleryStore.setState((s) => ({
        imageGalleriesMap: { ...s.imageGalleriesMap, [image.id]: [...image.galleries!] },
      }));
    }
    if (image.tags && Array.isArray(image.tags)) {
      galleryStore.setState((s) => ({
        imageTagsMap: { ...s.imageTagsMap, [image.id]: [...image.tags!] },
      }));
    }

    set({
      selectedImage: image,
      rotationDeg: 0,
      isFlippedH: false,
      isFlippedV: false,
      isCoverFit: false,
      panX: 0,
      panY: 0,
      isActualSize: false,
      isVisible: openPanel ? true : get().isVisible,
    });

    void galleryStore.getState().loadImageTags(image.id);
  },

  toggleVisible: (visible) =>
    set((state) => ({ isVisible: visible ?? !state.isVisible })),

  openFullPage: () => {
    if (get().selectedImage) {
      set({ isFullPageOpen: true, zoomLevel: 1, panX: 0, panY: 0, isActualSize: false });
    }
  },

  closeFullPage: () =>
    set({ isFullPageOpen: false, zoomLevel: 1, panX: 0, panY: 0, isActualSize: false }),

  rotate90: () => set((state) => ({ rotationDeg: (state.rotationDeg + 90) % 360 })),
  toggleFlipH: () => set((state) => ({ isFlippedH: !state.isFlippedH })),
  toggleFlipV: () => set((state) => ({ isFlippedV: !state.isFlippedV })),
  toggleCoverFit: () => set((state) => ({ isCoverFit: !state.isCoverFit })),
  zoomIn: () => set((state) => ({ zoomLevel: Math.min(4, state.zoomLevel + 0.25) })),
  zoomOut: () =>
    set((state) => {
      const nextZoom = Math.max(0.5, state.zoomLevel - 0.25);
      return nextZoom <= 1 && !state.isActualSize
        ? { zoomLevel: nextZoom, panX: 0, panY: 0 }
        : { zoomLevel: nextZoom };
    }),
  setPan: (panX, panY) => set({ panX, panY }),
  resetPan: () => set({ panX: 0, panY: 0 }),
  toggleActualSize: () =>
    set((state) => ({
      isActualSize: !state.isActualSize,
      zoomLevel: 1,
      panX: 0,
      panY: 0,
    })),
  resetTransforms: () =>
    set({
      zoomLevel: 1,
      panX: 0,
      panY: 0,
      isActualSize: false,
      rotationDeg: 0,
      isFlippedH: false,
      isFlippedV: false,
    }),

  navigateImage: (direction) => {
    const selected = get().selectedImage;
    const allImages = libraryStore.getState().allImages;
    if (!selected || allImages.length === 0) return;

    const currentIndex = allImages.findIndex((i) => i.id === selected.id);
    const nextIndex =
      direction === 'prev'
        ? currentIndex > 0
          ? currentIndex - 1
          : allImages.length - 1
        : currentIndex >= 0 && currentIndex < allImages.length - 1
          ? currentIndex + 1
          : 0;

    const nextImage = allImages[nextIndex];
    if (nextImage) {
      get().selectImage(nextImage, false);
    }
  },

  resetInspector: () => set(initialInspectorData),
}));
