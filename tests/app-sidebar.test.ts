import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import '../src/renderer/features/explorer/AppSidebar.js';
import { AppSidebar } from '../src/renderer/features/explorer/AppSidebar.js';
import { uiStore } from '../src/renderer/stores/uiStore.js';
import { libraryStore } from '../src/renderer/stores/libraryStore.js';
import { galleryStore } from '../src/renderer/stores/galleryStore.js';

const realFetch = window.fetch;

describe('AppSidebar Component', () => {
  let element: AppSidebar;

  beforeEach(async () => {
    document.body.innerHTML = '';
    uiStore.getState().resetUi();
    libraryStore.getState().resetLibrary();
    galleryStore.getState().resetGalleries();

    window.fetch = async (url: RequestInfo | URL) => {
      const urlStr = typeof url === 'object' && 'url' in url ? (url as { url: string }).url : String(url);
      if (urlStr.includes('/api/galleries')) {
        return {
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            success: true,
            galleries: [
              { id: 'gal-1', name: 'Featured Highlights', itemCount: 6, colorClass: 'text-indigo-400' },
              { id: 'gal-2', name: 'Cyberpunk Collection', itemCount: 4, colorClass: 'text-cyan-400' },
            ],
          }),
        } as unknown as Response;
      }
      if (urlStr.includes('/api/folders')) {
        return {
          ok: true,
          json: async () => ({ success: true, folders: [] }),
        } as unknown as Response;
      }
      if (urlStr.includes('/api/images')) {
        return {
          ok: true,
          json: async () => ({ success: true, images: [] }),
        } as unknown as Response;
      }
      if (urlStr.includes('/api/favorites')) {
        return {
          ok: true,
          json: async () => ({ success: true, favoriteIds: [] }),
        } as unknown as Response;
      }
      return realFetch(url);
    };

    element = document.createElement('app-sidebar') as AppSidebar;
    document.body.appendChild(element);
    await element.updateComplete;
    if (element.galleriesLoadingPromise) {
      await element.galleriesLoadingPromise;
      await element.updateComplete;
    }
  });

  afterEach(() => {
    window.fetch = realFetch;
  });

  it('should render section header called Folders instead of Subfolders', () => {
    const textContent = element.textContent || '';
    expect(textContent).toContain('Folders');
    expect(textContent).not.toContain('Subfolders');
  });

  it('should render Add Folder button and NOT render New Folder Name button', () => {
    const addBtn = element.querySelector('#add-folder-btn') as HTMLButtonElement;
    expect(addBtn).not.toBeNull();
    expect(addBtn.getAttribute('title')).toBe('Add Folder');

    const manualBtn = element.querySelector('#new-folder-manual-btn');
    expect(manualBtn).toBeNull();
  });

  it('should trigger directory input or folder picker when add-folder-btn is clicked', async () => {
    const fileInput = element.querySelector('#folder-picker-input') as HTMLInputElement;
    expect(fileInput).not.toBeNull();

    let clickCalled = false;
    fileInput.click = () => {
      clickCalled = true;
    };

    const addBtn = element.querySelector('#add-folder-btn') as HTMLButtonElement;
    addBtn.click();
    await element.updateComplete;

    expect(clickCalled).toBe(true);
  });

  it('should add a new folder when files are selected via directory picker', async () => {
    const fileInput = element.querySelector('#folder-picker-input') as HTMLInputElement;

    const mockFile = new File(['content'], 'sample.jpg', { type: 'image/jpeg' });
    Object.defineProperty(mockFile, 'webkitRelativePath', {
      value: 'My Photos/sample.jpg',
    });

    Object.defineProperty(fileInput, 'files', {
      value: [mockFile],
      writable: true,
    });

    fileInput.dispatchEvent(new Event('change'));
    await element.updateComplete;

    expect(element.textContent).toContain('My Photos');
  });

  it('should recursively create nested subfolders and count only direct files per directory', async () => {
    const fileInput = element.querySelector('#folder-picker-input') as HTMLInputElement;

    const mockRootFile = new File(['content'], 'readme.md', { type: 'text/markdown' });
    Object.defineProperty(mockRootFile, 'webkitRelativePath', {
      value: 'Project/readme.md',
    });

    const mockFile1 = new File(['content'], 'v1.jpg', { type: 'image/jpeg' });
    Object.defineProperty(mockFile1, 'webkitRelativePath', {
      value: 'Project/Design/Mockups/v1.jpg',
    });

    const mockFile2 = new File(['content'], 'code.ts', { type: 'text/plain' });
    Object.defineProperty(mockFile2, 'webkitRelativePath', {
      value: 'Project/Code/index.ts',
    });

    Object.defineProperty(fileInput, 'files', {
      value: [mockRootFile, mockFile1, mockFile2],
      writable: true,
    });

    fileInput.dispatchEvent(new Event('change'));
    await element.updateComplete;

    expect(element.textContent).toContain('Project');
    expect(element.textContent).toContain('Design');
    expect(element.textContent).toContain('Mockups');
    expect(element.textContent).toContain('Code');

    const addedFolder = element.folders.find((f) => f.name === 'Project');
    expect(addedFolder).toBeDefined();
    expect(addedFolder?.itemCount).toBe(1);

    const designSub = addedFolder?.subfolders?.find((sf) => sf.name === 'Design');
    expect(designSub?.itemCount).toBe(0);

    const mockupsSub = designSub?.subfolders?.find((sf) => sf.name === 'Mockups');
    expect(mockupsSub?.itemCount).toBe(1);
  });

  it('should display subfolders when folder is expanded', async () => {
    element.folders = [
      {
        id: 'f-1',
        name: 'Abstract',
        itemCount: 2,
        expanded: true,
        subfolders: [
          { id: 'sf-1-1', name: '3D Renders', itemCount: 1 },
          { id: 'sf-1-2', name: 'Wallpapers', itemCount: 1 },
        ],
      },
      {
        id: 'f-2',
        name: 'Animals',
        itemCount: 2,
        expanded: false,
        subfolders: [
          { id: 'sf-2-1', name: 'Wildlife', itemCount: 1 },
          { id: 'sf-2-2', name: 'Pets', itemCount: 1 },
        ],
      },
    ];
    await element.updateComplete;

    expect(element.textContent).toContain('3D Renders');
    expect(element.textContent).toContain('Wallpapers');

    const toggleBtn = element.querySelector('#toggle-expand-f-2') as HTMLButtonElement;
    expect(toggleBtn).not.toBeNull();
    toggleBtn.click();
    await element.updateComplete;

    expect(element.textContent).toContain('Wildlife');
    expect(element.textContent).toContain('Pets');
  });

  it('should omit the expand folder control when a folder has no subfolders', async () => {
    element.folders = [
      { id: 'f-empty', name: 'FlatFolder', itemCount: 3, expanded: false, subfolders: [] },
      {
        id: 'f-nested',
        name: 'NestedFolder',
        itemCount: 2,
        expanded: false,
        subfolders: [{ id: 'sf-n1', name: 'Child', itemCount: 1 }],
      },
    ];
    await element.updateComplete;

    expect(element.querySelector('#toggle-expand-f-empty')).toBeNull();
    expect(element.querySelector('#toggle-expand-f-nested')).not.toBeNull();
  });

  it('should allow removing an already added folder', async () => {
    element.folders = [
      { id: 'f-1', name: 'Abstract', itemCount: 2, expanded: true, subfolders: [] },
    ];
    await element.updateComplete;

    expect(element.querySelector('#folder-item-f-1')).not.toBeNull();

    const abstractDeleteBtn = element.querySelector('#delete-folder-f-1') as HTMLButtonElement;
    expect(abstractDeleteBtn).not.toBeNull();

    abstractDeleteBtn.click();
    await element.updateComplete;

    expect(element.querySelector('#folder-item-f-1')).toBeNull();
  });

  it('should allow removing a folder via right-click context menu and restoring via undo', async () => {
    element.folders = [
      { id: 'f-2', name: 'Animals', itemCount: 2, expanded: true, subfolders: [] },
    ];
    await element.updateComplete;

    const folderItem = element.querySelector('#folder-item-f-2') as HTMLElement;
    expect(folderItem).not.toBeNull();

    folderItem.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 100 })
    );
    await element.updateComplete;

    const removeBtn = element.querySelector('#context-menu-remove-btn') as HTMLButtonElement;
    expect(removeBtn).not.toBeNull();

    removeBtn.click();
    await element.updateComplete;

    expect(element.querySelector('#folder-item-f-2')).toBeNull();

    const undoBtn = Array.from(element.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Undo'
    );
    expect(undoBtn).toBeDefined();

    undoBtn?.click();
    await element.updateComplete;

    expect(element.querySelector('#folder-item-f-2')).not.toBeNull();
  });

  it('should not allow deleting subfolders (only top-level folders can be deleted)', async () => {
    element.folders = [
      {
        id: 'f-1',
        name: 'Abstract',
        itemCount: 1,
        expanded: true,
        subfolders: [{ id: 'sf-1-1', name: '3D Renders', itemCount: 1 }],
      },
    ];
    await element.updateComplete;

    const subfolderItem = element.querySelector('#subfolder-item-sf-1-1') as HTMLElement;
    expect(subfolderItem).not.toBeNull();

    const deleteSubBtn = element.querySelector('#delete-subfolder-sf-1-1');
    expect(deleteSubBtn).toBeNull();

    subfolderItem.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 100 })
    );
    await element.updateComplete;

    const removeBtn = element.querySelector('#context-menu-remove-btn');
    expect(removeBtn).toBeNull();
  });

  it('should order Explorer sections as Quick Views first, Folders second, and Galleries third', () => {
    const sections = Array.from(element.querySelectorAll('aside > div:nth-child(2) > div'));
    expect(sections.length).toBeGreaterThanOrEqual(3);

    expect(sections[0].textContent).toContain('Quick Views');
    expect(sections[0].textContent).toContain('All Images');
    expect(sections[0].textContent).toContain('Starred Favorites');
    expect(sections[1].textContent).toContain('Folders');
    expect(sections[2].textContent).toContain('Galleries');
  });

  it('should allow resizing the Explorer sidebar via drag handle', async () => {
    const handle = element.querySelector('#sidebar-resize-handle') as HTMLElement;
    expect(handle).not.toBeNull();

    handle.dispatchEvent(new MouseEvent('mousedown', { button: 0, clientX: 256, bubbles: true }));
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 336, bubbles: true }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await element.updateComplete;

    expect(uiStore.getState().sidebarWidth).toBe(336);
    const aside = element.querySelector('#explorer-sidebar') as HTMLElement;
    expect(aside.style.width).toBe('336px');
  });

  describe('Folder Persistence Integration in AppSidebar', () => {
    it('should invoke persistFolders when adding a new folder manually', async () => {
      let persistCalled = false;
      (element as unknown as { persistFolders: () => Promise<void> }).persistFolders = async () => {
        persistCalled = true;
      };

      (element as unknown as { newFolderName: string }).newFolderName = 'Persisted Test Folder';
      (element as unknown as { saveNewFolder: () => void }).saveNewFolder();
      await element.updateComplete;

      expect(persistCalled).toBe(true);
      expect(element.textContent).toContain('Persisted Test Folder');
    });

    it('should invoke persistFolders when deleting a folder', async () => {
      element.folders = [
        { id: 'f-1', name: 'Test Folder', itemCount: 1, expanded: true, subfolders: [] },
      ];
      await element.updateComplete;

      let persistCount = 0;
      (element as unknown as { persistFolders: () => Promise<void> }).persistFolders = async () => {
        persistCount++;
      };

      const deleteBtn = element.querySelector('#delete-folder-f-1') as HTMLButtonElement;
      expect(deleteBtn).not.toBeNull();
      deleteBtn.click();
      await element.updateComplete;

      expect(persistCount).toBeGreaterThan(0);
    });

    it('should load persisted folders when loadPersistedFolders is called with valid API response', async () => {
      const mockFolders = [
        { id: 'f-persisted-1', name: 'Persisted Gallery', itemCount: 12, expanded: true, subfolders: [] },
      ];

      window.fetch = async (url: RequestInfo | URL) => {
        if (String(url).includes('/api/folders')) {
          return {
            ok: true,
            json: async () => ({ success: true, folders: mockFolders }),
          } as Response;
        }
        if (String(url).includes('/api/images')) {
          return {
            ok: true,
            json: async () => ({ success: true, images: [] }),
          } as Response;
        }
        return realFetch(url);
      };

      await element.loadPersistedFolders();
      await element.updateComplete;

      expect(element.textContent).toContain('Persisted Gallery');
    });
  });

  describe('Add Gallery Feature in AppSidebar', () => {
    it('should toggle new gallery input when clicking New gallery button', async () => {
      element.loadPersistedGalleries = async () => {};
      const addGalleryBtn = element.querySelector('#add-gallery-btn') as HTMLButtonElement;
      expect(addGalleryBtn).not.toBeNull();
      expect(addGalleryBtn.textContent?.trim()).toBe('New');

      expect(element.querySelector('#new-gallery-input')).toBeNull();

      addGalleryBtn.click();
      await element.updateComplete;

      expect(element.querySelector('#new-gallery-input')).not.toBeNull();

      const cancelBtn = element.querySelector('#cancel-new-gallery-btn') as HTMLButtonElement;
      expect(cancelBtn).not.toBeNull();
      cancelBtn.click();
      await element.updateComplete;

      expect(element.querySelector('#new-gallery-input')).toBeNull();
    });

    it('should create a new gallery and invoke persistGalleries', async () => {
      let persistCalled = false;
      (element as unknown as { persistGalleries: () => Promise<void> }).persistGalleries = async () => {
        persistCalled = true;
      };

      const addGalleryBtn = element.querySelector('#add-gallery-btn') as HTMLButtonElement;
      addGalleryBtn.click();
      await element.updateComplete;

      const input = element.querySelector('#new-gallery-input') as HTMLInputElement;
      input.value = 'Modern Photography';
      input.dispatchEvent(new Event('input'));
      await element.updateComplete;

      const confirmBtn = element.querySelector('#confirm-new-gallery-btn') as HTMLButtonElement;
      confirmBtn.click();
      await element.updateComplete;

      expect(persistCalled).toBe(true);
      expect(element.textContent).toContain('Modern Photography');
    });

    it('should load persisted galleries when loadPersistedGalleries is called', async () => {
      const mockGalleries = [
        { id: 'gal-p1', name: 'Vintage Posters', itemCount: 8, colorClass: 'text-amber-400' },
      ];

      window.fetch = async (url: RequestInfo | URL) => {
        const urlStr = typeof url === 'object' && 'url' in url ? (url as { url: string }).url : String(url);
        if (urlStr.includes('/api/galleries')) {
          return {
            ok: true,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: async () => ({ success: true, galleries: mockGalleries }),
          } as unknown as Response;
        }
        return realFetch(url);
      };

      await element.loadPersistedGalleries();
      await element.updateComplete;

      expect(element.textContent).toContain('Vintage Posters');
    });

    it('should edit an existing gallery name and persist changes', async () => {
      let persistCalled = false;
      (element as unknown as { persistGalleries: () => Promise<void> }).persistGalleries = async () => {
        persistCalled = true;
      };

      element.galleries = [
        { id: 'gal-e1', name: 'Original Name', itemCount: 3, colorClass: 'text-indigo-400' },
      ];
      await element.updateComplete;

      const editBtn = element.querySelector('#edit-gallery-btn-gal-e1') as HTMLButtonElement;
      expect(editBtn).not.toBeNull();
      editBtn.click();
      await element.updateComplete;

      const input = element.querySelector('#edit-gallery-input-gal-e1') as HTMLInputElement;
      expect(input).not.toBeNull();
      input.value = 'Renamed Masterpiece';
      input.dispatchEvent(new Event('input'));
      await element.updateComplete;

      const saveBtn = element.querySelector('#save-edit-gallery-btn-gal-e1') as HTMLButtonElement;
      expect(saveBtn).not.toBeNull();
      saveBtn.click();
      await element.updateComplete;

      expect(persistCalled).toBe(true);
      expect(element.textContent).toContain('Renamed Masterpiece');
      expect(element.galleries[0].name).toBe('Renamed Masterpiece');
    });

    it('should delete an existing gallery and persist changes', async () => {
      let persistCalled = false;
      (element as unknown as { persistGalleries: () => Promise<void> }).persistGalleries = async () => {
        persistCalled = true;
      };

      element.galleries = [
        { id: 'gal-d1', name: 'To Be Deleted', itemCount: 1, colorClass: 'text-rose-400' },
      ];
      await element.updateComplete;

      const deleteBtn = element.querySelector('#delete-gallery-btn-gal-d1') as HTMLButtonElement;
      expect(deleteBtn).not.toBeNull();
      deleteBtn.click();
      await element.updateComplete;

      expect(persistCalled).toBe(true);
      expect(element.querySelector('#gallery-name-gal-d1')).toBeNull();
      expect(element.galleries).toHaveLength(0);
    });

    it('should select gallery when clicked and unselect folders, dispatching folder-selected event', async () => {
      element.folders = [{ id: 'f-1', name: 'Abstract', itemCount: 2 }];
      element.selectedFolderId = 'f-1';
      element.activeView = 'folder';
      await element.updateComplete;

      let eventDetail: Record<string, unknown> | null = null;
      window.addEventListener(
        'folder-selected',
        ((e: CustomEvent) => {
          eventDetail = e.detail;
        }) as EventListener,
        { once: true }
      );

      const galItem = element.querySelector('#gallery-item-gal-1') as HTMLElement;
      expect(galItem).not.toBeNull();
      galItem.click();
      await element.updateComplete;

      expect(eventDetail).not.toBeNull();
      expect(eventDetail?.activeView).toBe('gallery');
      expect(eventDetail?.galleryId).toBe('gal-1');
      expect(eventDetail?.galleryName).toBe('Featured Highlights');
      expect(eventDetail?.folderId).toBeNull();
      expect(element.selectedFolderId).toBeNull();

      expect(galItem.classList.contains('is-selected')).toBe(true);
    });

    it('should unselect active gallery when a folder is selected', async () => {
      element.galleries = [
        { id: 'gal-1', name: 'Featured Highlights', itemCount: 6, colorClass: 'text-indigo-400' },
      ];
      element.folders = [{ id: 'f-1', name: 'Abstract', itemCount: 2 }];
      element.selectedGalleryId = 'gal-1';
      element.selectedGalleryName = 'Featured Highlights';
      element.activeView = 'gallery';
      await element.updateComplete;

      const folderItem = element.querySelector('#folder-item-f-1') as HTMLElement;
      expect(folderItem).not.toBeNull();
      folderItem.click();
      await element.updateComplete;

      expect(element.selectedGalleryId).toBeNull();
      expect(element.selectedGalleryName).toBeNull();
      expect(element.activeView).toBe('folder');
    });

    it('should parse Windows backslash webkitRelativePath and deep nested subfolders cleanly', async () => {
      const fileInput = element.querySelector('#folder-picker-input') as HTMLInputElement;
      const winFile = new File(['img-bytes'], 'coast.jpg', { type: 'image/jpeg' });
      Object.defineProperty(winFile, 'webkitRelativePath', {
        value: 'WinPhotos\\2026\\Coast\\coast.jpg',
      });

      Object.defineProperty(fileInput, 'files', {
        value: [winFile],
        writable: true,
      });

      let eventDetail: Record<string, any> | null = null;
      window.addEventListener(
        'folder-selected',
        ((e: CustomEvent) => {
          eventDetail = e.detail;
        }) as EventListener,
        { once: true }
      );

      fileInput.dispatchEvent(new Event('change'));
      await element.updateComplete;

      expect(element.folders.some((f) => f.name === 'WinPhotos')).toBe(true);
      expect(eventDetail).not.toBeNull();
      expect(eventDetail?.images).toHaveLength(1);
      expect(eventDetail?.images[0].subfolderName).toBe('2026/Coast');
      expect(eventDetail?.subfolderName).toBe('2026/Coast');
    });

    it('should handle showDirectoryPicker [name, handle] tuples and already-added directories cleanly', async () => {
      const mockPng = new File(['png-bytes'], 'cover.png', { type: 'image/png' });
      const mockHandle = {
        name: 'TuplePhotos',
        kind: 'directory',
        async *entries() {
          yield [
            'cover.png',
            {
              kind: 'file',
              name: 'cover.png',
              getFile: async () => mockPng,
            },
          ];
        },
        [Symbol.asyncIterator]() {
          return this.entries();
        },
      };

      const prevPicker = (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker;
      (window as unknown as { showDirectoryPicker: unknown }).showDirectoryPicker = async () => mockHandle;

      // Pre-populate folder as already added in sidebar
      element.folders = [
        { id: 'f-existing', name: 'TuplePhotos', path: '/local/TuplePhotos', itemCount: 0, expanded: true, subfolders: [] },
      ];
      await element.updateComplete;

      const selectedEvents: Array<Record<string, any>> = [];
      const listener = ((e: CustomEvent) => selectedEvents.push(e.detail)) as EventListener;
      window.addEventListener('folder-selected', listener);

      try {
        const addBtn = element.querySelector('#add-folder-btn') as HTMLButtonElement;
        addBtn.click();
        await new Promise((r) => setTimeout(r, 30));
        await element.updateComplete;

        expect(selectedEvents).toHaveLength(1);
        expect(selectedEvents[0].folderName).toBe('TuplePhotos');
        expect(selectedEvents[0].images).toHaveLength(1);
        expect(selectedEvents[0].images[0].name).toBe('cover.png');
        const updated = element.folders.find((f) => f.id === 'f-existing');
        expect(updated?.itemCount).toBe(1);
      } finally {
        window.removeEventListener('folder-selected', listener);
        if (prevPicker === undefined) {
          delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker;
        } else {
          (window as unknown as { showDirectoryPicker: unknown }).showDirectoryPicker = prevPicker;
        }
      }
    });
  });
});
