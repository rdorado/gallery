import { LitElement, html, nothing } from 'lit';
import { customElement, state, property } from 'lit/decorators.js';

export interface SubfolderItem {
  id: string;
  name: string;
  path?: string;
  itemCount?: number;
  expanded?: boolean;
  subfolders?: SubfolderItem[];
}

export interface FolderItem {
  id: string;
  name: string;
  path?: string;
  itemCount: number;
  expanded?: boolean;
  subfolders?: SubfolderItem[];
}

export interface GalleryItemCategory {
  id: string;
  name: string;
  itemCount: number;
  colorClass: string;
}

@customElement('app-sidebar')
export class AppSidebar extends LitElement {
  @state()
  private folders: FolderItem[] = [];

  @state()
  private selectedFolderId: string | null = null;

  @state()
  private selectedSubfolderId: string | null = null;

  @state()
  private selectedGalleryId: string | null = null;

  @state()
  private selectedGalleryName: string | null = null;

  @state()
  private isAddingFolder: boolean = false;

  @state()
  private newFolderName: string = '';

  @state()
  private isAddingGallery: boolean = false;

  @state()
  private newGalleryName: string = '';

  @state()
  private editingGalleryId: string | null = null;

  @state()
  private editingGalleryName: string = '';

  @property({ type: Array })
  public galleries: GalleryItemCategory[] = [
    { id: 'gal-1', name: 'Featured Highlights', itemCount: 6, colorClass: 'text-indigo-400' },
    { id: 'gal-2', name: 'Cyberpunk Collection', itemCount: 4, colorClass: 'text-cyan-400' },
    { id: 'gal-3', name: 'Architectural Gems', itemCount: 8, colorClass: 'text-amber-400' },
    { id: 'gal-4', name: 'Fine Art Portfolio', itemCount: 2, colorClass: 'text-rose-400' },
  ];

  @state()
  private favoriteCount: number = 0;

  @state()
  private activeView: 'all' | 'favorites' | 'folder' | 'gallery' = 'folder';

  protected createRenderRoot() {
    return this;
  }

  private async triggerFolderPicker() {
    // Try modern File System Access API if supported in current browser environment
    if ('showDirectoryPicker' in window && typeof (window as any).showDirectoryPicker === 'function') {
      try {
        const dirHandle = await (window as any).showDirectoryPicker();
        if (dirHandle && dirHandle.name) {
          const { subfolders, directFileCount } = await this.readDirectoryHandleRecursively(dirHandle);
          this.addFolderFromPathOrName(dirHandle.name, `/local/${dirHandle.name}`, subfolders, directFileCount);
          return;
        }
      } catch (err: any) {
        if (err.name === 'AbortError') {
          return;
        }
      }
    }

    // Fallback to directory input element trigger
    const fileInput = this.querySelector('#folder-picker-input') as HTMLInputElement;
    if (fileInput) {
      fileInput.click();
    } else {
      this.toggleAddFolderInput();
    }
  }

