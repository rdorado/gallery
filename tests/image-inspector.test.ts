import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import '../src/components/image-inspector/image-inspector';
import { ImageInspector } from '../src/components/image-inspector/image-inspector';
import { ImageCardItem } from '../src/components/image-grid/image-grid';

describe('ImageInspector component', () => {
  let element: ImageInspector;

  beforeEach(() => {
    element = document.createElement('image-inspector') as ImageInspector;
    document.body.appendChild(element);
  });

  afterEach(() => {
    if (element && element.parentNode) {
      element.parentNode.removeChild(element);
    }
  });

  it('renders initial closed state and empty inspector panel when toggled open', async () => {
    const panelInitial = element.querySelector('#inspector-panel');
    expect(panelInitial?.classList.contains('hidden')).toBe(true);

    window.dispatchEvent(new CustomEvent('toggle-inspector'));
    await element.updateComplete;

    const text = element.textContent;
    expect(text).toContain('Image Inspection');
    expect(text).toContain('No Image Selected');
  });

  it('updates all inspector fields when an image-selected event is received', async () => {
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

    await element.updateComplete;

    const imgPreview = element.querySelector('#inspector-image-preview') as HTMLImageElement;
    expect(imgPreview).not.toBeNull();
    expect(imgPreview.src).toContain('mountain_sunset.png');

    const nameEl = element.querySelector('#inspector-image-name');
    expect(nameEl?.textContent).toBe('mountain_sunset.png');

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

    await element.updateComplete;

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
    await element.updateComplete;

    expect(favEventFired).toBe(true);
    window.removeEventListener('toggle-favorite', favHandler);
  });

  it('closes inspector panel when close button is clicked', async () => {
    window.dispatchEvent(new CustomEvent('toggle-inspector'));
    await element.updateComplete;

    const closeBtn = element.querySelector('#close-inspector-btn') as HTMLButtonElement;
    expect(closeBtn).not.toBeNull();

    closeBtn.click();
    await element.updateComplete;

    const panel = element.querySelector('#inspector-panel');
    expect(panel?.classList.contains('hidden')).toBe(true);
  });

  it('opens full-page view modal when full-page button is clicked and closes when close button or escape is pressed', async () => {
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

    await element.updateComplete;

    // Full page modal shouldn't exist initially
    expect(element.querySelector('#full-page-modal')).toBeNull();

    // Click full page button
    const fullPageBtn = element.querySelector('#full-page-btn') as HTMLButtonElement;
    expect(fullPageBtn).not.toBeNull();
    fullPageBtn.click();

    await element.updateComplete;

    // Full page modal should now exist
    const modal = element.querySelector('#full-page-modal');
    expect(modal).not.toBeNull();

    const fullImg = element.querySelector('#full-page-image') as HTMLImageElement;
    expect(fullImg).not.toBeNull();
    expect(fullImg.src).toContain('cosmic_nebula.jpg');

    const fullImgName = element.querySelector('#full-page-image-name');
    expect(fullImgName?.textContent?.trim()).toBe('cosmic_nebula.jpg');

    // Click close button on modal
    const closeFullBtn = element.querySelector('#close-full-page-btn') as HTMLButtonElement;
    expect(closeFullBtn).not.toBeNull();
    closeFullBtn.click();

    await element.updateComplete;
    expect(element.querySelector('#full-page-modal')).toBeNull();

    // Open again and test Escape key closing
    fullPageBtn.click();
    await element.updateComplete;
    expect(element.querySelector('#full-page-modal')).not.toBeNull();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await element.updateComplete;
    expect(element.querySelector('#full-page-modal')).toBeNull();
  });

  it('supports next/previous image navigation and rotate/flip controls in full window view', async () => {
    const mockImages: ImageCardItem[] = [
      { id: 'img-1', name: 'image1.jpg', folderName: 'Nature', src: '/img1.jpg', dimensions: '1920x1080', format: 'JPG' },
      { id: 'img-2', name: 'image2.jpg', folderName: 'Nature', src: '/img2.jpg', dimensions: '1920x1080', format: 'JPG' },
    ];

    window.dispatchEvent(new CustomEvent('images-updated', { detail: { images: mockImages } }));
    window.dispatchEvent(new CustomEvent('image-selected', { detail: { image: mockImages[0] } }));
    await element.updateComplete;

    const fullPageBtn = element.querySelector('#full-page-btn') as HTMLButtonElement;
    fullPageBtn.click();
    await element.updateComplete;

    expect(element.querySelector('#full-page-image-name')?.textContent?.trim()).toBe('image1.jpg');

    // Test Next button
    const nextBtn = element.querySelector('#next-image-btn') as HTMLButtonElement;
    expect(nextBtn).not.toBeNull();
    nextBtn.click();
    await element.updateComplete;

    expect(element.querySelector('#full-page-image-name')?.textContent?.trim()).toBe('image2.jpg');

    // Test Prev button
    const prevBtn = element.querySelector('#prev-image-btn') as HTMLButtonElement;
    expect(prevBtn).not.toBeNull();
    prevBtn.click();
    await element.updateComplete;

    expect(element.querySelector('#full-page-image-name')?.textContent?.trim()).toBe('image1.jpg');

    // Test Rotate button
    const rotateBtn = element.querySelector('#full-rotate-btn') as HTMLButtonElement;
    expect(rotateBtn).not.toBeNull();
    rotateBtn.click();
    await element.updateComplete;

    const fullImg = element.querySelector('#full-page-image') as HTMLImageElement;
    expect(fullImg.style.transform).toContain('rotate(90deg)');

    // Test Flip Horizontal button
    const flipBtn = element.querySelector('#full-flip-h-btn') as HTMLButtonElement;
    expect(flipBtn).not.toBeNull();
    flipBtn.click();
    await element.updateComplete;

    expect(fullImg.style.transform).toContain('scaleX(-1)');
  });

  it('supports preview card overlay toolbar controls (rotate, fit toggle)', async () => {
    const mockImage: ImageCardItem = {
      id: 'img-overlay',
      name: 'overlay_test.jpg',
      folderName: 'Nature',
      src: '/overlay.jpg',
      dimensions: '1920x1080',
      format: 'JPG',
    };

    window.dispatchEvent(new CustomEvent('image-selected', { detail: { image: mockImage } }));
    await element.updateComplete;

    const previewImg = element.querySelector('#inspector-image-preview') as HTMLImageElement;
    expect(previewImg).not.toBeNull();

    // Rotate button on overlay toolbar
    const rotateBtn = element.querySelector('#rotate-btn') as HTMLButtonElement;
    expect(rotateBtn).not.toBeNull();
    rotateBtn.click();
    await element.updateComplete;
    expect(previewImg.style.transform).toContain('rotate(90deg)');

    // Fit toggle button on overlay toolbar
    const fitBtn = element.querySelector('#fit-toggle-btn') as HTMLButtonElement;
    expect(fitBtn).not.toBeNull();
    expect(previewImg.classList.contains('object-cover')).toBe(false);
    fitBtn.click();
    await element.updateComplete;
    expect(previewImg.classList.contains('object-cover')).toBe(true);
  });

  it('supports floating stage next/prev navigation, vertical flip, zoom, and keyboard shortcuts in full window view', async () => {
    const mockImages: ImageCardItem[] = [
      { id: 'img-stage-1', name: 'stage1.jpg', folderName: 'Photos', src: '/stage1.jpg', dimensions: '1920x1080', format: 'JPG' },
      { id: 'img-stage-2', name: 'stage2.jpg', folderName: 'Photos', src: '/stage2.jpg', dimensions: '1920x1080', format: 'JPG' },
    ];

    window.dispatchEvent(new CustomEvent('images-updated', { detail: { images: mockImages } }));
    window.dispatchEvent(new CustomEvent('image-selected', { detail: { image: mockImages[0] } }));
    await element.updateComplete;

    // Open full page
    const fullPageBtn = element.querySelector('#full-page-btn') as HTMLButtonElement;
    fullPageBtn.click();
    await element.updateComplete;

    // Test stage next button
    const stageNextBtn = element.querySelector('#stage-next-btn') as HTMLButtonElement;
    expect(stageNextBtn).not.toBeNull();
    stageNextBtn.click();
    await element.updateComplete;
    expect(element.querySelector('#full-page-image-name')?.textContent?.trim()).toBe('stage2.jpg');

    // Test stage prev button
    const stagePrevBtn = element.querySelector('#stage-prev-btn') as HTMLButtonElement;
    expect(stagePrevBtn).not.toBeNull();
    stagePrevBtn.click();
    await element.updateComplete;
    expect(element.querySelector('#full-page-image-name')?.textContent?.trim()).toBe('stage1.jpg');

    // Test Vertical Flip
    const flipVBtn = element.querySelector('#full-flip-v-btn') as HTMLButtonElement;
    expect(flipVBtn).not.toBeNull();
    flipVBtn.click();
    await element.updateComplete;
    const fullImg = element.querySelector('#full-page-image') as HTMLImageElement;
    expect(fullImg.style.transform).toContain('scaleY(-1)');

    // Test Zoom controls
    const zoomInBtn = element.querySelector('#zoom-in-btn') as HTMLButtonElement;
    expect(zoomInBtn).not.toBeNull();
    zoomInBtn.click();
    await element.updateComplete;
    expect(fullImg.style.transform).toContain('scale(1.25)');

    const resetZoomBtn = element.querySelector('#reset-zoom-btn') as HTMLButtonElement;
    expect(resetZoomBtn).not.toBeNull();
    resetZoomBtn.click();
    await element.updateComplete;
    expect(fullImg.style.transform).toContain('scale(1)');

    // Test Keyboard navigation (ArrowRight, ArrowLeft, r, f)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    await element.updateComplete;
    expect(element.querySelector('#full-page-image-name')?.textContent?.trim()).toBe('stage2.jpg');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    await element.updateComplete;
    expect(element.querySelector('#full-page-image-name')?.textContent?.trim()).toBe('stage1.jpg');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }));
    await element.updateComplete;
    expect(fullImg.style.transform).toContain('rotate(90deg)');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' }));
    await element.updateComplete;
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

    it('displays current galleries associated to the selected image', async () => {
      window.dispatchEvent(
        new CustomEvent('image-selected', {
          detail: { image: mockImage1 },
        })
      );
      await element.updateComplete;

      const assignedList = element.querySelector('#assigned-galleries-list');
      expect(assignedList).not.toBeNull();
      expect(assignedList?.textContent).toContain('Featured Highlights');

      const countBadge = element.querySelector('#inspector-galleries-count');
      expect(countBadge?.textContent?.trim()).toBe('1');
    });

    it('renders search input for user galleries and filters available list', async () => {
      window.dispatchEvent(
        new CustomEvent('image-selected', {
          detail: { image: mockImage1 },
        })
      );
      await element.updateComplete;

      const searchInput = element.querySelector('#gallery-search-input') as HTMLInputElement;
      expect(searchInput).not.toBeNull();

      // Search "cyber"
      searchInput.value = 'cyber';
      searchInput.dispatchEvent(new Event('input'));
      await element.updateComplete;

      const availableList = element.querySelector('#available-galleries-list');
      expect(availableList?.textContent).toContain('Cyberpunk Collection');
      expect(availableList?.textContent).not.toContain('Architectural Gems');
    });

    it('allows user to search and add a gallery to the selected picture', async () => {
      window.dispatchEvent(
        new CustomEvent('image-selected', {
          detail: { image: mockImage1 },
        })
      );
      await element.updateComplete;

      const searchInput = element.querySelector('#gallery-search-input') as HTMLInputElement;
      searchInput.value = 'Neon Nights';
      searchInput.dispatchEvent(new Event('input'));
      await element.updateComplete;

      const addBtn = element.querySelector('#search-add-gallery-btn') as HTMLButtonElement;
      expect(addBtn).not.toBeNull();
      addBtn.click();
      await element.updateComplete;

      const assignedList = element.querySelector('#assigned-galleries-list');
      expect(assignedList?.textContent).toContain('Neon Nights');

      searchInput.value = 'Neon Nights';
      searchInput.dispatchEvent(new Event('input'));
      await element.updateComplete;

      const availableList = element.querySelector('#available-galleries-list');
      expect(availableList?.textContent).toContain('Neon Nights');
    });

    it('allows user to add gallery by pressing Enter in search input', async () => {
      window.dispatchEvent(
        new CustomEvent('image-selected', {
          detail: { image: mockImage1 },
        })
      );
      await element.updateComplete;

      const searchInput = element.querySelector('#gallery-search-input') as HTMLInputElement;
      searchInput.value = 'Retro Vaporwave';
      searchInput.dispatchEvent(new Event('input'));
      await element.updateComplete;

      searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await element.updateComplete;

      const assignedList = element.querySelector('#assigned-galleries-list');
      expect(assignedList?.textContent).toContain('Retro Vaporwave');
    });

    it('shows empty message when search query matches no existing gallery', async () => {
      window.dispatchEvent(
        new CustomEvent('image-selected', {
          detail: { image: mockImage1 },
        })
      );
      await element.updateComplete;

      const searchInput = element.querySelector('#gallery-search-input') as HTMLInputElement;
      searchInput.value = 'NonexistentUniqueGallery123';
      searchInput.dispatchEvent(new Event('input'));
      await element.updateComplete;

      const availableList = element.querySelector('#available-galleries-list');
      expect(availableList?.textContent).toContain('No matching gallery');
    });

    it('syncs user galleries when gallery-created event fires', async () => {
      window.dispatchEvent(
        new CustomEvent('image-selected', {
          detail: { image: mockImage1 },
        })
      );
      await element.updateComplete;

      window.dispatchEvent(
        new CustomEvent('gallery-created', {
          detail: { gallery: { id: 'gal-new', name: 'Macro Photography' } },
        })
      );
      await element.updateComplete;

      const searchInput = element.querySelector('#gallery-search-input') as HTMLInputElement;
      searchInput.value = 'Macro';
      searchInput.dispatchEvent(new Event('input'));
      await element.updateComplete;

      const availableList = element.querySelector('#available-galleries-list');
      expect(availableList?.textContent).toContain('Macro Photography');
    });

    it('allows user to toggle available galleries and remove assigned galleries', async () => {
      window.dispatchEvent(
        new CustomEvent('image-selected', {
          detail: { image: mockImage1 },
        })
      );
      await element.updateComplete;

      // Search and Toggle Cyberpunk Collection
      const searchInput = element.querySelector('#gallery-search-input') as HTMLInputElement;
      searchInput.value = 'Cyberpunk';
      searchInput.dispatchEvent(new Event('input'));
      await element.updateComplete;

      const toggleBtn = element.querySelector('#toggle-gallery-btn-cyberpunk-collection') as HTMLButtonElement;
      expect(toggleBtn).not.toBeNull();
      toggleBtn.click();
      await element.updateComplete;

      let assignedList = element.querySelector('#assigned-galleries-list');
      expect(assignedList?.textContent).toContain('Cyberpunk Collection');

      // Remove Featured Highlights using remove button
      const removeBtn = element.querySelector('#remove-gallery-btn-featured-highlights') as HTMLButtonElement;
      expect(removeBtn).not.toBeNull();
      removeBtn.click();
      await element.updateComplete;

      assignedList = element.querySelector('#assigned-galleries-list');
      expect(assignedList?.textContent).not.toContain('Featured Highlights');
      expect(assignedList?.textContent).toContain('Cyberpunk Collection');
    });

    it('maintains distinct galleries per selected image', async () => {
      // Select Image 1
      window.dispatchEvent(
        new CustomEvent('image-selected', {
          detail: { image: mockImage1 },
        })
      );
      await element.updateComplete;

      let assignedList = element.querySelector('#assigned-galleries-list');
      expect(assignedList?.textContent).toContain('Featured Highlights');

      // Select Image 2
      window.dispatchEvent(
        new CustomEvent('image-selected', {
          detail: { image: mockImage2 },
        })
      );
      await element.updateComplete;

      assignedList = element.querySelector('#assigned-galleries-list');
      expect(assignedList?.textContent).toContain('Cyberpunk Collection');
      expect(assignedList?.textContent).not.toContain('Featured Highlights');
    });

    it('allows user to add new tags to the image and remove tags', async () => {
      window.dispatchEvent(
        new CustomEvent('image-selected', {
          detail: { image: mockImage1 },
        })
      );
      await element.updateComplete;

      // Check initial tags container
      let tagsContainer = element.querySelector('#inspector-tags');
      expect(tagsContainer).not.toBeNull();

      // Add a new tag via input + button
      const tagInput = element.querySelector('#tag-input') as HTMLInputElement;
      expect(tagInput).not.toBeNull();
      tagInput.value = 'scenic-view';
      tagInput.dispatchEvent(new Event('input'));
      await element.updateComplete;

      const addBtn = element.querySelector('#add-tag-btn') as HTMLButtonElement;
      expect(addBtn).not.toBeNull();
      addBtn.click();
      await element.updateComplete;

      tagsContainer = element.querySelector('#inspector-tags');
      expect(tagsContainer?.textContent).toContain('#scenic-view');

      // Add another tag via Enter key
      tagInput.value = 'mountain-hdr';
      tagInput.dispatchEvent(new Event('input'));
      await element.updateComplete;
      tagInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await element.updateComplete;

      tagsContainer = element.querySelector('#inspector-tags');
      expect(tagsContainer?.textContent).toContain('#mountain-hdr');

      // Remove tag
      const removeTagBtn = element.querySelector('#remove-tag-btn-scenic-view') as HTMLButtonElement;
      expect(removeTagBtn).not.toBeNull();
      removeTagBtn.click();
      await element.updateComplete;

      tagsContainer = element.querySelector('#inspector-tags');
      expect(tagsContainer?.textContent).not.toContain('#scenic-view');
      expect(tagsContainer?.textContent).toContain('#mountain-hdr');
    });

    it('dispatches image-tags-updated event on adding tag and ignores empty tags', async () => {
      window.dispatchEvent(
        new CustomEvent('image-selected', {
          detail: { image: mockImage1 },
        })
      );
      await element.updateComplete;

      let eventDetail: any = null;
      const handler = (e: Event) => {
        eventDetail = (e as CustomEvent).detail;
      };
      window.addEventListener('image-tags-updated', handler);

      const tagInput = element.querySelector('#tag-input') as HTMLInputElement;
      
      // Try adding empty tag
      tagInput.value = '   ';
      tagInput.dispatchEvent(new Event('input'));
      await element.updateComplete;
      const addBtn = element.querySelector('#add-tag-btn') as HTMLButtonElement;
      addBtn.click();
      await element.updateComplete;

      expect(eventDetail).toBeNull(); // No event fired for empty tag

      // Add valid tag
      tagInput.value = 'ultra-hd';
      tagInput.dispatchEvent(new Event('input'));
      await element.updateComplete;
      addBtn.click();
      await new Promise((r) => setTimeout(r, 50));
      await element.updateComplete;

      expect(eventDetail).not.toBeNull();
      expect(eventDetail.imageId).toBe(mockImage1.id);
      expect(eventDetail.tags).toContain('ultra-hd');

      const countBadge = element.querySelector('#inspector-tags-count');
      expect(countBadge?.textContent).not.toBe('0');

      window.removeEventListener('image-tags-updated', handler);
    });
  });
});
