import { describe, it, expect, beforeEach } from 'vitest';
import '../src/components/image-grid/image-grid.ts';
import { ImageGrid } from '../src/components/image-grid/image-grid.ts';

describe('ImageGrid Component', () => {
  let element: ImageGrid;

  beforeEach(async () => {
    document.body.innerHTML = '';
    element = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(element);
    await element.updateComplete;
  });

  it('should render initial default title "All Images" and display initial images', async () => {
    const titleEl = element.querySelector('#current-folder-title');
    expect(titleEl).not.toBeNull();
    expect(titleEl?.textContent?.trim()).toBe('All Images');

    const cards = element.querySelectorAll('.group.relative.bg-slate-900');
    expect(cards.length).toBeGreaterThan(0);
  });

  it('should update content when selecting a folder on the explorer', async () => {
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

    const cards = element.querySelectorAll('.group.relative.bg-slate-900');
    expect(cards.length).toBe(2);
    expect(element.textContent).toContain('neon_cyber_city.svg');
    expect(element.textContent).toContain('prismatic_waves.svg');
  });

  it('should update content when selecting a subfolder on the explorer', async () => {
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

    const cards = element.querySelectorAll('.group.relative.bg-slate-900');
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

    const cards = element.querySelectorAll('.group.relative.bg-slate-900');
    expect(cards.length).toBe(0);
    expect(element.textContent).toContain('No images found in this folder');
  });

  it('should allow selecting an image card and toggling favorite state', async () => {
    const starBtn = element.querySelector('#star-btn-img-2') as HTMLButtonElement;
    expect(starBtn).not.toBeNull();

    // Toggle favorite
    starBtn.click();
    await element.updateComplete;

    expect(starBtn.getAttribute('title')).toBe('Remove Favorite');

    // Click card to select
    const card = element.querySelector('#image-card-img-2') as HTMLElement;
    card.click();
    await element.updateComplete;

    expect(card.classList.contains('border-indigo-500')).toBe(true);
  });

  it('should allow sorting images by name descending', async () => {
    const sortSelect = element.querySelector('#sort-select') as HTMLSelectElement;
    expect(sortSelect).not.toBeNull();

    sortSelect.value = 'name-desc';
    sortSelect.dispatchEvent(new Event('change'));
    await element.updateComplete;

    const cards = element.querySelectorAll('.group.relative.bg-slate-900');
    const firstCardText = cards[0]?.textContent || '';
    expect(firstCardText).toContain('sakura_blossom.svg');
  });
});
