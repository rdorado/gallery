import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import '../src/renderer/features/navigation/TopNavigation.js';
import { TopNavigation } from '../src/renderer/features/navigation/TopNavigation.js';
import { uiStore } from '../src/renderer/stores/uiStore.js';
import { galleryStore } from '../src/renderer/stores/galleryStore.js';
import { libraryStore } from '../src/renderer/stores/libraryStore.js';

describe('TopNavigation Component', () => {
  let element: TopNavigation;

  beforeEach(async () => {
    document.body.innerHTML = '';
    uiStore.getState().resetUi();
    galleryStore.getState().resetGalleries();
    libraryStore.getState().resetLibrary();

    element = document.createElement('top-navigation') as TopNavigation;
    document.body.appendChild(element);
    await element.updateComplete;
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('should be defined and render correctly', () => {
    expect(element).toBeInstanceOf(TopNavigation);
    expect(element.querySelector('#search-input')).not.toBeNull();
    expect(element.querySelector('#btn-layout-grid')).not.toBeNull();
    expect(element.querySelector('#btn-layout-masonry')).not.toBeNull();
    expect(element.querySelector('#btn-layout-list')).not.toBeNull();
    expect(element.querySelector('#btn-refine-filters')).not.toBeNull();
    expect(element.querySelector('#refine-filters-panel')).not.toBeNull();
    expect(element.querySelector('#tag-search-input')).not.toBeNull();
    expect(element.querySelector('#clear-tag-btn')).not.toBeNull();
  });

  it('should toggle filter panel when Refine Filters button is clicked', async () => {
    const btnRefine = element.querySelector('#btn-refine-filters') as HTMLButtonElement;
    const panel = element.querySelector('#refine-filters-panel') as HTMLElement;

    expect(panel.getAttribute('data-open')).toBe('true');

    // Toggle closed
    btnRefine.click();
    await element.updateComplete;
    expect(panel.getAttribute('data-open')).toBe('false');
    expect(btnRefine.getAttribute('data-open')).toBe('false');

    // Toggle open
    btnRefine.click();
    await element.updateComplete;
    expect(panel.getAttribute('data-open')).toBe('true');
    expect(btnRefine.getAttribute('data-open')).toBe('true');
  });

  it('should emit search-query-changed event when search input changes', () => {
    const searchInput = element.querySelector('#search-input') as HTMLInputElement;
    const spy = vi.fn();
    window.addEventListener('search-query-changed', spy as EventListener);

    searchInput.value = 'cyberpunk';
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));

    expect(spy).toHaveBeenCalledTimes(1);
    const eventDetail = spy.mock.calls[0][0].detail;
    expect(eventDetail.query).toBe('cyberpunk');

    window.removeEventListener('search-query-changed', spy as EventListener);
  });

  it('should emit layout-mode-changed event when layout buttons are clicked', () => {
    const btnMasonry = element.querySelector('#btn-layout-masonry') as HTMLButtonElement;
    const btnList = element.querySelector('#btn-layout-list') as HTMLButtonElement;
    const btnGrid = element.querySelector('#btn-layout-grid') as HTMLButtonElement;

    const spy = vi.fn();
    window.addEventListener('layout-mode-changed', spy as EventListener);

    btnMasonry.click();
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ detail: { mode: 'masonry' } })
    );

    btnList.click();
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ detail: { mode: 'list' } })
    );

    btnGrid.click();
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ detail: { mode: 'grid' } })
    );

    window.removeEventListener('layout-mode-changed', spy as EventListener);
  });

  it('should handle tag search input and clear button', async () => {
    const tagInput = element.querySelector('#tag-search-input') as HTMLInputElement;
    const clearBtn = element.querySelector('#clear-tag-btn') as HTMLElement;

    const spy = vi.fn();
    window.addEventListener('tag-filter-changed', spy as EventListener);

    tagInput.value = 'neon';
    tagInput.dispatchEvent(new Event('input', { bubbles: true }));
    await element.updateComplete;

    expect(clearBtn.classList.contains('is-hidden')).toBe(false);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ detail: expect.objectContaining({ tag: 'neon' }) })
    );

    clearBtn.click();
    await element.updateComplete;
    expect(tagInput.value).toBe('');
    expect(clearBtn.classList.contains('is-hidden')).toBe(true);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ detail: expect.objectContaining({ tag: '' }) })
    );

    window.removeEventListener('tag-filter-changed', spy as EventListener);
  });

  it('should handle clicking quick tag pills to toggle active tag filter', async () => {
    element.existingTags = ['customtag'];
    await element.updateComplete;

    const container = element.querySelector('#quick-tags-container');
    const pill = container?.querySelector('.tag-pill-btn') as HTMLButtonElement;
    expect(pill).not.toBeNull();

    const tagVal = 'customtag';
    const clearBtn = element.querySelector('#clear-tag-btn') as HTMLElement;

    const spy = vi.fn();
    window.addEventListener('tag-filter-changed', spy as EventListener);

    pill.click();
    await element.updateComplete;
    expect(clearBtn.classList.contains('is-hidden')).toBe(false);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ detail: expect.objectContaining({ tag: tagVal }) })
    );

    const activePill = container?.querySelector('.active-tag-pill-btn') as HTMLButtonElement;
    expect(activePill).not.toBeNull();
    activePill.click();
    await element.updateComplete;

    expect(clearBtn.classList.contains('is-hidden')).toBe(true);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ detail: expect.objectContaining({ tag: '' }) })
    );

    window.removeEventListener('tag-filter-changed', spy as EventListener);
  });

  it('should search existing tags, display dropdown, select a tag and add it to current filters', async () => {
    element.existingTags = ['cyberpunk', 'neon', 'landscape'];
    await element.updateComplete;

    const tagInput = element.querySelector('#tag-search-input') as HTMLInputElement;
    const dropdown = element.querySelector('#tag-dropdown') as HTMLElement;
    const clearBtn = element.querySelector('#clear-tag-btn') as HTMLElement;

    const spy = vi.fn();
    window.addEventListener('tag-filter-changed', spy as EventListener);

    tagInput.value = 'cyber';
    tagInput.dispatchEvent(new Event('input', { bubbles: true }));
    await element.updateComplete;

    expect(dropdown.classList.contains('is-hidden')).toBe(false);
    expect(dropdown.textContent).toContain('#cyberpunk');

    const dropdownItem = dropdown.querySelector('.tag-dropdown-item') as HTMLButtonElement;
    expect(dropdownItem).not.toBeNull();
    dropdownItem.click();
    await element.updateComplete;

    expect(tagInput.value).toBe('');
    expect(dropdown.classList.contains('is-hidden')).toBe(true);
    expect(clearBtn.classList.contains('is-hidden')).toBe(false);
    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ detail: expect.objectContaining({ tag: 'cyberpunk' }) })
    );

    const activePill = element.querySelector('.active-tag-pill-btn') as HTMLButtonElement;
    expect(activePill).not.toBeNull();
    expect(activePill.textContent).toContain('#cyberpunk');

    window.removeEventListener('tag-filter-changed', spy as EventListener);
  });
});