  private async readDirectoryHandleRecursively(dirHandle: any): Promise<{ subfolders: SubfolderItem[]; directFileCount: number }> {
    const subfolders: SubfolderItem[] = [];
    let directFileCount = 0;

    try {
      for await (const entry of dirHandle.values()) {
        if (entry.kind === 'directory') {
          const childRes = await this.readDirectoryHandleRecursively(entry);
          subfolders.push({
            id: `sf-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
            name: entry.name,
            itemCount: childRes.directFileCount,
            expanded: true,
            subfolders: childRes.subfolders.length > 0 ? childRes.subfolders : undefined,
          });
        } else if (entry.kind === 'file') {
          directFileCount++;
        }
      }
    } catch (e) {
      console.warn('Error reading directory handle recursively:', e);
    }

    return {
      subfolders,
      directFileCount,
    };
  }

  private async handleFolderSelected(e: Event) {
    const input = e.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      const filesArr = Array.from(input.files);
      const { folderName, subfolders, rootDirectFilesCount } = this.parseFilesToRecursiveSubfolders(filesArr);
      
      const supportedExts = ['.svg', '.jpg', '.jpeg', '.jfif', '.png', '.webp', '.gif', '.avif'];
      const imageFiles = filesArr.filter((file) => {
        const ext = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();
        return supportedExts.includes(ext);
      });

      this.addFolderFromPathOrName(folderName, `/local/${folderName}`, subfolders, rootDirectFilesCount);
      input.value = '';

      if (imageFiles.length > 0) {
        const clientImages: any[] = [];
        const payloadFiles: any[] = [];

        for (const file of imageFiles) {
          const relativePath = (file as any).webkitRelativePath || file.name;
          const parts = relativePath.split('/').filter(Boolean);
          const fName = parts.length > 1 ? parts[0] : folderName;
          const sfName = parts.length > 2 ? parts[1] : '';
          const fileName = parts[parts.length - 1];

          let dataUrl = '';
          try {
            dataUrl = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve((reader.result as string) || '');
              reader.onerror = () => resolve('');
              reader.readAsDataURL(file);
            });
          } catch (err) {
            // ignore error
          }

          if (dataUrl) {
            payloadFiles.push({
              name: fileName,
              data: dataUrl,
              subfolder: sfName,
            });
          }

          let objectUrl = '';
          if (typeof URL !== 'undefined' && URL.createObjectURL) {
            try {
              objectUrl = URL.createObjectURL(file);
            } catch (e) {
              // ignore
            }
          }

          const ext = fileName.substring(fileName.lastIndexOf('.')).toLowerCase();
          const id = `img-${fName}-${sfName}-${fileName}`.replace(/[^a-zA-Z0-9-]/g, '_');

          clientImages.push({
            id,
            name: fileName,
            folderName: fName,
            subfolderName: sfName || undefined,
            src: objectUrl || dataUrl || `/images/${fName}/${sfName ? sfName + '/' : ''}${fileName}`,
            dimensions: ext === '.svg' ? 'Vector SVG' : '1920×1080',
            format: ext.replace('.', '').toUpperCase(),
            isFavorite: false,
          });
        }

        this.dispatchFolderSelectedWithImages(folderName, clientImages);
      }
    }
  }

  private dispatchFolderSelectedWithImages(folderName: string, images: any[]) {
    const selectedFolder = this.folders.find((f) => f.name.toLowerCase() === folderName.toLowerCase());
    const detail = {
      folderId: selectedFolder ? selectedFolder.id : null,
      subfolderId: null,
      activeView: 'folder',
      folderName,
      subfolderName: null,
      folder: selectedFolder || null,
      images,
    };

    const event = new CustomEvent('folder-selected', {
      detail,
      bubbles: true,
      composed: true,
    });

    this.dispatchEvent(event);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(event);
    }
  }

  private parseFilesToRecursiveSubfolders(files: FileList | File[]): { folderName: string; subfolders: SubfolderItem[]; rootDirectFilesCount: number } {
    if (!files || files.length === 0) {
      return { folderName: 'Selected Folder', subfolders: [], rootDirectFilesCount: 0 };
    }

    interface TempNode {
      name: string;
      filesCount: number;
      children: Map<string, TempNode>;
    }

    const rootChildren = new Map<string, TempNode>();
    let rootFolderName = '';
    let rootDirectFilesCount = 0;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const relativePath = (file as any).webkitRelativePath || file.name;
      const parts = relativePath.split('/').filter(Boolean);

      if (parts.length === 0) continue;

      if (!rootFolderName) {
        rootFolderName = parts[0];
      }

      if (parts.length === 1 || parts.length === 2) {
        rootDirectFilesCount++;
      } else if (parts.length > 2) {
        let currentMap = rootChildren;
        for (let j = 1; j < parts.length - 1; j++) {
          const segName = parts[j];
          let node = currentMap.get(segName);
          if (!node) {
            node = { name: segName, filesCount: 0, children: new Map() };
            currentMap.set(segName, node);
          }
          if (j === parts.length - 2) {
            node.filesCount += 1;
          }
          currentMap = node.children;
        }
      }
    }

    function buildSubfolderItems(map: Map<string, TempNode>): SubfolderItem[] {
      return Array.from(map.values()).map((node, idx) => {
        const childSubfolders = buildSubfolderItems(node.children);

        return {
          id: `sf-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 6)}`,
          name: node.name,
          itemCount: node.filesCount,
          expanded: true,
          subfolders: childSubfolders.length > 0 ? childSubfolders : undefined,
        };
      });
    }

    const subfolders = buildSubfolderItems(rootChildren);

    return {
      folderName: rootFolderName || 'Selected Folder',
      subfolders,
      rootDirectFilesCount,
    };
  }

  private addFolderFromPathOrName(name: string, pathStr?: string, customSubfolders?: SubfolderItem[], directItemCount?: number) {
    const trimmed = name.trim();
    if (!trimmed) return;

    const existing = this.folders.find((f) => f.name.toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      this.selectedFolderId = existing.id;
      this.selectedSubfolderId = null;
      this.selectedGalleryId = null;
      this.selectedGalleryName = null;
      this.activeView = 'folder';
      return;
    }

    const defaultSubfolders: SubfolderItem[] = customSubfolders !== undefined
      ? customSubfolders
      : [];

    const folderItemCount = directItemCount !== undefined
      ? directItemCount
      : 0;

    const newFolder: FolderItem = {
      id: `f-${Date.now()}`,
      name: trimmed,
      path: pathStr || `/library/${trimmed.toLowerCase().replace(/\s+/g, '-')}`,
      itemCount: folderItemCount,
      expanded: true,
      subfolders: defaultSubfolders,
    };

    this.folders = [...this.folders, newFolder];
    this.selectedFolderId = newFolder.id;
    this.selectedSubfolderId = null;
    this.selectedGalleryId = null;
    this.selectedGalleryName = null;
    this.activeView = 'folder';
    this.persistFolders();
    this.dispatchSelectionEvent();
  }

  private toggleAddFolderInput() {
    this.isAddingFolder = !this.isAddingFolder;
    this.newFolderName = '';
    if (this.isAddingFolder) {
      setTimeout(() => {
        const input = this.querySelector('#new-folder-input') as HTMLInputElement;
        input?.focus();
      }, 50);
    }
  }

  private handleNewFolderKeyDown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      this.saveNewFolder();
    } else if (e.key === 'Escape') {
      this.isAddingFolder = false;
      this.newFolderName = '';
    }
  }

  private saveNewFolder() {
    const trimmed = this.newFolderName.trim();
    if (!trimmed) {
      this.isAddingFolder = false;
      return;
    }

    this.addFolderFromPathOrName(trimmed);
    this.newFolderName = '';
    this.isAddingFolder = false;
  }

  private toggleAddGalleryInput() {
    this.isAddingGallery = !this.isAddingGallery;
    this.newGalleryName = '';
    if (this.isAddingGallery) {
      setTimeout(() => {
        const input = this.querySelector('#new-gallery-input') as HTMLInputElement;
        input?.focus();
      }, 50);
    }
  }

  private handleNewGalleryKeyDown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      this.saveNewGallery();
    } else if (e.key === 'Escape') {
      this.isAddingGallery = false;
      this.newGalleryName = '';
    }
  }

  private saveNewGallery() {
    const trimmed = this.newGalleryName.trim();
    if (!trimmed) {
      this.isAddingGallery = false;
      return;
    }

    const colors = ['text-indigo-400', 'text-cyan-400', 'text-amber-400', 'text-purple-400', 'text-emerald-400', 'text-rose-400'];
    const chosenColor = colors[this.galleries.length % colors.length];

    const newGallery: GalleryItemCategory = {
      id: `gal-${Date.now()}`,
      name: trimmed,
      itemCount: 0,
      colorClass: chosenColor,
    };

    this.galleries = [...this.galleries, newGallery];
    this.newGalleryName = '';
    this.isAddingGallery = false;

    this.persistGalleries();
    this.showNotification(`Created gallery "${trimmed}"`);

    this.dispatchEvent(
      new CustomEvent('gallery-created', {
        detail: { gallery: newGallery },
        bubbles: true,
        composed: true,
      })
    );
  }

  private startEditingGallery(gallery: GalleryItemCategory, e?: Event) {
    if (e) {
      e.stopPropagation();
    }
    this.editingGalleryId = gallery.id;
    this.editingGalleryName = gallery.name;
    setTimeout(() => {
      const input = this.querySelector(`#edit-gallery-input-${gallery.id}`) as HTMLInputElement;
      if (input) {
        input.focus();
        input.select();
      }
    }, 50);
  }

  private cancelEditingGallery = () => {
    this.editingGalleryId = null;
    this.editingGalleryName = '';
  };

  private handleEditGalleryKeyDown(e: KeyboardEvent, galleryId: string) {
    if (e.key === 'Enter') {
      this.saveEditedGallery(galleryId);
    } else if (e.key === 'Escape') {
      this.cancelEditingGallery();
    }
  }

  private saveEditedGallery(galleryId: string) {
    const trimmed = this.editingGalleryName.trim();
    const target = this.galleries.find((g) => g.id === galleryId);
    if (!target || !trimmed) {
      this.cancelEditingGallery();
      return;
    }

    const oldName = target.name;
    if (oldName !== trimmed) {
      this.galleries = this.galleries.map((g) =>
        g.id === galleryId ? { ...g, name: trimmed } : g
      );
      this.persistGalleries();
      this.showNotification(`Renamed gallery to "${trimmed}"`);

      this.dispatchEvent(
        new CustomEvent('gallery-updated', {
          detail: { galleryId, oldName, newName: trimmed },
          bubbles: true,
          composed: true,
        })
      );
    }

    this.cancelEditingGallery();
  }

  private deleteGallery(id: string, e?: Event) {
    if (e) {
      e.stopPropagation();
    }
    const targetGallery = this.galleries.find((g) => g.id === id);
    if (!targetGallery) return;

    const previousGalleries = [...this.galleries];
    this.galleries = this.galleries.filter((g) => g.id !== id);

    if (this.editingGalleryId === id) {
      this.cancelEditingGallery();
    }

    this.showNotification(`Removed gallery "${targetGallery.name}"`, () => {
      this.galleries = previousGalleries;
      this.persistGalleries();
    });

    this.persistGalleries();

    this.dispatchEvent(
      new CustomEvent('gallery-deleted', {
        detail: { galleryId: id, galleryName: targetGallery.name },
        bubbles: true,
        composed: true,
      })
    );
  }

  private toggleFolderExpand(id: string, e?: Event) {
    if (e) {
      e.stopPropagation();
    }
    this.folders = this.folders.map((f) =>
      f.id === id ? { ...f, expanded: !f.expanded } : f
    );
    this.persistFolders();
  }

  private toggleSubfolderExpand(subfolderId: string, e?: Event) {
    if (e) {
      e.stopPropagation();
    }
    this.folders = this.folders.map((f) => {
      if (f.subfolders) {
        return {
          ...f,
          subfolders: this.toggleSubfolderExpandInTree(f.subfolders, subfolderId),
        };
      }
      return f;
    });
  }

  private toggleSubfolderExpandInTree(list: SubfolderItem[], targetId: string): SubfolderItem[] {
    return list.map((sf) => {
      if (sf.id === targetId) {
        return { ...sf, expanded: !sf.expanded };
      }
      if (sf.subfolders) {
        return { ...sf, subfolders: this.toggleSubfolderExpandInTree(sf.subfolders, targetId) };
      }
      return sf;
    });
  }

  @state()
  private contextMenu: { x: number; y: number; folderId: string; subfolderId?: string; name: string } | null = null;

  @state()
  private notification: { message: string; undoAction?: () => void } | null = null;

  private handleContextMenu(e: MouseEvent, folderId: string) {
    e.preventDefault();
    e.stopPropagation();
    const folder = this.folders.find((f) => f.id === folderId);
    if (!folder) return;

    this.contextMenu = {
      x: e.clientX,
      y: e.clientY,
      folderId,
      name: folder.name,
    };
  }

  private handleSubfolderContextMenu(e: MouseEvent, folderId: string, subfolderId: string) {
    e.preventDefault();
    e.stopPropagation();
    const folder = this.folders.find((f) => f.id === folderId);
    const subfolder = folder ? this.findSubfolderInTree(folder.subfolders || [], subfolderId) : null;
    if (!subfolder) return;

    this.contextMenu = {
      x: e.clientX,
      y: e.clientY,
      folderId,
      subfolderId,
      name: subfolder.name,
    };
  }

  private findSubfolderInTree(list: SubfolderItem[], targetId: string): SubfolderItem | null {
    for (const item of list) {
      if (item.id === targetId) return item;
      if (item.subfolders) {
        const found = this.findSubfolderInTree(item.subfolders, targetId);
        if (found) return found;
      }
    }
    return null;
  }

  private closeContextMenu = () => {
    this.contextMenu = null;
  };

  public galleriesLoadingPromise: Promise<void> | null = null;

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('click', this.closeContextMenu);
    if (typeof window !== 'undefined') {
      window.addEventListener('images-updated', this.handleImagesUpdated as EventListener);
      window.addEventListener('toggle-favorite', this.handleToggleFavoriteEvent as EventListener);
      window.addEventListener('image-galleries-updated', this.handleImageGalleriesUpdated as EventListener);
    }
    this.loadPersistedFolders();
    this.galleriesLoadingPromise = this.loadPersistedGalleries();
    this.loadFavoriteCount();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('click', this.closeContextMenu);
    if (typeof window !== 'undefined') {
      window.removeEventListener('images-updated', this.handleImagesUpdated as EventListener);
      window.removeEventListener('toggle-favorite', this.handleToggleFavoriteEvent as EventListener);
      window.removeEventListener('image-galleries-updated', this.handleImageGalleriesUpdated as EventListener);
    }
  }

