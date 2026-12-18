import { describe, it, expect, beforeEach } from 'vitest';
import { uiStore } from '../src/renderer/stores/uiStore.js';
import { libraryStore } from '../src/renderer/stores/libraryStore.js';
import { galleryStore } from '../src/renderer/stores/galleryStore.js';
import { inspectorStore } from '../src/renderer/stores/inspectorStore.js';
import { selectFilteredImages, formatTotalByteSize } from '../src/renderer/services/imageSelector.js';
import type { ImageCardItem } from '../src/shared/types/domain.js';

const SAMPLE_IMAGES: ImageCardItem[] = [
  {
    id: 'img-1',
    name: 'aurora_borealis.png',
    folderName: 'Nature',
    subfolderName: 'Sky',
    src: '/images/Nature/Sky/aurora_borealis.png',
    dimensions: '3840×2160',
    format: 'PNG',
    sizeBytes: 2048 * 1024,
    isFavorite: true,
    tags: ['aurora', 'night'],
    galleries: ['Featured Highlights'],
  },
  {
    id: 'img-2',
    name: 'brutalist_concrete.jpg',
    folderName: 'Architecture',
    src: '/images/Architecture/brutalist_concrete.jpg',
    dimensions: '1920×1080',
    format: 'JPG',
    sizeBytes: 512 * 1024,
    isFavorite: false,
    tags: ['minimal', 'urban'],
    galleries: ['Architectural Gems'],
  },
  {
    id: 'img-3',
    name: 'vector_crest.svg',
    folderName: 'Nature',
    src: '/images/Nature/vector_crest.svg',
    dimensions: 'Vector SVG',
    format: 'SVG',
    sizeBytes: 18 * 1024,
    isFavorite: false,
    tags: ['aurora'],
  },
];

describe('Zustand Application Stores & Selectors', () => {
  beforeEach(() => {
    uiStore.getState().resetUi();
    libraryStore.getState().resetLibrary();
    galleryStore.getState().resetGalleries();
    inspectorStore.getState().resetInspector();
  });

  it('uiStore clamps gridColumns and deduplicates tagFilters cleanly', () => {
    uiStore.getState().setGridColumns(1);
    expect(uiStore.getState().gridColumns).toBe(2);

    uiStore.getState().setGridColumns(12);
    expect(uiStore.getState().gridColumns).toBe(6);

    uiStore.getState().addTagFilter('#Neon');
    uiStore.getState().addTagFilter('neon');
    uiStore.getState().addTagFilter('Cyberpunk');
    expect(uiStore.getState().tagFilters).toEqual(['neon', 'cyberpunk']);

    uiStore.getState().removeTagFilter('NEON');
    expect(uiStore.getState().tagFilters).toEqual(['cyberpunk']);

    uiStore.getState().clearTagFilters();
    expect(uiStore.getState().tagFilters).toEqual([]);
  });

  it('libraryStore tracks folder counts, deletion, and undo restoration', () => {
    libraryStore.getState().setFolders([
      {
        id: 'f-nature',
        name: 'Nature',
        itemCount: 0,
        expanded: true,
        subfolders: [{ id: 'sf-sky', name: 'Sky', itemCount: 0 }],
      },
    ]);

    libraryStore.getState().setAllImages(SAMPLE_IMAGES);
    libraryStore.getState().updateFolderCountsFromImages(SAMPLE_IMAGES);

    const nature = libraryStore.getState().folders[0];
    expect(nature.itemCount).toBe(2);
    expect(nature.subfolders?.[0].itemCount).toBe(1);
    expect(libraryStore.getState().favoriteCount).toBe(1);

    libraryStore.getState().deleteFolder('f-nature');
    expect(libraryStore.getState().folders).toHaveLength(0);
    expect(libraryStore.getState().notification?.undoAction).toBeDefined();

    libraryStore.getState().notification?.undoAction?.();
    expect(libraryStore.getState().folders).toHaveLength(1);
    expect(libraryStore.getState().folders[0].id).toBe('f-nature');
  });

  it('galleryStore computes sorted unique tags across tagRelations and imageTagsMap', async () => {
    libraryStore.getState().setAllImages(SAMPLE_IMAGES);
    await galleryStore.getState().addImageTag('#CustomTag', SAMPLE_IMAGES[1]);

    const tags = galleryStore.getState().getExistingTags();
    expect(tags).toEqual(['aurora', 'customtag', 'minimal', 'night', 'urban']);
  });

  it('inspectorStore navigates across library images and resets zoom cleanly', () => {
    libraryStore.getState().setAllImages(SAMPLE_IMAGES);
    inspectorStore.getState().selectImage(SAMPLE_IMAGES[0]);
    inspectorStore.getState().openFullPage();
    inspectorStore.getState().zoomIn();
    expect(inspectorStore.getState().zoomLevel).toBe(1.25);

    inspectorStore.getState().navigateImage('next');
    expect(inspectorStore.getState().selectedImage?.id).toBe('img-2');

    inspectorStore.getState().navigateImage('prev');
    expect(inspectorStore.getState().selectedImage?.id).toBe('img-1');

    inspectorStore.getState().navigateImage('prev');
    expect(inspectorStore.getState().selectedImage?.id).toBe('img-3');

    inspectorStore.getState().closeFullPage();
    expect(inspectorStore.getState().zoomLevel).toBe(1);
    expect(inspectorStore.getState().isFullPageOpen).toBe(false);
  });

  it('selectFilteredImages filters by format, tags, search query, and formats byte totals', () => {
    const filtered = selectFilteredImages({
      allImages: SAMPLE_IMAGES,
      activeView: 'all',
      selectedFolderId: null,
      selectedFolderName: null,
      selectedSubfolderName: null,
      selectedGalleryId: null,
      selectedGalleryName: null,
      galleryRelations: [],
      tagRelations: [],
      searchQuery: '',
      formatFilter: 'PNG',
      tagFilters: ['aurora'],
      tagInputFilter: '',
      sortOption: 'name-asc',
    });

    expect(filtered).toHaveLength(1);
    expect(filtered[0].id).toBe('img-1');
    expect(formatTotalByteSize(SAMPLE_IMAGES)).toBe('2.5 MB');
    expect(formatTotalByteSize([])).toBe('0 KB');
  });

  it('libraryStore.applyThumbnailBatchUpdates avoids unnecessary array updates when values are unchanged', () => {
    libraryStore.getState().setAllImages([
      {
        ...SAMPLE_IMAGES[0],
        thumbnailStatus: 'Processing',
      },
    ]);
    const initialRef = libraryStore.getState().allImages;

    libraryStore.getState().applyThumbnailBatchUpdates([
      {
        imageId: 'img-1',
        status: 'Processing',
      },
    ]);
    expect(libraryStore.getState().allImages).toBe(initialRef);

    libraryStore.getState().applyThumbnailBatchUpdates([
      {
        imageId: 'img-1',
        status: 'Ready',
        thumbnailKey: 'k1',
        thumbnailUrl: '/api/thumbnails/k1',
      },
    ]);
    const readyRef = libraryStore.getState().allImages;
    expect(readyRef).not.toBe(initialRef);
    expect(readyRef[0].thumbnailStatus).toBe('Ready');

    libraryStore.getState().applyThumbnailBatchUpdates([
      {
        imageId: 'img-1',
        status: 'Ready',
        thumbnailKey: 'k1',
        thumbnailUrl: '/api/thumbnails/k1',
      },
    ]);
    expect(libraryStore.getState().allImages).toBe(readyRef);
  });
});
