import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import '../src/renderer/features/inspector/ImageInspector.js';
import { ImageInspector } from '../src/renderer/features/inspector/ImageInspector.js';
import type { ImageCardItem } from '../src/shared/types/domain.js';
import { uiStore } from '../src/renderer/stores/uiStore.js';
import { libraryStore } from '../src/renderer/stores/libraryStore.js';
import { galleryStore } from '../src/renderer/stores/galleryStore.js';
import { inspectorStore } from '../src/renderer/stores/inspectorStore.js';

async function flushInspector(el: ImageInspector) {
  await el.updateComplete;
  const lightbox = el.querySelector('lightbox-modal') as { updateComplete?: Promise<boolean> } | null;
  if (lightbox?.updateComplete) {
    await lightbox.updateComplete;
  }
}

describe('ImageInspector component', () => {
  let element: ImageInspector;
  const realFetch = global.fetch;

  beforeEach(async () => {
    document.body.innerHTML = '';
    uiStore.getState().resetUi();
    libraryStore.getState().resetLibrary();
    galleryStore.getState().resetGalleries();
    inspectorStore.getState().resetInspector();

    const tagsByImage = new Map<string, string[]>();
    global.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/galleries')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            galleries: galleryStore.getState().galleries,
          }),
        } as Response;
      }
      if (urlStr.includes('/api/image-tags/')) {
        const imageId = decodeURIComponent(urlStr.split('/api/image-tags/')[1] || '');
        return {
          ok: true,
          json: async () => ({ success: true, tags: tagsByImage.get(imageId) || [] }),
        } as Response;
      }
      if (urlStr.includes('/api/image-tags')) {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        const imageId = body.image?.id || body.imageId;
        const current = tagsByImage.get(imageId) || [];
        if (init?.method === 'POST' && body.tagName) {
          const cleaned = String(body.tagName).trim().replace(/^#/, '');
          const next = current.includes(cleaned) ? current : [...current, cleaned];
          tagsByImage.set(imageId, next);
          return { ok: true, json: async () => ({ success: true, tags: next }) } as Response;
        }
        if (init?.method === 'DELETE' && body.tagName) {
          const next = current.filter(
            (t) => t.toLowerCase() !== String(body.tagName).toLowerCase()
          );
          tagsByImage.set(imageId, next);
          return { ok: true, json: async () => ({ success: true, tags: next }) } as Response;
        }
        return { ok: true, json: async () => ({ success: true, relations: [] }) } as Response;
      }
      return {
        ok: true,
        json: async () => ({ success: true, favoriteIds: [], relations: [] }),
      } as Response;
    }) as typeof fetch;

    element = document.createElement('image-inspector') as ImageInspector;
    document.body.appendChild(element);
    await flushInspector(element);
  });

  afterEach(() => {
    global.fetch = realFetch;
    if (element && element.parentNode) {
      element.parentNode.removeChild(element);
    }
  });

  it('renders initial docked collapsed state and expands Details panel when toggled open', async () => {
    const panelInitial = element.querySelector('#inspector-panel');
    expect(panelInitial?.classList.contains('is-collapsed')).toBe(true);

    window.dispatchEvent(new CustomEvent('toggle-inspector'));
    await flushInspector(element);

    const text = element.textContent;
    expect(text).toContain('Details');
    expect(text).toContain('No Image Selected');
  });

  it('updates Details fields when image-selected fires and omits bottom image name, rotate, and full-page buttons', async () => {
    const mockImage: ImageCardItem = {
      id: 'test-img-1',
      name: 'mountain_sunset.png',
      folderName: 'Landscapes',
      subfolderName: 'Mountains',
      src: '/images/Landscapes/Mountains/mountain_sunset.png',
      dimensions: '3840 × 2160',
      format: 'PNG',
      isFavorite: false,
    };

    window.dispatchEvent(
      new CustomEvent('image-selected', {
        detail: { image: mockImage },
      })
    );

    await flushInspector(element);

    const imgPreview = element.querySelector('#inspector-image-preview') as HTMLImageElement;
    expect(imgPreview).not.toBeNull();
    expect(imgPreview.src).toContain('mountain_sunset.png');

    expect(element.querySelector('#inspector-image-name')).toBeNull();
    expect(element.querySelector('#rotate-btn')).toBeNull();
    expect(element.querySelector('#fit-toggle-btn')).toBeNull();
    expect(element.querySelector('#inspector-full-page-btn')).toBeNull();
    expect(element.querySelector('#full-page-btn')).not.toBeNull();

    const tagsEl = element.querySelector('#inspector-tags');
    expect(tagsEl?.textContent).toContain('#landscapes');
    expect(tagsEl?.textContent).toContain('#mountains');
    expect(tagsEl?.textContent).toContain('#png');
  });

  it('toggles favorite state when favorite button is clicked', async () => {
    const mockImage: ImageCardItem = {
      id: 'test-img-fav',
      name: 'favorite_art.svg',
      folderName: 'Art',
      src: '/images/Art/favorite_art.svg',
      dimensions: 'Vector SVG',
      format: 'SVG',
      isFavorite: false,
    };

    window.dispatchEvent(
      new CustomEvent('image-selected', {
        detail: { image: mockImage },
      })
    );

    await flushInspector(element);

    const favBtn = element.querySelector('#inspector-favorite-btn') as HTMLButtonElement;
    expect(favBtn).not.toBeNull();

    let favEventFired = false;
    const favHandler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail.imageId === 'test-img-fav' && detail.isFavorite === true) {
        favEventFired = true;
      }
    };
    window.addEventListener('toggle-favorite', favHandler);

    favBtn.click();
    await flushInspector(element);

    expect(favEventFired).toBe(true);
    window.removeEventListener('toggle-favorite', favHandler);
  });

  it('docks and collapses Details panel when toggle button is clicked and supports resizing', async () => {
    window.dispatchEvent(new CustomEvent('toggle-inspector'));
    await flushInspector(element);

    const resizeHandle = element.querySelector('#inspector-resize-handle') as HTMLElement;
    expect(resizeHandle).not.toBeNull();
    resizeHandle.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 600, bubbles: true }));
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 520, bubbles: true }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await flushInspector(element);

    expect(uiStore.getState().inspectorWidth).toBe(400);
    const expandedPanel = element.querySelector('#inspector-panel') as HTMLElement;
    expect(expandedPanel.style.width).toBe('400px');

    const closeBtn = element.querySelector('#close-inspector-btn') as HTMLButtonElement;
    expect(closeBtn).not.toBeNull();

    closeBtn.click();
    await flushInspector(element);

    const panel = element.querySelector('#inspector-panel');
    expect(panel?.classList.contains('is-collapsed')).toBe(true);
  });

  it('opens full-page view modal and closes when close button or escape is pressed', async () => {
    const mockImage: ImageCardItem = {
      id: 'test-full-page',
      name: 'cosmic_nebula.jpg',
      folderName: 'Space',
      src: '/images/Space/cosmic_nebula.jpg',
      dimensions: '1920 × 1080',
      format: 'JPG',
      isFavorite: false,
    };

    window.dispatchEvent(
      new CustomEvent('image-selected', {
        detail: { image: mockImage },
      })
    );
    await flushInspector(element);

    expect(element.querySelector('#full-page-modal')).toBeNull();

    const fullPageBtn = element.querySelector('#full-page-btn') as HTMLButtonElement;
    expect(fullPageBtn).not.toBeNull();
    fullPageBtn.click();
    await flushInspector(element);

    const modal = element.querySelector('#full-page-modal');
    expect(modal).not.toBeNull();

    const fullImg = element.querySelector('#full-page-image') as HTMLImageElement;
    expect(fullImg).not.toBeNull();
    expect(fullImg.src).toContain('cosmic_nebula.jpg');

    const fullImgName = element.querySelector('#full-page-image-name');
    expect(fullImgName?.textContent?.trim()).toBe('cosmic_nebula.jpg');

    const closeFullBtn = element.querySelector('#close-full-page-btn') as HTMLButtonElement;
    expect(closeFullBtn).not.toBeNull();
    closeFullBtn.click();

    await flushInspector(element);
    expect(element.querySelector('#full-page-modal')).toBeNull();

    inspectorStore.getState().openFullPage();
    await flushInspector(element);
    expect(element.querySelector('#full-page-modal')).not.toBeNull();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flushInspector(element);
    expect(element.querySelector('#full-page-modal')).toBeNull();
  });

  it('supports next/previous image navigation and rotate/flip/pan controls in full window view', async () => {
    const mockImages: ImageCardItem[] = [
      { id: 'img-1', name: 'image1.jpg', folderName: 'Nature', src: '/img1.jpg', dimensions: '1920x1080', format: 'JPG' },
      { id: 'img-2', name: 'image2.jpg', folderName: 'Nature', src: '/img2.jpg', dimensions: '1920x1080', format: 'JPG' },
    ];

    window.dispatchEvent(new CustomEvent('images-updated', { detail: { images: mockImages } }));
    window.dispatchEvent(new CustomEvent('image-selected', { detail: { image: mockImages[0] } }));
    inspectorStore.getState().openFullPage();
    await flushInspector(element);

    expect(element.querySelector('#full-page-image-name')?.textContent?.trim()).toBe('image1.jpg');

    const nextBtn = element.querySelector('#next-image-btn') as HTMLButtonElement;
    expect(nextBtn).not.toBeNull();
    nextBtn.click();
    await flushInspector(element);

    expect(element.querySelector('#full-page-image-name')?.textContent?.trim()).toBe('image2.jpg');

    const prevBtn = element.querySelector('#prev-image-btn') as HTMLButtonElement;
    expect(prevBtn).not.toBeNull();
    prevBtn.click();
    await flushInspector(element);

    expect(element.querySelector('#full-page-image-name')?.textContent?.trim()).toBe('image1.jpg');

    const rotateBtn = element.querySelector('#full-rotate-btn') as HTMLButtonElement;
    expect(rotateBtn).not.toBeNull();
    rotateBtn.click();
    await flushInspector(element);

    const fullImg = element.querySelector('#full-page-image') as HTMLImageElement;
    expect(fullImg.style.transform).toContain('rotate(90deg)');

    const flipBtn = element.querySelector('#full-flip-h-btn') as HTMLButtonElement;
    expect(flipBtn).not.toBeNull();
    flipBtn.click();
    await flushInspector(element);

    expect(fullImg.style.transform).toContain('scaleX(-1)');

    const actualSizeBtn = element.querySelector('#full-actual-size-btn') as HTMLButtonElement;
    expect(actualSizeBtn).not.toBeNull();
    actualSizeBtn.click();
    await flushInspector(element);

    fullImg.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 200, clientY: 200, bubbles: true }));
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 265, clientY: 160, bubbles: true }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await flushInspector(element);

    expect(fullImg.style.transform).toContain('translate3d(65px, -40px, 0)');
  });

  it('places favorite and full-page controls inside the preview picture and omits fit toggle', async () => {
    const mockImage: ImageCardItem = {
      id: 'img-overlay',
      name: 'overlay_test.jpg',
      folderName: 'Nature',
      src: '/overlay.jpg',
      dimensions: '1920x1080',
      format: 'JPG',
    };

    window.dispatchEvent(new CustomEvent('image-selected', { detail: { image: mockImage } }));
    await flushInspector(element);

    const previewImg = element.querySelector('#inspector-image-preview') as HTMLImageElement;
    expect(previewImg).not.toBeNull();
    expect(element.querySelector('#fit-toggle-btn')).toBeNull();

    const previewContainer = previewImg.parentElement;
    const favBtn = element.querySelector('#inspector-favorite-btn') as HTMLButtonElement;
    const fullPageBtn = element.querySelector('#full-page-btn') as HTMLButtonElement;
    expect(favBtn).not.toBeNull();
    expect(fullPageBtn).not.toBeNull();
    expect(previewContainer?.contains(favBtn)).toBe(true);
    expect(previewContainer?.contains(fullPageBtn)).toBe(true);

    favBtn.click();
    await flushInspector(element);
    expect(element.querySelector('#full-page-modal')).toBeNull();

    fullPageBtn.click();
    await flushInspector(element);
    expect(element.querySelector('#full-page-modal')).not.toBeNull();
  });

  it('supports floating stage next/prev navigation, vertical flip, zoom, and keyboard shortcuts in full window view', async () => {
    const mockImages: ImageCardItem[] = [
      { id: 'img-stage-1', name: 'stage1.jpg', folderName: 'Photos', src: '/stage1.jpg', dimensions: '1920x1080', format: 'JPG' },
      { id: 'img-stage-2', name: 'stage2.jpg', folderName: 'Photos', src: '/stage2.jpg', dimensions: '1920x1080', format: 'JPG' },
    ];

    window.dispatchEvent(new CustomEvent('images-updated', { detail: { images: mockImages } }));
    window.dispatchEvent(new CustomEvent('image-selected', { detail: { image: mockImages[0] } }));
    inspectorStore.getState().openFullPage();
    await flushInspector(element);

    const stageNextBtn = element.querySelector('#stage-next-btn') as HTMLButtonElement;
    expect(stageNextBtn).not.toBeNull();
    stageNextBtn.click();
    await flushInspector(element);
    expect(element.querySelector('#full-page-image-name')?.textContent?.trim()).toBe('stage2.jpg');

    const stagePrevBtn = element.querySelector('#stage-prev-btn') as HTMLButtonElement;
    expect(stagePrevBtn).not.toBeNull();
    stagePrevBtn.click();
    await flushInspector(element);
    expect(element.querySelector('#full-page-image-name')?.textContent?.trim()).toBe('stage1.jpg');

    const flipVBtn = element.querySelector('#full-flip-v-btn') as HTMLButtonElement;
    expect(flipVBtn).not.toBeNull();
    flipVBtn.click();
    await flushInspector(element);
    const fullImg = element.querySelector('#full-page-image') as HTMLImageElement;
    expect(fullImg.style.transform).toContain('scaleY(-1)');

    const zoomInBtn = element.querySelector('#zoom-in-btn') as HTMLButtonElement;
    expect(zoomInBtn).not.toBeNull();
    zoomInBtn.click();
    await flushInspector(element);
    expect(fullImg.style.transform).toContain('scale(1.25)');

    const resetZoomBtn = element.querySelector('#reset-zoom-btn') as HTMLButtonElement;
    expect(resetZoomBtn).not.toBeNull();
    resetZoomBtn.click();
    await flushInspector(element);
    expect(fullImg.style.transform).toContain('scale(1)');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    await flushInspector(element);
    expect(element.querySelector('#full-page-image-name')?.textContent?.trim()).toBe('stage2.jpg');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    await flushInspector(element);
    expect(element.querySelector('#full-page-image-name')?.textContent?.trim()).toBe('stage1.jpg');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }));
    await flushInspector(element);
    expect(fullImg.style.transform).toContain('rotate(90deg)');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' }));
    await flushInspector(element);
    expect(fullImg.style.transform).toContain('scaleX(-1)');
  });

  describe('Galleries section in Image Inspector', () => {
    const mockImage1: ImageCardItem = {
      id: 'gal-img-1',
      name: 'sunset_landscape.jpg',
      folderName: 'Landscapes',
      src: '/images/sunset.jpg',
      dimensions: '1920 × 1080',
      format: 'JPG',
      galleries: ['Featured Highlights'],
    };

    const mockImage2: ImageCardItem = {
      id: 'gal-img-2',
      name: 'cyberpunk_city.png',
      folderName: 'Cyberpunk',
      src: '/images/cyber.png',
      dimensions: '2560 × 1440',
      format: 'PNG',
      galleries: ['Cyberpunk Collection'],
    };

    beforeEach(() => {
      galleryStore.getState().setGalleries([
        { id: 'gal-1', name: 'Featured Highlights', itemCount: 1, colorClass: 'text-indigo-400' },
        { id: 'gal-2', name: 'Cyberpunk Collection', itemCount: 1, colorClass: 'text-cyan-400' },
        { id: 'gal-3', name: 'Architectural Gems', itemCount: 0, colorClass: 'text-amber-400' },
      ]);
    });

    it('displays current galleries associated to the selected image', async () => {
      window.dispatchEvent(new CustomEvent('image-selected', { detail: { image: mockImage1 } }));
      await flushInspector(element);

      const assignedList = element.querySelector('#assigned-galleries-list');
      expect(assignedList).not.toBeNull();
      expect(assignedList?.textContent).toContain('Featured Highlights');

      const countBadge = element.querySelector('#inspector-galleries-count');
      expect(countBadge?.textContent?.trim()).toBe('1');
    });

    it('renders search input for user galleries and filters available list', async () => {
      window.dispatchEvent(new CustomEvent('image-selected', { detail: { image: mockImage1 } }));
      await flushInspector(element);

      const searchInput = element.querySelector('#gallery-search-input') as HTMLInputElement;
      expect(searchInput).not.toBeNull();

      searchInput.value = 'cyber';
      searchInput.dispatchEvent(new Event('input'));
      await flushInspector(element);

      const availableList = element.querySelector('#available-galleries-list');
      expect(availableList?.textContent).toContain('Cyberpunk Collection');
      expect(availableList?.textContent).not.toContain('Architectural Gems');
    });

    it('allows user to search and add a gallery to the selected picture', async () => {
      window.dispatchEvent(new CustomEvent('image-selected', { detail: { image: mockImage1 } }));
      await flushInspector(element);

      const searchInput = element.querySelector('#gallery-search-input') as HTMLInputElement;
      searchInput.value = 'Neon Nights';
      searchInput.dispatchEvent(new Event('input'));
      await flushInspector(element);

      const addBtn = element.querySelector('#search-add-gallery-btn') as HTMLButtonElement;
      expect(addBtn).not.toBeNull();
      addBtn.click();
      await flushInspector(element);

      const assignedList = element.querySelector('#assigned-galleries-list');
      expect(assignedList?.textContent).toContain('Neon Nights');

      searchInput.value = 'Neon Nights';
      searchInput.dispatchEvent(new Event('input'));
      await flushInspector(element);

      const availableList = element.querySelector('#available-galleries-list');
      expect(availableList?.textContent).toContain('Neon Nights');
    });

    it('allows user to add gallery by pressing Enter in search input', async () => {
      window.dispatchEvent(new CustomEvent('image-selected', { detail: { image: mockImage1 } }));
      await flushInspector(element);

      const searchInput = element.querySelector('#gallery-search-input') as HTMLInputElement;
      searchInput.value = 'Retro Vaporwave';
      searchInput.dispatchEvent(new Event('input'));
      await flushInspector(element);

      searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await flushInspector(element);

      const assignedList = element.querySelector('#assigned-galleries-list');
      expect(assignedList?.textContent).toContain('Retro Vaporwave');
    });

    it('shows empty message when search query matches no existing gallery', async () => {
      window.dispatchEvent(new CustomEvent('image-selected', { detail: { image: mockImage1 } }));
      await flushInspector(element);

      const searchInput = element.querySelector('#gallery-search-input') as HTMLInputElement;
      searchInput.value = 'NonexistentUniqueGallery123';
      searchInput.dispatchEvent(new Event('input'));
      await flushInspector(element);

      const availableList = element.querySelector('#available-galleries-list');
      expect(availableList?.textContent).toContain('No matching gallery');
    });

    it('syncs user galleries when gallery-created event fires', async () => {
      window.dispatchEvent(new CustomEvent('image-selected', { detail: { image: mockImage1 } }));
      await flushInspector(element);

      window.dispatchEvent(
        new CustomEvent('gallery-created', {
          detail: { gallery: { id: 'gal-new', name: 'Macro Photography' } },
        })
      );
      await flushInspector(element);

      const searchInput = element.querySelector('#gallery-search-input') as HTMLInputElement;
      searchInput.value = 'Macro';
      searchInput.dispatchEvent(new Event('input'));
      await flushInspector(element);

      const availableList = element.querySelector('#available-galleries-list');
      expect(availableList?.textContent).toContain('Macro Photography');
    });

    it('allows user to toggle available galleries and remove assigned galleries', async () => {
      window.dispatchEvent(new CustomEvent('image-selected', { detail: { image: mockImage1 } }));
      await flushInspector(element);

      const searchInput = element.querySelector('#gallery-search-input') as HTMLInputElement;
      searchInput.value = 'Cyberpunk';
      searchInput.dispatchEvent(new Event('input'));
      await flushInspector(element);

      const toggleBtn = element.querySelector('#toggle-gallery-btn-cyberpunk-collection') as HTMLButtonElement;
      expect(toggleBtn).not.toBeNull();
      toggleBtn.click();
      await flushInspector(element);

      let assignedList = element.querySelector('#assigned-galleries-list');
      expect(assignedList?.textContent).toContain('Cyberpunk Collection');

      const removeBtn = element.querySelector('#remove-gallery-btn-featured-highlights') as HTMLButtonElement;
      expect(removeBtn).not.toBeNull();
      removeBtn.click();
      await flushInspector(element);

      assignedList = element.querySelector('#assigned-galleries-list');
      expect(assignedList?.textContent).not.toContain('Featured Highlights');
      expect(assignedList?.textContent).toContain('Cyberpunk Collection');
    });

    it('maintains distinct galleries per selected image', async () => {
      window.dispatchEvent(new CustomEvent('image-selected', { detail: { image: mockImage1 } }));
      await flushInspector(element);

      let assignedList = element.querySelector('#assigned-galleries-list');
      expect(assignedList?.textContent).toContain('Featured Highlights');

      window.dispatchEvent(new CustomEvent('image-selected', { detail: { image: mockImage2 } }));
      await flushInspector(element);

      assignedList = element.querySelector('#assigned-galleries-list');
      expect(assignedList?.textContent).toContain('Cyberpunk Collection');
      expect(assignedList?.textContent).not.toContain('Featured Highlights');
    });

    it('allows user to add new tags to the image and remove tags', async () => {
      window.dispatchEvent(new CustomEvent('image-selected', { detail: { image: mockImage1 } }));
      await flushInspector(element);

      let tagsContainer = element.querySelector('#inspector-tags');
      expect(tagsContainer).not.toBeNull();

      const tagInput = element.querySelector('#tag-input') as HTMLInputElement;
      expect(tagInput).not.toBeNull();
      tagInput.value = 'scenic-view';
      tagInput.dispatchEvent(new Event('input'));
      await flushInspector(element);

      const addBtn = element.querySelector('#add-tag-btn') as HTMLButtonElement;
      expect(addBtn).not.toBeNull();
      addBtn.click();
      await new Promise((r) => setTimeout(r, 20));
      await flushInspector(element);

      tagsContainer = element.querySelector('#inspector-tags');
      expect(tagsContainer?.textContent).toContain('#scenic-view');

      tagInput.value = 'mountain-hdr';
      tagInput.dispatchEvent(new Event('input'));
      await flushInspector(element);
      tagInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await new Promise((r) => setTimeout(r, 20));
      await flushInspector(element);

      tagsContainer = element.querySelector('#inspector-tags');
      expect(tagsContainer?.textContent).toContain('#mountain-hdr');

      const removeTagBtn = element.querySelector('#remove-tag-btn-scenic-view') as HTMLButtonElement;
      expect(removeTagBtn).not.toBeNull();
      removeTagBtn.click();
      await new Promise((r) => setTimeout(r, 20));
      await flushInspector(element);

      tagsContainer = element.querySelector('#inspector-tags');
      expect(tagsContainer?.textContent).not.toContain('#scenic-view');
      expect(tagsContainer?.textContent).toContain('#mountain-hdr');
    });

    it('dispatches image-tags-updated event on adding tag and ignores empty tags', async () => {
      window.dispatchEvent(new CustomEvent('image-selected', { detail: { image: mockImage1 } }));
      await flushInspector(element);

      let eventDetail: { imageId: string; tags: string[] } | null = null;
      const handler = (e: Event) => {
        eventDetail = (e as CustomEvent).detail;
      };
      window.addEventListener('image-tags-updated', handler);

      const tagInput = element.querySelector('#tag-input') as HTMLInputElement;

      tagInput.value = '   ';
      tagInput.dispatchEvent(new Event('input'));
      await flushInspector(element);
      const addBtn = element.querySelector('#add-tag-btn') as HTMLButtonElement;
      addBtn.click();
      await flushInspector(element);

      expect(eventDetail).toBeNull();

      tagInput.value = 'ultra-hd';
      tagInput.dispatchEvent(new Event('input'));
      await flushInspector(element);
      addBtn.click();
      await new Promise((r) => setTimeout(r, 50));
      await flushInspector(element);

      expect(eventDetail).not.toBeNull();
      expect(eventDetail?.imageId).toBe(mockImage1.id);
      expect(eventDetail?.tags).toContain('ultra-hd');

      const countBadge = element.querySelector('#inspector-tags-count');
      expect(countBadge?.textContent).not.toBe('0');

      window.removeEventListener('image-tags-updated', handler);
    });
  });
});