  private handleImageGalleriesUpdated = (e: CustomEvent) => {
    if (e.detail) {
      const { addedGalleries = [], removedGalleries = [] } = e.detail;
      if (this.galleries && Array.isArray(this.galleries)) {
        this.galleries = this.galleries.map((g) => {
          let count = g.itemCount || 0;
          if (
            addedGalleries.some(
              (ag: string) => ag.toLowerCase() === g.name.toLowerCase() || ag === g.id
            )
          ) {
            count += 1;
          }
          if (
            removedGalleries.some(
              (rg: string) => rg.toLowerCase() === g.name.toLowerCase() || rg === g.id
            )
          ) {
            count = Math.max(0, count - 1);
          }
          return { ...g, itemCount: count };
        });
        this.requestUpdate();
      }
    }
    this.loadPersistedGalleries();
  };

  private handleToggleFavoriteEvent = () => {
    this.loadFavoriteCount();
  };

  private async loadFavoriteCount() {
    try {
      const origin = typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null' && window.location.origin !== 'about:blank' ? window.location.origin : 'http://localhost:3000';
      const res = await fetch(`${origin}/api/favorites`);
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.favoriteIds)) {
          this.favoriteCount = data.favoriteIds.length;
          this.requestUpdate();
        }
      }
    } catch (err) {}
  }

  private handleImagesUpdated = (e: CustomEvent) => {
    if (e.detail && Array.isArray(e.detail.images)) {
      this.updateFolderCountsFromImages(e.detail.images);
      this.favoriteCount = e.detail.images.filter((i: any) => i.isFavorite).length;
    }
  };

  public updateFolderCountsFromImages(images: any[]) {
    if (!Array.isArray(images)) return;

    this.folders = this.folders.map((folder) => {
      const folderNameLower = folder.name.toLowerCase().trim();

      const folderImages = images.filter((img) => {
        if (!img) return false;
        const imgFolder = (img.folderName || '').toLowerCase().trim();
        return imgFolder === folderNameLower || img.folderId === folder.id;
      });

      let updatedSubfolders: SubfolderItem[] | undefined = undefined;
      if (folder.subfolders && folder.subfolders.length > 0) {
        updatedSubfolders = this.updateSubfolderCountsRecursively(folder.subfolders, folderNameLower, folderImages);
      }

      return {
        ...folder,
        itemCount: folderImages.length,
        subfolders: updatedSubfolders,
      };
    });

    this.persistFolders();
  }

  private updateSubfolderCountsRecursively(
    subfolders: SubfolderItem[],
    folderNameLower: string,
    folderImages: any[]
  ): SubfolderItem[] {
    return subfolders.map((sf) => {
      const sfNameLower = sf.name.toLowerCase().trim();

      const sfImages = folderImages.filter((img) => {
        const imgSub = (img.subfolderName || '').toLowerCase().trim();
        return imgSub === sfNameLower || img.subfolderId === sf.id;
      });

      let childSubfolders: SubfolderItem[] | undefined = undefined;
      if (sf.subfolders && sf.subfolders.length > 0) {
        childSubfolders = this.updateSubfolderCountsRecursively(sf.subfolders, folderNameLower, folderImages);
      }

      return {
        ...sf,
        itemCount: sfImages.length,
        subfolders: childSubfolders,
      };
    });
  }

  private getApiUrl(pathStr: string): string {
    if (typeof window !== 'undefined' && window.location && window.location.origin && window.location.origin !== 'null' && window.location.origin !== 'about:blank') {
      return `${window.location.origin}${pathStr}`;
    }
    return `http://localhost:3000${pathStr}`;
  }

  private dispatchSelectionEvent() {
    const selectedFolder = this.folders.find((f) => f.id === this.selectedFolderId);
    let subfolderName: string | null = null;
    if (this.selectedFolderId && this.selectedSubfolderId && selectedFolder) {
      const sub = this.findSubfolderInTree(selectedFolder.subfolders || [], this.selectedSubfolderId);
      if (sub) subfolderName = sub.name;
    }

    const detail = {
      folderId: this.selectedFolderId,
      subfolderId: this.selectedSubfolderId,
      galleryId: this.selectedGalleryId,
      galleryName: this.selectedGalleryName,
      activeView: this.activeView,
      folderName: selectedFolder ? selectedFolder.name : null,
      subfolderName,
      folder: selectedFolder || null,
    };

    const event = new CustomEvent('folder-selected', {
      detail,
      bubbles: true,
      composed: true,
    });

    this.dispatchEvent(event);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(event);
    }
  }

  private async loadPersistedFolders() {
    try {
      const res = await fetch(this.getApiUrl('/api/folders'));
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.folders) && data.folders.length > 0) {
          this.folders = data.folders;
          if (!this.folders.some((f) => f.id === this.selectedFolderId)) {
            this.selectedFolderId = this.folders[0]?.id || null;
          }
        }
      }

      try {
        const imgRes = await fetch(this.getApiUrl('/api/images'));
        if (imgRes && imgRes.ok) {
          const imgData = await imgRes.json();
          if (imgData.success && Array.isArray(imgData.images)) {
            this.updateFolderCountsFromImages(imgData.images);
          }
        }
      } catch (imgErr) {
        // Ignore image fetch errors during folder loading
      }
    } catch (err) {
      console.warn('Could not load persisted folders from API:', err);
    } finally {
      this.dispatchSelectionEvent();
    }
  }

  private async persistFolders() {
    try {
      await fetch(this.getApiUrl('/api/folders'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folders: this.folders }),
      });
    } catch (err) {
      console.warn('Failed to persist folders to SQLite API:', err);
    }
  }

  private async loadPersistedGalleries() {
    try {
      const res = await fetch(this.getApiUrl('/api/galleries'));
      const contentType = res.headers ? res.headers.get('content-type') : null;
      if (res.ok && (!contentType || contentType.includes('application/json'))) {
        const data = await res.json();
        if (data.success && Array.isArray(data.galleries)) {
          this.galleries = data.galleries;
          this.requestUpdate();
        }
      }
    } catch (err) {
      console.warn('Could not load persisted galleries from API:', err);
    }
  }

  private async persistGalleries() {
    try {
      await fetch(this.getApiUrl('/api/galleries'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ galleries: this.galleries }),
      });
    } catch (err) {
      console.warn('Failed to persist galleries to SQLite API:', err);
    }
  }

  private deleteFolder(id: string, e?: Event) {
    if (e) {
      e.stopPropagation();
    }
    const targetFolder = this.folders.find((f) => f.id === id);
    if (!targetFolder) return;

    const previousFolders = [...this.folders];
    this.folders = this.folders.filter((f) => f.id !== id);

    if (this.selectedFolderId === id) {
      this.selectedFolderId = this.folders.length > 0 ? this.folders[0].id : null;
      this.selectedSubfolderId = null;
    }

    this.showNotification(`Removed folder "${targetFolder.name}"`, () => {
      this.folders = previousFolders;
      this.persistFolders();
    });

    this.persistFolders();

    this.dispatchEvent(
      new CustomEvent('folder-removed', {
        detail: { folderId: id, folderName: targetFolder.name },
        bubbles: true,
        composed: true,
      })
    );
  }

  private deleteSubfolder(folderId: string, subfolderId: string, e?: Event) {
    if (e) {
      e.stopPropagation();
    }
    const parentFolder = this.folders.find((f) => f.id === folderId);
    const subfolder = parentFolder ? this.findSubfolderInTree(parentFolder.subfolders || [], subfolderId) : null;

    const previousFolders = JSON.parse(JSON.stringify(this.folders));

    this.folders = this.folders.map((f) => {
      if (f.id === folderId && f.subfolders) {
        const res = this.removeSubfolderFromTree(f.subfolders, subfolderId);
        return {
          ...f,
          subfolders: res.updated,
          itemCount: res.updated.reduce((sum, sf) => sum + (sf.itemCount || 1), 0),
        };
      }
      return f;
    });

    if (this.selectedSubfolderId === subfolderId) {
      this.selectedSubfolderId = null;
    }

    if (subfolder) {
      this.showNotification(`Removed subfolder "${subfolder.name}"`, () => {
        this.folders = previousFolders;
      });
    }
  }

  private showNotification(message: string, undoAction?: () => void) {
    this.notification = { message, undoAction };
    setTimeout(() => {
      if (this.notification?.message === message) {
        this.notification = null;
      }
    }, 4000);
  }

  private removeSubfolderFromTree(list: SubfolderItem[], targetId: string): { updated: SubfolderItem[]; removed: boolean } {
    let removed = false;
    const updated = list
      .filter((sf) => {
        if (sf.id === targetId) {
          removed = true;
          return false;
        }
        return true;
      })
      .map((sf) => {
        if (sf.subfolders) {
          const res = this.removeSubfolderFromTree(sf.subfolders, targetId);
          if (res.removed) {
            removed = true;
            return {
              ...sf,
              subfolders: res.updated,
              itemCount: res.updated.reduce((sum, item) => sum + (item.itemCount || 1), 0),
            };
          }
        }
        return sf;
      });

    return { updated, removed };
  }

  private selectGallery(id: string) {
    const target = this.galleries.find((g) => g.id === id);
    if (!target) return;

    this.selectedGalleryId = id;
    this.selectedGalleryName = target.name;
    this.selectedFolderId = null;
    this.selectedSubfolderId = null;
    this.activeView = 'gallery';
    this.dispatchSelectionEvent();
  }

  private selectFolder(id: string) {
    this.selectedFolderId = id;
    this.selectedSubfolderId = null;
    this.selectedGalleryId = null;
    this.selectedGalleryName = null;
    this.activeView = 'folder';
    this.dispatchSelectionEvent();
  }

  private selectSubfolder(folderId: string, subfolderId: string, e?: Event) {
    if (e) {
      e.stopPropagation();
    }
    this.selectedFolderId = folderId;
    this.selectedSubfolderId = subfolderId;
    this.selectedGalleryId = null;
    this.selectedGalleryName = null;
    this.activeView = 'folder';
    this.dispatchSelectionEvent();
  }

  private renderSubfolderTree(folderId: string, subfolders: SubfolderItem[], level = 1) {
    if (!subfolders || subfolders.length === 0) return nothing;

    const indentClasses = level === 1
      ? 'ml-4 pl-3 my-0.5 space-y-0.5 border-l border-slate-800 hover:border-slate-700/80 transition-colors'
      : 'ml-3.5 pl-2.5 my-0.5 space-y-0.5 border-l border-slate-800/80 hover:border-slate-700/80 transition-colors';

    return html`
      <div class="${indentClasses}">
        ${subfolders.map((subfolder) => {
          const hasChildren = subfolder.subfolders && subfolder.subfolders.length > 0;
          const isExpanded = subfolder.expanded !== false;
          const isSelected =
            this.selectedFolderId === folderId &&
            this.selectedSubfolderId === subfolder.id &&
            this.activeView === 'folder';

          return html`
            <div>
              <div
                id="subfolder-item-${subfolder.id}"
                @click=${(e: Event) => this.selectSubfolder(folderId, subfolder.id, e)}
                @contextmenu=${(e: MouseEvent) => this.handleSubfolderContextMenu(e, folderId, subfolder.id)}
                class="subfolder-row group w-full flex items-center justify-between px-2 py-1 text-[11px] rounded cursor-pointer transition-all duration-150 ${isSelected
                  ? 'is-selected bg-indigo-600/30 text-indigo-200 font-medium border-l-2 border-indigo-400 -ml-[2px]'
                  : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'}"
              >
                <div class="flex items-center gap-1.5 min-w-0 pr-1">
                  ${hasChildren
                    ? html`
                        <button
                          id="toggle-expand-sub-${subfolder.id}"
                          @click=${(e: Event) => this.toggleSubfolderExpand(subfolder.id, e)}
                          class="p-0.5 text-slate-500 hover:text-slate-200 rounded shrink-0 transition-transform"
                          title="${isExpanded ? 'Collapse' : 'Expand'}"
                        >
                          <svg class="w-2.5 h-2.5 transition-transform ${isExpanded ? 'rotate-90' : ''}" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" />
                          </svg>
                        </button>
                      `
                    : html`
                        <svg class="w-2.5 h-2.5 text-slate-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" />
                        </svg>
                      `}

                  <!-- VS Code Subfolder Icon (Open / Closed) -->
                  ${isExpanded && hasChildren
                    ? html`
                        <svg class="w-3.5 h-3.5 text-amber-500/85 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 19a2 2 0 01-2-2V7a2 2 0 012-2h4l2 2h4a2 2 0 012 2v1M5 19h14a2 2 0 002-2v-5a2 2 0 00-2-2H9a2 2 0 00-2 2v5" />
                        </svg>
                      `
                    : html`
                        <svg class="w-3.5 h-3.5 text-amber-500/85 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                        </svg>
                      `}

                  <span class="truncate">${subfolder.name}</span>
                </div>

                <div class="flex items-center gap-1 shrink-0">
                  ${subfolder.itemCount !== undefined
                    ? html`<span class="text-[9px] text-slate-500 font-mono">${subfolder.itemCount}</span>`
                    : ''}
                </div>
              </div>

              ${hasChildren && isExpanded ? this.renderSubfolderTree(folderId, subfolder.subfolders!, level + 1) : nothing}
            </div>
          `;
        })}
      </div>
    `;
  }

  render() {
    return html`
      <style>
        .folder-row .delete-folder-btn {
          opacity: 0;
          pointer-events: none;
          transition: opacity 150ms ease-in-out;
        }

        .folder-row:hover .delete-folder-btn,
        .folder-row.is-selected .delete-folder-btn {
          opacity: 1 !important;
          pointer-events: auto !important;
        }
      </style>
      <aside class="w-64 border-r border-slate-800 bg-slate-900/95 flex flex-col shrink-0 h-full select-none">
        <!-- Sidebar Header -->
        <div class="p-3 border-b border-slate-800 flex items-center justify-between">
          <span class="text-xs font-semibold text-slate-400 uppercase tracking-wider">Explorer</span>
          <button class="p-1 rounded text-slate-400 hover:bg-slate-800 hover:text-slate-200" title="Collapse Sidebar">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
        </div>

        <!-- Scrollable Navigation Tree -->
        <div class="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-4">

          <!-- Folders Section (VS Code Explorer Style) -->
          <div>
            <input
              type="file"
              id="folder-picker-input"
              class="hidden"
              style="display: none;"
              webkitdirectory
              directory
              @change=${this.handleFolderSelected}
            />
            <div class="flex items-center justify-between px-2 mb-1 group/header">
              <span class="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Folders</span>
              <div class="flex items-center gap-1">
                <button
                  id="add-folder-btn"
                  @click=${this.triggerFolderPicker}
                  class="p-1 rounded text-slate-400 hover:text-indigo-300 hover:bg-slate-800 transition-colors"
                  title="Add Folder"
                >
                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 13h6m-3-3v6m-9 1V7a2 2 0 012-2h6l2 2h6a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
                  </svg>
                </button>
              </div>
            </div>

            <!-- Inline New Folder Creator (Fallback when manual entry triggered) -->
            ${this.isAddingFolder
              ? html`
                  <div class="mb-2 px-1">
                    <div class="flex items-center gap-1.5 p-1.5 rounded-md bg-slate-950 border border-indigo-500/80 shadow-sm">
                      <svg class="w-4 h-4 text-amber-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                      </svg>
                      <input
                        id="new-folder-input"
                        type="text"
                        .value=${this.newFolderName}
                        @input=${(e: Event) => (this.newFolderName = (e.target as HTMLInputElement).value)}
                        @keydown=${this.handleNewFolderKeyDown}
                        placeholder="Folder name..."
                        class="w-full bg-transparent text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                      />
                      <button
                        id="confirm-new-folder-btn"
                        @click=${this.saveNewFolder}
                        class="p-0.5 text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/20 rounded"
                        title="Create Folder"
                      >
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
                        </svg>
                      </button>
                      <button
                        id="cancel-new-folder-btn"
                        @click=${this.toggleAddFolderInput}
                        class="p-0.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/20 rounded"
                        title="Cancel"
                      >
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                  </div>
                `
              : ''}

            <!-- Folders List -->
            <div id="folders-list" class="space-y-0.5">
              ${this.folders.length === 0
                ? html`
                    <div class="px-2.5 py-2 text-xs text-slate-500 italic">No folders added. Click '+' to add one.</div>
                  `
                : this.folders.map((folder) => {
                    const isSelected =
                      this.selectedFolderId === folder.id &&
                      this.selectedSubfolderId === null &&
                      this.activeView === 'folder';

                    return html`
                      <div>
                        <!-- Parent Folder Row -->
                        <div
                          id="folder-item-${folder.id}"
                          @click=${() => this.selectFolder(folder.id)}
                          @contextmenu=${(e: MouseEvent) => this.handleContextMenu(e, folder.id)}
                          class="folder-row group w-full flex items-center justify-between px-2 py-1.5 text-xs rounded-md cursor-pointer transition-all duration-150 ${isSelected
                            ? 'is-selected bg-indigo-600/25 text-indigo-200 font-medium border-l-2 border-indigo-500 pl-1.5'
                            : 'text-slate-300 hover:bg-slate-800/80 hover:text-slate-100'}"
                        >
                          <div class="flex items-center gap-1.5 min-w-0 pr-1">
                            <!-- Expand / Collapse Toggle Caret -->
                            <button
                              id="toggle-expand-${folder.id}"
                              @click=${(e: Event) => this.toggleFolderExpand(folder.id, e)}
                              class="p-0.5 text-slate-500 hover:text-slate-200 rounded shrink-0 transition-transform"
                              title="${folder.expanded ? 'Collapse Folder' : 'Expand Folder'}"
                            >
                              <svg class="w-3 h-3 transition-transform ${folder.expanded ? 'rotate-90' : ''}" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" />
                              </svg>
                            </button>

                            <!-- Open vs Closed VS Code Folder Icon -->
                            ${folder.expanded
                              ? html`
                                  <svg class="w-4 h-4 text-amber-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 19a2 2 0 01-2-2V7a2 2 0 012-2h4l2 2h4a2 2 0 012 2v1M5 19h14a2 2 0 002-2v-5a2 2 0 00-2-2H9a2 2 0 00-2 2v5" />
                                  </svg>
                                `
                              : html`
                                  <svg class="w-4 h-4 text-amber-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                                  </svg>
                                `}
                            <span class="truncate" title="${folder.path || folder.name}">${folder.name}</span>
                          </div>

                          <div class="flex items-center gap-1 shrink-0">
                            <span class="text-[10px] text-slate-500 font-mono">${folder.itemCount}</span>
                            <button
                              id="delete-folder-${folder.id}"
                              @click=${(e: Event) => this.deleteFolder(folder.id, e)}
                              class="delete-folder-btn p-0.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/20 rounded transition-colors"
                              title="Remove Folder"
                            >
                              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                              </svg>
                            </button>
                          </div>
                        </div>

                        <!-- Subfolders Tree (VS Code Style) -->
                        ${folder.expanded && folder.subfolders && folder.subfolders.length > 0
                          ? this.renderSubfolderTree(folder.id, folder.subfolders, 1)
                          : nothing}
                      </div>
                    `;
                  })}
            </div>
          </div>

          <!-- Custom Galleries Section -->
          <div>
            <div class="flex items-center justify-between px-2 mb-1">
              <span class="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Galleries</span>
              <button
                id="add-gallery-btn"
                @click=${this.toggleAddGalleryInput}
                class="text-[10px] text-indigo-400 hover:text-indigo-300 hover:underline flex items-center gap-0.5"
                title="New Gallery"
              >
                <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
                New
              </button>
            </div>

            <!-- Inline New Gallery Creator -->
            ${this.isAddingGallery
              ? html`
                  <div class="mb-2 px-1">
                    <div class="flex items-center gap-1.5 p-1.5 rounded-md bg-slate-950 border border-indigo-500/80 shadow-sm">
                      <svg class="w-4 h-4 text-indigo-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                      </svg>
                      <input
                        id="new-gallery-input"
                        type="text"
                        .value=${this.newGalleryName}
                        @input=${(e: Event) => (this.newGalleryName = (e.target as HTMLInputElement).value)}
                        @keydown=${this.handleNewGalleryKeyDown}
                        placeholder="Gallery name..."
                        class="w-full bg-transparent text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                      />
                      <button
                        id="confirm-new-gallery-btn"
                        @click=${this.saveNewGallery}
                        class="p-0.5 text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/20 rounded"
                        title="Create Gallery"
                      >
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
                        </svg>
                      </button>
                      <button
                        id="cancel-new-gallery-btn"
                        @click=${this.toggleAddGalleryInput}
                        class="p-0.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/20 rounded"
                        title="Cancel"
                      >
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                  </div>
                `
              : ''}

            <div class="space-y-0.5" id="galleries-list">
              ${(this.galleries || []).map((gallery) =>
                this.editingGalleryId === gallery.id
                  ? html`
                      <div class="mb-1 px-1">
                        <div class="flex items-center gap-1.5 p-1 rounded-md bg-slate-950 border border-indigo-500/80 shadow-sm">
                          <svg class="w-4 h-4 ${gallery.colorClass || 'text-indigo-400'} shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                          </svg>
                          <input
                            id="edit-gallery-input-${gallery.id}"
                            type="text"
                            .value=${this.editingGalleryName}
                            @input=${(e: Event) => (this.editingGalleryName = (e.target as HTMLInputElement).value)}
                            @keydown=${(e: KeyboardEvent) => this.handleEditGalleryKeyDown(e, gallery.id)}
                            class="w-full bg-transparent text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                          />
                          <button
                            id="save-edit-gallery-btn-${gallery.id}"
                            @click=${() => this.saveEditedGallery(gallery.id)}
                            class="p-0.5 text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/20 rounded"
                            title="Save Name"
                          >
                            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
                            </svg>
                          </button>
                          <button
                            id="cancel-edit-gallery-btn-${gallery.id}"
                            @click=${this.cancelEditingGallery}
                            class="p-0.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/20 rounded"
                            title="Cancel"
                          >
                            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
                            </svg>
                          </button>
                        </div>
                      </div>
                    `
                  : (() => {
                      const isSelected =
                        this.activeView === 'gallery' &&
                        (this.selectedGalleryId === gallery.id || this.selectedGalleryName === gallery.name);

                      return html`
                        <div
                          id="gallery-item-${gallery.id}"
                          @click=${() => this.selectGallery(gallery.id)}
                          class="gallery-row group relative w-full flex items-center justify-between px-2.5 py-1.5 text-xs rounded-md cursor-pointer transition-all duration-150 ${isSelected
                            ? 'is-selected bg-indigo-600/25 text-indigo-200 font-medium border-l-2 border-indigo-500 pl-2'
                            : 'text-slate-300 hover:bg-slate-800/80 hover:text-slate-100'}"
                        >
                          <div class="flex items-center gap-2 min-w-0 pr-1 flex-1">
                            <svg class="w-4 h-4 ${gallery.colorClass || 'text-indigo-400'} shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                            </svg>
                            <span class="truncate" id="gallery-name-${gallery.id}">${gallery.name}</span>
                          </div>
                          <div class="flex items-center gap-1 shrink-0">
                            <span class="text-[10px] px-1.5 py-0.2 rounded bg-slate-800 text-slate-400 font-mono">${gallery.itemCount}</span>
                            <div class="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                              <button
                                id="edit-gallery-btn-${gallery.id}"
                                @click=${(e: Event) => this.startEditingGallery(gallery, e)}
                                class="p-0.5 text-slate-400 hover:text-indigo-300 hover:bg-slate-700/60 rounded transition-colors"
                                title="Rename Gallery"
                              >
                                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 012.828 0L19.8 4.6a2 2 0 010 2.828l-8.486 8.485M7 17h.01" />
                                </svg>
                              </button>
                              <button
                                id="delete-gallery-btn-${gallery.id}"
                                @click=${(e: Event) => this.deleteGallery(gallery.id, e)}
                                class="p-0.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/20 rounded transition-colors"
                                title="Delete Gallery"
                              >
                                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                </svg>
                              </button>
                            </div>
                          </div>
                        </div>
                      `;
                    })()
              )}
            </div>
          </div>

          <!-- Quick Views Section (at bottom) -->
          <div>
            <div class="text-[10px] font-semibold text-slate-400 uppercase px-2 mb-1 tracking-wider">Quick Views</div>
            <div class="space-y-0.5">
              <button
                @click=${() => {
                  this.activeView = 'all';
                  this.selectedFolderId = null;
                  this.selectedSubfolderId = null;
                  this.dispatchSelectionEvent();
                }}
                class="w-full flex items-center justify-between px-2.5 py-1.5 text-xs rounded-md ${this.activeView === 'all'
                  ? 'bg-indigo-600/20 text-indigo-300 font-medium border border-indigo-500/30'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'} transition-colors"
              >
                <div class="flex items-center gap-2">
                  <svg class="w-4 h-4 text-indigo-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <span>All Images</span>
                </div>
                <span class="text-[10px] px-1.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 font-semibold">12</span>
              </button>

              <button
                @click=${() => {
                  this.activeView = 'favorites';
                  this.selectedFolderId = null;
                  this.selectedSubfolderId = null;
                  this.dispatchSelectionEvent();
                }}
                class="w-full flex items-center justify-between px-2.5 py-1.5 text-xs rounded-md ${this.activeView === 'favorites'
                  ? 'bg-indigo-600/20 text-indigo-300 font-medium border border-indigo-500/30'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'} transition-colors"
              >
                <div class="flex items-center gap-2">
                  <svg class="w-4 h-4 text-rose-500 fill-rose-500/20" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
                  </svg>
                  <span>Starred Favorites</span>
                </div>
                <span class="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-800 text-slate-400">${this.favoriteCount}</span>
              </button>
            </div>
          </div>

        </div>

        <!-- Notification Banner / Toast -->
        ${this.notification
          ? html`
              <div class="m-2 p-2.5 rounded-lg bg-slate-950 border border-slate-800 shadow-lg flex items-center justify-between text-xs text-slate-200 animate-fadeIn">
                <span class="truncate pr-2">${this.notification.message}</span>
                ${this.notification.undoAction
                  ? html`
                      <button
                        @click=${() => {
                          this.notification?.undoAction?.();
                          this.notification = null;
                        }}
                        class="px-2 py-0.5 rounded text-[11px] font-medium bg-indigo-600/30 text-indigo-300 hover:bg-indigo-600/50 transition-colors shrink-0"
                      >
                        Undo
                      </button>
                    `
                  : ''}
              </div>
            `
          : ''}

        <!-- Custom Right-Click Context Menu Popover -->
        ${this.contextMenu
          ? html`
              <div
                class="fixed z-50 w-48 bg-slate-900 border border-slate-700/80 shadow-xl rounded-lg py-1 text-xs text-slate-200 backdrop-blur-md animate-fadeIn"
                style="top: ${Math.min(this.contextMenu.y, window.innerHeight - 140)}px; left: ${Math.min(this.contextMenu.x, window.innerWidth - 200)}px;"
                @click=${(e: Event) => e.stopPropagation()}
              >
                <div class="px-3 py-1.5 border-b border-slate-800 font-semibold text-slate-400 text-[10px] uppercase truncate">
                  ${this.contextMenu.name}
                </div>

                <button
                  @click=${() => {
                    if (this.contextMenu?.subfolderId) {
                      this.selectSubfolder(this.contextMenu.folderId, this.contextMenu.subfolderId);
                    } else if (this.contextMenu?.folderId) {
                      this.selectFolder(this.contextMenu.folderId);
                    }
                    this.closeContextMenu();
                  }}
                  class="w-full text-left px-3 py-1.5 hover:bg-slate-800/80 hover:text-white flex items-center gap-2 transition-colors"
                >
                  <svg class="w-3.5 h-3.5 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                  </svg>
                  <span>Select View</span>
                </button>

                <button
                  @click=${() => {
                    if (this.contextMenu?.subfolderId) {
                      this.toggleSubfolderExpand(this.contextMenu.subfolderId);
                    } else if (this.contextMenu?.folderId) {
                      this.toggleFolderExpand(this.contextMenu.folderId);
                    }
                    this.closeContextMenu();
                  }}
                  class="w-full text-left px-3 py-1.5 hover:bg-slate-800/80 hover:text-white flex items-center gap-2 transition-colors"
                >
                  <svg class="w-3.5 h-3.5 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 8h16M4 16h16" />
                  </svg>
                  <span>Toggle Expand/Collapse</span>
                </button>

                ${!this.contextMenu.subfolderId
                  ? html`
                      <div class="my-1 border-t border-slate-800"></div>

                      <button
                        id="context-menu-remove-btn"
                        @click=${() => {
                          if (this.contextMenu?.folderId) {
                            this.deleteFolder(this.contextMenu.folderId);
                          }
                          this.closeContextMenu();
                        }}
                        class="w-full text-left px-3 py-1.5 hover:bg-rose-500/20 text-rose-400 flex items-center gap-2 transition-colors font-medium"
                      >
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                        <span>Remove Folder</span>
                      </button>
                    `
                  : ''}
              </div>
            `
          : ''}
      </aside>
    `;
  }
}
