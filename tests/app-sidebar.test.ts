import { describe, it, expect, beforeEach } from 'vitest';
import '../src/components/app-sidebar/app-sidebar.ts';
import { AppSidebar } from '../src/components/app-sidebar/app-sidebar.ts';

describe('AppSidebar Component', () => {
  let element: AppSidebar;

  beforeEach(async () => {
    document.body.innerHTML = '';
    element = document.createElement('app-sidebar') as AppSidebar;
    document.body.appendChild(element);
    await element.updateComplete;
  });

  it('should render section header called Folders instead of Subfolders', async () => {
    const textContent = element.textContent || '';
    expect(textContent).toContain('Folders');
    expect(textContent).not.toContain('Subfolders');
  });

  it('should render Add Folder button and NOT render New Folder Name button', async () => {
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

    // The root folder Project has 1 direct file ('readme.md')
    const addedFolder = (element as any).folders.find((f: any) => f.name === 'Project');
    expect(addedFolder).not.toBeUndefined();
    expect(addedFolder.itemCount).toBe(1);

    // Subfolder 'Design' has 0 direct files (its file is in 'Mockups')
    const designSub = addedFolder.subfolders.find((sf: any) => sf.name === 'Design');
    expect(designSub.itemCount).toBe(0);

    // Subfolder 'Mockups' has 1 direct file ('v1.jpg')
    const mockupsSub = designSub.subfolders.find((sf: any) => sf.name === 'Mockups');
    expect(mockupsSub.itemCount).toBe(1);
  });

  it('should display subfolders when folder is expanded', async () => {
    // Abstract is expanded by default in initial state
    expect(element.textContent).toContain('3D Renders');
    expect(element.textContent).toContain('Wallpapers');

    // Animals is collapsed by default; toggle expansion
    const toggleBtn = element.querySelector('#toggle-expand-f-2') as HTMLButtonElement;
    expect(toggleBtn).not.toBeNull();
    toggleBtn.click();
    await element.updateComplete;

    expect(element.textContent).toContain('Wildlife');
    expect(element.textContent).toContain('Pets');
  });

  it('should allow removing an already added folder', async () => {
    expect(element.querySelector('#folder-item-f-1')).not.toBeNull();

    const abstractDeleteBtn = element.querySelector('#delete-folder-f-1') as HTMLButtonElement;
    expect(abstractDeleteBtn).not.toBeNull();

    abstractDeleteBtn.click();
    await element.updateComplete;

    expect(element.querySelector('#folder-item-f-1')).toBeNull();
  });

  it('should allow removing a folder via right-click context menu and restoring via undo', async () => {
    const folderItem = element.querySelector('#folder-item-f-2') as HTMLElement;
    expect(folderItem).not.toBeNull();

    folderItem.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 100 }));
    await element.updateComplete;

    const removeBtn = element.querySelector('#context-menu-remove-btn') as HTMLButtonElement;
    expect(removeBtn).not.toBeNull();

    removeBtn.click();
    await element.updateComplete;

    expect(element.querySelector('#folder-item-f-2')).toBeNull();

    const undoBtn = Array.from(element.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Undo');
    expect(undoBtn).not.toBeUndefined();

    undoBtn?.click();
    await element.updateComplete;

    expect(element.querySelector('#folder-item-f-2')).not.toBeNull();
  });

  it('should not allow deleting subfolders (only top-level folders can be deleted)', async () => {
    const subfolderItem = element.querySelector('#subfolder-item-sf-1-1') as HTMLElement;
    expect(subfolderItem).not.toBeNull();

    // Check that there is no delete button on subfolder
    const deleteSubBtn = element.querySelector('#delete-subfolder-sf-1-1');
    expect(deleteSubBtn).toBeNull();

    // Check context menu for subfolder does not have a remove button
    subfolderItem.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 100 }));
    await element.updateComplete;

    const removeBtn = element.querySelector('#context-menu-remove-btn');
    expect(removeBtn).toBeNull();
  });

  it('should place Quick Views section at the bottom', async () => {
    const sections = Array.from(element.querySelectorAll('aside > div.flex-1 > div'));
    expect(sections.length).toBeGreaterThanOrEqual(4);

    const lastSection = sections[sections.length - 1];
    expect(lastSection.textContent).toContain('Quick Views');
    expect(lastSection.textContent).toContain('All Images');
    expect(lastSection.textContent).toContain('Starred Favorites');
  });

  describe('Folder Persistence Integration in AppSidebar', () => {
    it('should invoke persistFolders when adding a new folder manually', async () => {
      let persistCalled = false;
      (element as any).persistFolders = () => {
        persistCalled = true;
      };

      (element as any).newFolderName = 'Persisted Test Folder';
      (element as any).saveNewFolder();
      await element.updateComplete;

      expect(persistCalled).toBe(true);
      expect(element.textContent).toContain('Persisted Test Folder');
    });

    it('should invoke persistFolders when deleting a folder', async () => {
      let persistCount = 0;
      (element as any).persistFolders = () => {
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
        { id: 'f-persisted-1', name: 'Persisted Gallery', itemCount: 12, expanded: true, subfolders: [] }
      ];

      const originalFetch = window.fetch;
      window.fetch = async (url: RequestInfo | URL) => {
        if (String(url).includes('/api/folders')) {
          return {
            ok: true,
            json: async () => ({ success: true, folders: mockFolders }),
          } as Response;
        }
        return originalFetch(url);
      };

      await (element as any).loadPersistedFolders();
      await element.updateComplete;

      expect(element.textContent).toContain('Persisted Gallery');
      window.fetch = originalFetch;
    });
  });
});
