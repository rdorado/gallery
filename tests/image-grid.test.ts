import { describe, it, expect, beforeEach } from 'vitest';
import '../src/renderer/features/gallery/ImageGrid.js';
import { ImageGrid } from '../src/renderer/features/gallery/ImageGrid.js';
import { uiStore } from '../src/renderer/stores/uiStore.js';
import { libraryStore } from '../src/renderer/stores/libraryStore.js';
import { galleryStore } from '../src/renderer/stores/galleryStore.js';
import { inspectorStore } from '../src/renderer/stores/inspectorStore.js';

const MOCK_TEST_IMAGES = [
  {
    id: 'img-0',
    name: 'abstract_direct.svg',
    folderName: 'Abstract',
    subfolderName: undefined,
    src: '/images/Abstract/abstract_direct.svg',
    dimensions: '1920×1080',
    format: 'SVG',
    isFavorite: false,
  },
  {
    id: 'img-1',
    name: 'neon_cyber_city.svg',
    folderName: 'Abstract',
    subfolderName: '3D Renders',
    src: '/images/Abstract/3D Renders/neon_cyber_city.svg',
    dimensions: '1920×1080',
    format: 'SVG',
    isFavorite: false,
  },
  {
    id: 'img-2',
    name: 'prismatic_waves.svg',
    folderName: 'Abstract',
    subfolderName: 'Wallpapers',
    src: '/images/Abstract/Wallpapers/prismatic_waves.svg',
    dimensions: '2560×1440',
    format: 'SVG',
    isFavorite: false,
  },
  {
    id: 'img-12',
    name: 'sakura_blossom.svg',
    folderName: 'Photography',
    subfolderName: 'Outdoor',
    src: '/images/Photography/Outdoor/sakura_blossom.svg',
    dimensions: '1920×1080',
    format: 'SVG',
    isFavorite: false,
  },
];

