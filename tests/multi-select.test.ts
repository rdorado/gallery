import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import '../src/renderer/features/gallery/ImageGrid.js';
import { ImageGrid } from '../src/renderer/features/gallery/ImageGrid.js';
import { galleryStore } from '../src/renderer/stores/galleryStore.js';
import { inspectorStore } from '../src/renderer/stores/inspectorStore.js';
import { libraryStore } from '../src/renderer/stores/libraryStore.js';
import { selectionStore } from '../src/renderer/stores/selectionStore.js';
import { uiStore } from '../src/renderer/stores/uiStore.js';
import type { ImageCardItem } from '../src/shared/types/domain.js';

function makeImages(count: number): ImageCardItem[] {
  return Array.from({ length: count }, (_, idx) => {
    const padded = String(idx + 1).padStart(3, '0');
    return {
      id: `img-${padded}`,
      name: `photo_${padded}.jpg`,
      folderName: 'Trips',
      src: `/images/Trips/photo_${padded}.jpg`,
      dimensions: '1920×1080',
      format: 'JPG',
      isFavorite: false,
    };
  });
}

describe('Gallery Multi-Image Selection', () => {
  let element: ImageGrid;

  beforeEach(async () => {
    document.body.innerHTML = '';
    uiStore.getState().resetUi();
    libraryStore.getState().resetLibrary();
    galleryStore.getState().resetGalleries();
    inspectorStore.getState().resetInspector();
    selectionStore.getState().clear();

    element = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(element);
    await element.updateComplete;
  });

  afterEach(() => {
    selectionStore.getState().clear();
    if (element.parentNode) {
      element.parentNode.removeChild(element);
    }
  });

  it('supports single click, Ctrl+Click toggle, Shift+Click range, and Clear button', async () => {
    element.allImages = makeImages(6);
    await element.updateComplete;

    const card1 = element.querySelector('#image-card-img-001') as HTMLElement;
    const card3 = element.querySelector('#image-card-img-003') as HTMLElement;
    const card5 = element.querySelector('#image-card-img-005') as HTMLElement;

    // Single click selects only card 1
    card1.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await element.updateComplete;
    expect(selectionStore.getState().selectedIds).toEqual(['img-001']);
    expect(element.querySelector('#selection-count-label')?.textContent?.trim()).toBe('1 selected');

    // Shift+Click selects range 1..3
    card3.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    await element.updateComplete;
    expect(selectionStore.getState().selectedIds).toEqual(['img-001', 'img-002', 'img-003']);
    expect(element.querySelector('#selection-count-label')?.textContent?.trim()).toBe('3 selected');

    // Ctrl+Click toggles card 5 on
    card5.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    await element.updateComplete;
    expect(selectionStore.getState().selectedIds).toEqual([
      'img-001',
      'img-002',
      'img-003',
      'img-005',
    ]);

    // Ctrl+Click toggles card 2 off
    const card2 = element.querySelector('#image-card-img-002') as HTMLElement;
    card2.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    await element.updateComplete;
    expect(selectionStore.getState().selectedIds).toEqual(['img-001', 'img-003', 'img-005']);

    // Clear button clears selection and hides contextual toolbar
    const clearBtn = element.querySelector('#selection-clear-btn') as HTMLButtonElement;
    expect(clearBtn).not.toBeNull();
    clearBtn.click();
    await element.updateComplete;
    expect(selectionStore.getState().selectedIds).toEqual([]);
    expect(element.querySelector('#selection-toolbar')).toBeNull();
  });

  it('supports Ctrl+A across the full current collection (not just rendered slice) and Escape clear', async () => {
    element.allImages = makeImages(80);
    await element.updateComplete;

    // Select All while focus is on window
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true }));
    await element.updateComplete;

    expect(selectionStore.getState().selectedIds.length).toBe(80);
    expect(element.querySelector('#selection-count-label')?.textContent?.trim()).toBe(
      '80 selected'
    );

    // Escape clears selection
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await element.updateComplete;

    expect(selectionStore.getState().selectedIds).toEqual([]);
  });

  it('ignores Ctrl+A and Escape shortcuts when focus is inside a text input', async () => {
    element.allImages = makeImages(5);
    await element.updateComplete;

    const input = document.createElement('input');
    input.type = 'text';
    document.body.appendChild(input);

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true }));
    await element.updateComplete;
    expect(selectionStore.getState().selectedIds).toEqual([]);

    selectionStore.getState().selectOnly('img-001');
    await element.updateComplete;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await element.updateComplete;
    expect(selectionStore.getState().selectedIds).toEqual(['img-001']);
  });

  it('prunes deleted image IDs from multi-selection automatically', () => {
    selectionStore.getState().selectAll(['img-1', 'img-2', 'img-3']);
    selectionStore.getState().removeIds(['img-2']);
    expect(selectionStore.getState().selectedIds).toEqual(['img-1', 'img-3']);

    selectionStore.getState().pruneMissing(['img-3']);
    expect(selectionStore.getState().selectedIds).toEqual(['img-3']);
  });
});