describe('ImageGrid Component', () => {
  let element: ImageGrid;

  beforeEach(async () => {
    document.body.innerHTML = '';
    uiStore.getState().resetUi();
    libraryStore.getState().resetLibrary();
    galleryStore.getState().resetGalleries();
    inspectorStore.getState().resetInspector();

    element = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(element);
    await element.updateComplete;
  });

  it('should render initial default title "All Images" and display no images by default', () => {
    const titleEl = element.querySelector('#current-folder-title');
    expect(titleEl).not.toBeNull();
    expect(titleEl?.textContent?.trim()).toBe('All Images');

    const cards = element.querySelectorAll('[data-image-card]');
    expect(cards.length).toBe(0);
  });

  it('should update content when selecting a folder on the explorer', async () => {
    element.allImages = [...MOCK_TEST_IMAGES];
    window.dispatchEvent(
      new CustomEvent('folder-selected', {
        detail: {
          folderId: 'f-1',
          activeView: 'folder',
          folderName: 'Abstract',
        },
      })
    );
    await element.updateComplete;

    const titleEl = element.querySelector('#current-folder-title');
    expect(titleEl?.textContent?.trim()).toBe('Abstract');

    const cards = element.querySelectorAll('[data-image-card]');
    expect(cards.length).toBe(1);
    expect(element.textContent).toContain('abstract_direct.svg');
  });

  it('should update content when selecting a subfolder on the explorer', async () => {
    element.allImages = [...MOCK_TEST_IMAGES];
    window.dispatchEvent(
      new CustomEvent('folder-selected', {
        detail: {
          folderId: 'f-1',
          subfolderId: 'sf-1-1',
          activeView: 'folder',
          folderName: 'Abstract',
          subfolderName: '3D Renders',
        },
      })
    );
    await element.updateComplete;

    const titleEl = element.querySelector('#current-folder-title');
    expect(titleEl?.textContent?.trim()).toBe('Abstract / 3D Renders');

    const cards = element.querySelectorAll('[data-image-card]');
    expect(cards.length).toBe(1);
    expect(element.textContent).toContain('neon_cyber_city.svg');
  });

  it('should update content when adding a new empty folder without generating pictures', async () => {
    const newFolderName = 'My Vacation Shots';
    const newFolderId = 'f-new-999';

    window.dispatchEvent(
      new CustomEvent('folder-selected', {
        detail: {
          folderId: newFolderId,
          activeView: 'folder',
          folderName: newFolderName,
          folder: {
            id: newFolderId,
            name: newFolderName,
            path: '/library/my-vacation-shots',
            itemCount: 0,
            expanded: true,
          },
        },
      })
    );
    await element.updateComplete;

    const titleEl = element.querySelector('#current-folder-title');
    expect(titleEl?.textContent?.trim()).toBe('My Vacation Shots');

    const cards = element.querySelectorAll('[data-image-card]');
    expect(cards.length).toBe(0);
    expect(element.textContent).toContain('No images found');
  });

  it('should allow selecting an image card and toggling favorite state', async () => {
    element.allImages = [...MOCK_TEST_IMAGES];
    await element.updateComplete;

    const starBtn = element.querySelector('#star-btn-img-2') as HTMLButtonElement;
    expect(starBtn).not.toBeNull();

    starBtn.click();
    await element.updateComplete;

    expect(starBtn.getAttribute('title')).toBe('Remove Favorite');

    const card = element.querySelector('#image-card-img-2') as HTMLElement;
    card.click();
    await element.updateComplete;

    expect(card.classList.contains('is-selected')).toBe(true);
    expect(card.getAttribute('data-selected')).toBe('true');
  });

  it('should allow sorting images by name descending', async () => {
    element.allImages = [...MOCK_TEST_IMAGES];
    await element.updateComplete;

    const sortSelect = element.querySelector('#sort-select') as HTMLSelectElement;
    expect(sortSelect).not.toBeNull();

    sortSelect.value = 'name-desc';
    sortSelect.dispatchEvent(new Event('change'));
    await element.updateComplete;

    const cards = element.querySelectorAll('[data-image-card]');
    const firstCardText = cards[0]?.textContent || '';
    expect(firstCardText).toContain('sakura_blossom.svg');
  });

  it('should filter images when activeView is gallery', async () => {
    const mockImages = [
      {
        id: 'img-c1',
        name: 'cyberpunk_city.jpg',
        folderName: 'SciFi',
        src: '/images/SciFi/cyberpunk_city.jpg',
        dimensions: '1920×1080',
        format: 'JPG',
        galleries: ['Cyberpunk Collection'],
      },
      {
        id: 'img-c2',
        name: 'forest_trees.jpg',
        folderName: 'Nature',
        src: '/images/Nature/forest_trees.jpg',
        dimensions: '1920×1080',
        format: 'JPG',
        galleries: ['Featured Highlights'],
      },
    ];

    element.allImages = [...mockImages];
    window.dispatchEvent(
      new CustomEvent('folder-selected', {
        detail: {
          activeView: 'gallery',
          galleryId: 'gal-2',
          galleryName: 'Cyberpunk Collection',
        },
      })
    );
    await element.updateComplete;

    const titleEl = element.querySelector('#current-folder-title');
    expect(titleEl?.textContent?.trim()).toBe('Gallery: Cyberpunk Collection');

    const cards = element.querySelectorAll('[data-image-card]');
    expect(cards.length).toBe(1);
    expect(element.textContent).toContain('cyberpunk_city.jpg');
    expect(element.textContent).not.toContain('forest_trees.jpg');
  });

  it('should filter images when tag-filter-changed event is fired', async () => {
    const mockImages = [
      {
        id: 'img-t1',
        name: 'neon_city.jpg',
        folderName: 'SciFi',
        src: '/images/SciFi/neon_city.jpg',
        dimensions: '1920×1080',
        format: 'JPG',
        tags: ['neon', 'cyberpunk'],
      },
      {
        id: 'img-t2',
        name: 'mountain_landscape.jpg',
        folderName: 'Nature',
        src: '/images/Nature/mountain_landscape.jpg',
        dimensions: '1920×1080',
        format: 'JPG',
        tags: ['landscape', 'sunset'],
      },
    ];

    element.allImages = [...mockImages];
    await element.updateComplete;

    window.dispatchEvent(
      new CustomEvent('tag-filter-changed', {
        detail: { tag: 'neon' },
      })
    );
    await element.updateComplete;

    const cards = element.querySelectorAll('[data-image-card]');
    expect(cards.length).toBe(1);
    expect(element.textContent).toContain('neon_city.jpg');
    expect(element.textContent).not.toContain('mountain_landscape.jpg');

    window.dispatchEvent(
      new CustomEvent('tag-filter-changed', {
        detail: { tag: '' },
      })
    );
    await element.updateComplete;

    const allCards = element.querySelectorAll('[data-image-card]');
    expect(allCards.length).toBe(2);
  });

  it('should preserve and display browser-picked blob URL images in folder selection', async () => {
    window.dispatchEvent(
      new CustomEvent('folder-selected', {
        detail: {
          folderId: 'f-client-1',
          activeView: 'folder',
          folderName: 'LocalBrowserPhotos',
          images: [
            {
              id: 'img-blob-1',
              name: 'vacation.jpg',
              folderName: 'LocalBrowserPhotos',
              src: 'blob:http://localhost:3000/1234-5678',
              dimensions: '1920×1080',
              format: 'JPG',
              isFavorite: false,
            },
          ],
        },
      })
    );
    await element.updateComplete;
    await new Promise((r) => setTimeout(r, 120));
    await element.updateComplete;

    const cards = element.querySelectorAll('[data-image-card]');
    expect(cards.length).toBe(1);
    const imgEl = element.querySelector('img') as HTMLImageElement | null;
    expect(imgEl).not.toBeNull();
    expect(imgEl?.getAttribute('src')).toBe('blob:http://localhost:3000/1234-5678');
  });
});
