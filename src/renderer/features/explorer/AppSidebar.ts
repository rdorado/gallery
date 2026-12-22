import { LitElement, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import type {
  ActiveViewType,
  FolderItem,
  GalleryItemCategory,
  ImageCardItem,
  SubfolderItem,
} from '../../../shared/types/domain.js';
import {
  areFoldersSameLocation,
  findSubfolderByRelativePath,
  findSubfolderWithPath,
  makeStableSubfolderId,
  normalizeSubfolderPath,
} from '../../../shared/utils/pathUtils.js';
import { renderIcon } from '../../components/Icon/Icon.js';
import { isElectronRuntime, platformBridge } from '../../services/bridge.js';
import { galleryStore } from '../../stores/galleryStore.js';
import { libraryStore } from '../../stores/libraryStore.js';
import { StoreController } from '../../stores/storeController.js';
import { uiStore } from '../../stores/uiStore.js';
import styles from './AppSidebar.module.css';

@customElement('app-sidebar')
export class AppSidebar extends LitElement {
  @state() private isAddingFolder = false;
  @state() private newFolderName = '';
  @state() private isAddingGallery = false;
  @state() private newGalleryName = '';
  @state() private editingGalleryId: string | null = null;
  @state() private editingGalleryName = '';
  @state() private contextMenu: {
    x: number;
    y: number;
    folderId: string;
    subfolderId?: string;
    name: string;
  } | null = null;

  @state() private isResizing = false;

  public galleriesLoadingPromise: Promise<void> | null = null;
  private pendingFoldersPersistPromise: Promise<void> | null = null;
  private resizeStartX = 0;
  private resizeStartWidth = 256;

  private uiState = new StoreController(this, uiStore, (s) => ({
    sidebarCollapsed: s.sidebarCollapsed,
    sidebarWidth: s.sidebarWidth,
  }));

  private libraryState = new StoreController(this, libraryStore, (s) => ({
    folders: s.folders,
    allImages: s.allImages,
    activeView: s.activeView,
    selectedFolderId: s.selectedFolderId,
    selectedSubfolderId: s.selectedSubfolderId,
    favoriteCount: s.favoriteCount,
    notification: s.notification,
  }));

  private galleryState = new StoreController(this, galleryStore, (s) => ({
    galleries: s.galleries,
    selectedGalleryId: s.selectedGalleryId,
    selectedGalleryName: s.selectedGalleryName,
  }));

  protected createRenderRoot() {
    return this;
  }

  // Compatibility accessors delegating to Zustand stores
  public get folders(): FolderItem[] {
    return libraryStore.getState().folders;
  }

  public set folders(val: FolderItem[]) {
    libraryStore.getState().setFolders(val);
  }

  @property({ type: Array })
  public get galleries(): GalleryItemCategory[] {
    return galleryStore.getState().galleries;
  }

  public set galleries(val: GalleryItemCategory[]) {
    galleryStore.getState().setGalleries(val);
  }

  public get selectedFolderId(): string | null {
    return libraryStore.getState().selectedFolderId;
  }

  public set selectedFolderId(val: string | null) {
    libraryStore.setState({ selectedFolderId: val });
  }

  public get selectedGalleryId(): string | null {
    return galleryStore.getState().selectedGalleryId;
  }

  public set selectedGalleryId(val: string | null) {
    galleryStore.setState({ selectedGalleryId: val });
  }

  public get selectedGalleryName(): string | null {
    return galleryStore.getState().selectedGalleryName;
  }

  public set selectedGalleryName(val: string | null) {
    galleryStore.setState({ selectedGalleryName: val });
  }

  public get activeView(): ActiveViewType {
    return libraryStore.getState().activeView;
  }

  public set activeView(val: ActiveViewType) {
    libraryStore.setState({ activeView: val });
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('click', this.closeContextMenu);
    window.addEventListener('images-updated', this.handleImagesUpdated as EventListener);
    window.addEventListener('toggle-favorite', this.handleToggleFavoriteEvent as EventListener);
    window.addEventListener('image-galleries-updated', this.handleImageGalleriesUpdated as EventListener);

    void this.loadPersistedFolders();
    this.galleriesLoadingPromise = this.loadPersistedGalleries();
    void libraryStore.getState().loadFavoriteCount();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('click', this.closeContextMenu);
    window.removeEventListener('images-updated', this.handleImagesUpdated as EventListener);
    window.removeEventListener('toggle-favorite', this.handleToggleFavoriteEvent as EventListener);
    window.removeEventListener('image-galleries-updated', this.handleImageGalleriesUpdated as EventListener);
    this.stopResizing();
  }

  private handleResizeStart = (e: MouseEvent) => {
    if (e.button !== 0 || this.uiState.value.sidebarCollapsed) return;
    e.preventDefault();
    this.isResizing = true;
    this.resizeStartX = e.clientX;
    this.resizeStartWidth = this.uiState.value.sidebarWidth;
    window.addEventListener('mousemove', this.handleResizeMove);
    window.addEventListener('mouseup', this.handleResizeEnd);
  };

  private handleResizeMove = (e: MouseEvent) => {
    if (!this.isResizing) return;
    const delta = e.clientX - this.resizeStartX;
    uiStore.getState().setSidebarWidth(this.resizeStartWidth + delta);
  };

  private handleResizeEnd = () => {
    this.stopResizing();
  };

  private stopResizing() {
    if (this.isResizing) {
      this.isResizing = false;
    }
    window.removeEventListener('mousemove', this.handleResizeMove);
    window.removeEventListener('mouseup', this.handleResizeEnd);
  }

  private closeContextMenu = () => {
    this.contextMenu = null;
  };

  private handleImagesUpdated = (e: CustomEvent<{ images?: ImageCardItem[] }>) => {
    if (e.detail?.images) {
      libraryStore.getState().updateFolderCountsFromImages(e.detail.images);
      libraryStore
        .getState()
        .setFavoriteCount(e.detail.images.filter((i) => i.isFavorite).length);
    }
  };

  private handleToggleFavoriteEvent = () => {
    void libraryStore.getState().loadFavoriteCount();
  };

  private handleImageGalleriesUpdated = () => {
    // galleryStore updates counts optimistically and reconciles with the backend
    // only after add/remove relation persistence completes.
  };

  public async loadPersistedFolders() {
    await libraryStore.getState().loadFolders();
    this.dispatchSelectionEvent();
  }

  public async persistFolders() {
    await libraryStore.getState().persistFolders();
  }

  public async loadPersistedGalleries() {
    await galleryStore.getState().loadGalleries();
  }

  public async persistGalleries() {
    await galleryStore.getState().persistGalleries();
  }

  public updateFolderCountsFromImages(images: ImageCardItem[]) {
    libraryStore.getState().updateFolderCountsFromImages(images);
    void this.persistFolders();
  }

  private async triggerFolderPicker() {
    if (isElectronRuntime()) {
      try {
        const imported = await platformBridge.openDirectoryDialog();
        if (imported) {
          galleryStore.getState().selectGallery(null);
          if (imported.folder) {
            libraryStore.getState().upsertFolder(imported.folder, true);
          } else {
            this.addFolderFromPathOrName(
              imported.folderName,
              imported.rootPath,
              imported.subfolders,
              imported.directFileCount,
              true
            );
          }
          libraryStore.getState().mergeImages(imported.images);
          this.dispatchFolderSelectedWithImages(imported.folderName, imported.images);
        }
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to open folder. Check Snap filesystem permissions.';
        libraryStore.getState().showNotification(message);
      }
      return;
    }

    if (
      'showDirectoryPicker' in window &&
      typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
    ) {
      try {
        const picker = (
          window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }
        ).showDirectoryPicker;
        const dirHandle = await picker();
        if (dirHandle?.name) {
          const { subfolders, directFileCount, images, uploadFiles } =
            await this.readDirectoryHandleRecursively(dirHandle, dirHandle.name);
          const folder = this.addFolderFromPathOrName(
            dirHandle.name,
            `/local/${dirHandle.name}`,
            subfolders,
            directFileCount,
            true
          );
          if (images.length > 0) {
            const scoped = folder
              ? images.map((img) => ({ ...img, folderId: folder.id }))
              : images;
            libraryStore.getState().mergeImages(scoped);
            this.dispatchFolderSelectedWithImages(dirHandle.name, scoped);
            void this.uploadPickedFilesToServer(dirHandle.name, folder?.id, uploadFiles);
          } else {
            this.dispatchSelectionEvent();
          }
          return;
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
      }
    }

    const fileInput = this.querySelector('#folder-picker-input') as HTMLInputElement | null;
    if (fileInput) {
      fileInput.click();
    } else {
      this.toggleAddFolderInput();
    }
  }

  private async readDirectoryHandleRecursively(
    dirHandle: FileSystemDirectoryHandle,
    rootFolderName: string,
    subPathParts: string[] = []
  ): Promise<{
    subfolders: SubfolderItem[];
    directFileCount: number;
    images: ImageCardItem[];
    uploadFiles: Array<{ file: File; subfolder?: string }>;
  }> {
    const subfolders: SubfolderItem[] = [];
    const images: ImageCardItem[] = [];
    const uploadFiles: Array<{ file: File; subfolder?: string }> = [];
    let directFileCount = 0;
    const supportedExts = ['.svg', '.jpg', '.jpeg', '.jfif', '.png', '.webp', '.gif', '.avif'];

    try {
      const handleWithValues = dirHandle as unknown as {
        values?: () => AsyncIterable<FileSystemHandle>;
      };
      const iterable =
        typeof handleWithValues.values === 'function'
          ? handleWithValues.values()
          : (dirHandle as unknown as AsyncIterable<FileSystemHandle | [string, FileSystemHandle]>);

      for await (const rawEntry of iterable) {
        // FileSystemDirectoryHandle @@asyncIterator yields [name, handle] tuples in Chrome/Edge
        const entry = Array.isArray(rawEntry) ? rawEntry[1] : rawEntry;
        if (!entry) continue;

        if (entry.kind === 'directory') {
          const nextParts = [...subPathParts, entry.name];
          const childRes = await this.readDirectoryHandleRecursively(
            entry as FileSystemDirectoryHandle,
            rootFolderName,
            nextParts
          );
          subfolders.push({
            id: makeStableSubfolderId(rootFolderName, nextParts),
            name: entry.name,
            path: normalizeSubfolderPath(nextParts.join('/')) || entry.name,
            itemCount: childRes.directFileCount,
            expanded: true,
            subfolders: childRes.subfolders.length > 0 ? childRes.subfolders : undefined,
          });
          images.push(...childRes.images);
          uploadFiles.push(...childRes.uploadFiles);
        } else if (entry.kind === 'file') {
          const idx = entry.name.lastIndexOf('.');
          const ext = idx >= 0 ? entry.name.slice(idx).toLowerCase() : '';
          if (supportedExts.includes(ext)) {
            directFileCount++;
            try {
              const file = await (entry as FileSystemFileHandle).getFile();
              const objectUrl =
                typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(file) : '';
              const sfName = subPathParts.length > 0 ? subPathParts.join('/') : undefined;
              const idParts = sfName
                ? [rootFolderName, sfName, entry.name]
                : [rootFolderName, entry.name];
              const id = `img-${idParts.join('-')}`.replace(/[^a-zA-Z0-9-]/g, '_');
              images.push({
                id,
                name: entry.name,
                folderName: rootFolderName,
                subfolderName: sfName,
                src:
                  objectUrl ||
                  `/images/${rootFolderName}/${sfName ? `${sfName}/` : ''}${entry.name}`,
                dimensions: ext === '.svg' ? 'Vector SVG' : '1920×1080',
                format: ext.replace('.', '').toUpperCase(),
                sizeBytes: file.size,
                isFavorite: false,
              });
              uploadFiles.push({ file, subfolder: sfName });
            } catch {
              // Ignore unreadable file entry
            }
          }
        }
      }
    } catch {
      // Ignore partial read errors
    }

    return { subfolders, directFileCount, images, uploadFiles };
  }

  private async handleFolderSelected(e: Event) {
    const input = e.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    const filesArr = Array.from(input.files);
    input.value = '';

    const { folderName, subfolders, rootDirectFilesCount } =
      this.parseFilesToRecursiveSubfolders(filesArr);

    const supportedExts = ['.svg', '.jpg', '.jpeg', '.jfif', '.png', '.webp', '.gif', '.avif'];
    const imageFiles = filesArr.filter((file) => {
      const idx = file.name.lastIndexOf('.');
      return idx >= 0 && supportedExts.includes(file.name.slice(idx).toLowerCase());
    });

    const folder = this.addFolderFromPathOrName(
      folderName,
      `/local/${folderName}`,
      subfolders,
      rootDirectFilesCount,
      true
    );

    if (imageFiles.length > 0) {
      const clientImages: ImageCardItem[] = [];
      const uploadFiles: Array<{ file: File; subfolder?: string }> = [];

      for (const file of imageFiles) {
        const relativePath =
          (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
        const parts = relativePath.split(/[\/\\]/).filter(Boolean);
        const fName = parts.length > 1 ? parts[0] : folderName;
        const sfName = parts.length > 2 ? parts.slice(1, -1).join('/') : '';
        const fileName = parts[parts.length - 1];

        let objectUrl = '';
        if (typeof URL !== 'undefined' && URL.createObjectURL) {
          try {
            objectUrl = URL.createObjectURL(file);
          } catch {
            // Ignore in test DOM
          }
        }

        const ext = fileName.slice(fileName.lastIndexOf('.')).toLowerCase();
        const idParts = sfName ? [fName, sfName, fileName] : [fName, fileName];
        const id = `img-${idParts.join('-')}`.replace(/[^a-zA-Z0-9-]/g, '_');

        clientImages.push({
          id,
          name: fileName,
          folderId: folder?.id,
          folderName: fName,
          subfolderName: sfName || undefined,
          src: objectUrl || `/images/${fName}/${sfName ? `${sfName}/` : ''}${fileName}`,
          dimensions: ext === '.svg' ? 'Vector SVG' : '1920×1080',
          format: ext.replace('.', '').toUpperCase(),
          sizeBytes: file.size,
          isFavorite: false,
        });
        uploadFiles.push({ file, subfolder: sfName || undefined });
      }

      libraryStore.getState().mergeImages(clientImages);
      this.dispatchFolderSelectedWithImages(folderName, clientImages);
      void this.uploadPickedFilesToServer(folderName, folder?.id, uploadFiles);
    } else {
      this.dispatchSelectionEvent();
    }
  }

  private async readFileAsBase64(file: File): Promise<string | null> {
    try {
      if (typeof file.arrayBuffer === 'function') {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        if (bytes.length === 0) return null;
        let binary = '';
        const chunkSize = 0x8000;
        for (let i = 0; i < bytes.length; i += chunkSize) {
          binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
        }
        return btoa(binary);
      }
      if (typeof FileReader !== 'undefined') {
        return await new Promise<string | null>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(file);
        });
      }
    } catch {
      return null;
    }
    return null;
  }

  private async uploadPickedFilesToServer(
    folderName: string,
    folderId: string | undefined,
    uploadFiles: Array<{ file: File; subfolder?: string }>
  ): Promise<void> {
    if (uploadFiles.length === 0) return;

    try {
      await this.pendingFoldersPersistPromise?.catch(() => {});
      const persistedImages: ImageCardItem[] = [];
      const MAX_BATCH_FILES = 8;
      const MAX_BATCH_BYTES = 8 * 1024 * 1024;

      let currentBatch: Array<{ name: string; subfolder?: string; data: string }> = [];
      let currentBytes = 0;

      const flushBatch = async () => {
        if (currentBatch.length === 0) return;
        const uploaded = await platformBridge.uploadImages({
          folder: folderName,
          folderId,
          files: currentBatch,
        });
        if (Array.isArray(uploaded)) {
          persistedImages.push(...uploaded);
        }
        currentBatch = [];
        currentBytes = 0;
      };

      for (const entry of uploadFiles) {
        const base64Data = await this.readFileAsBase64(entry.file);
        if (!base64Data) continue;

        if (
          currentBatch.length >= MAX_BATCH_FILES ||
          (currentBatch.length > 0 && currentBytes + entry.file.size > MAX_BATCH_BYTES)
        ) {
          await flushBatch();
        }

        currentBatch.push({
          name: entry.file.name,
          subfolder: entry.subfolder,
          data: base64Data,
        });
        currentBytes += entry.file.size;
      }

      await flushBatch();

      if (persistedImages.length > 0) {
        await libraryStore.getState().loadFolders();
        const syncedEvent = new CustomEvent('folder-upload-synced', {
          detail: {
            folderName,
            folderId,
            images: persistedImages,
          },
          bubbles: true,
          composed: true,
        });
        this.dispatchEvent(syncedEvent);
        if (!this.isConnected) {
          window.dispatchEvent(syncedEvent);
        }
      }
    } catch {
      // Keep local blob URLs active when backend is offline or mocked in tests
    }
  }

  private parseFilesToRecursiveSubfolders(files: FileList | File[]): {
    folderName: string;
    subfolders: SubfolderItem[];
    rootDirectFilesCount: number;
  } {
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
      const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const parts = relativePath.split(/[\/\\]/).filter(Boolean);
      if (parts.length === 0) continue;

      if (!rootFolderName) rootFolderName = parts[0];

      if (parts.length <= 2) {
        rootDirectFilesCount++;
      } else {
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

    const buildItems = (map: Map<string, TempNode>, parentParts: string[] = []): SubfolderItem[] =>
      Array.from(map.values()).map((node) => {
        const nextParts = [...parentParts, node.name];
        const childSubs = buildItems(node.children, nextParts);
        return {
          id: makeStableSubfolderId(rootFolderName || 'Selected Folder', nextParts),
          name: node.name,
          path: normalizeSubfolderPath(nextParts.join('/')) || node.name,
          itemCount: node.filesCount,
          expanded: true,
          subfolders: childSubs.length > 0 ? childSubs : undefined,
        };
      });

    return {
      folderName: rootFolderName || 'Selected Folder',
      subfolders: buildItems(rootChildren),
      rootDirectFilesCount,
    };
  }

  private addFolderFromPathOrName(
    name: string,
    pathStr?: string,
    customSubfolders?: SubfolderItem[],
    directItemCount?: number,
    skipDispatch = false
  ): FolderItem | null {
    const trimmed = name.trim();
    if (!trimmed) return null;

    const existing = this.folders.find((f) =>
      areFoldersSameLocation(f, {
        name: trimmed,
        path: pathStr || `/library/${trimmed.toLowerCase().replace(/\s+/g, '-')}`,
      })
    );
    if (existing) {
      const updatedFolder: FolderItem = {
        ...existing,
        path: pathStr || existing.path,
        itemCount:
          typeof directItemCount === 'number' && directItemCount > 0
            ? directItemCount
            : existing.itemCount,
        expanded: true,
        subfolders:
          customSubfolders && customSubfolders.length > 0
            ? customSubfolders
            : existing.subfolders,
      };
      galleryStore.getState().selectGallery(null);
      libraryStore.getState().addFolder(updatedFolder, false);
      this.pendingFoldersPersistPromise = this.persistFolders();
      if (!skipDispatch) {
        this.dispatchSelectionEvent();
      }
      return updatedFolder;
    }

    const newFolder: FolderItem = {
      id: `f-${Date.now()}`,
      name: trimmed,
      path: pathStr || `/library/${trimmed.toLowerCase().replace(/\s+/g, '-')}`,
      itemCount: directItemCount ?? 0,
      expanded: true,
      subfolders: customSubfolders ?? [],
    };

    galleryStore.getState().selectGallery(null);
    libraryStore.getState().addFolder(newFolder, false);
    this.pendingFoldersPersistPromise = this.persistFolders();
    if (!skipDispatch) {
      this.dispatchSelectionEvent();
    }
    return newFolder;
  }

  private findSubfolderByPath(
    subfolders: SubfolderItem[],
    targetPath: string
  ): SubfolderItem | null {
    return findSubfolderByRelativePath(subfolders, targetPath);
  }

  private dispatchFolderSelectedWithImages(folderName: string, images: ImageCardItem[]) {
    const selectedFolderId = libraryStore.getState().selectedFolderId;
    const selectedFolder =
      (selectedFolderId ? this.folders.find((f) => f.id === selectedFolderId) : undefined) ||
      this.folders.find((f) => f.name.toLowerCase() === folderName.toLowerCase());

    const hasDirectImages = images.some((img) => !img.subfolderName);
    const firstSubImage = !hasDirectImages
      ? images.find((img) => Boolean(img.subfolderName))
      : undefined;
    const targetSubfolderName = normalizeSubfolderPath(firstSubImage?.subfolderName);
    const targetSubfolder =
      targetSubfolderName && selectedFolder?.subfolders
        ? this.findSubfolderByPath(selectedFolder.subfolders, targetSubfolderName)
        : null;

    const event = new CustomEvent('folder-selected', {
      detail: {
        folderId: selectedFolder?.id ?? null,
        subfolderId: targetSubfolder?.id ?? null,
        activeView: 'folder',
        folderName,
        subfolderName: targetSubfolderName,
        folder: selectedFolder ?? null,
        images,
      },
      bubbles: true,
      composed: true,
    });
    this.dispatchEvent(event);
    if (!this.isConnected) {
      window.dispatchEvent(event);
    }
  }

  private dispatchSelectionEvent() {
    const lib = libraryStore.getState();
    const gal = galleryStore.getState();
    const selectedFolder = lib.folders.find((f) => f.id === lib.selectedFolderId);
    let subfolderName: string | null = null;
    if (selectedFolder && lib.selectedSubfolderId) {
      const found = findSubfolderWithPath(
        selectedFolder.subfolders || [],
        lib.selectedSubfolderId
      );
      if (found) subfolderName = found.relativePath;
    }

    const event = new CustomEvent('folder-selected', {
      detail: {
        folderId: lib.selectedFolderId,
        subfolderId: lib.selectedSubfolderId,
        galleryId: gal.selectedGalleryId,
        galleryName: gal.selectedGalleryName,
        activeView: lib.activeView,
        folderName: selectedFolder?.name ?? null,
        subfolderName,
        folder: selectedFolder ?? null,
      },
      bubbles: true,
      composed: true,
    });

    this.dispatchEvent(event);
    if (!this.isConnected) {
      window.dispatchEvent(event);
    }
  }

  private toggleAddFolderInput() {
    this.isAddingFolder = !this.isAddingFolder;
    this.newFolderName = '';
    if (this.isAddingFolder) {
      setTimeout(() => {
        (this.querySelector('#new-folder-input') as HTMLInputElement | null)?.focus();
      }, 40);
    }
  }

  private saveNewFolder() {
    const trimmed = this.newFolderName.trim();
    if (trimmed) {
      this.addFolderFromPathOrName(trimmed);
    }
    this.newFolderName = '';
    this.isAddingFolder = false;
  }

  private toggleAddGalleryInput() {
    this.isAddingGallery = !this.isAddingGallery;
    this.newGalleryName = '';
    if (this.isAddingGallery) {
      setTimeout(() => {
        (this.querySelector('#new-gallery-input') as HTMLInputElement | null)?.focus();
      }, 40);
    }
  }

  private saveNewGallery() {
    const created = galleryStore.getState().createGallery(this.newGalleryName);
    this.newGalleryName = '';
    this.isAddingGallery = false;
    if (!created) return;

    void this.persistGalleries();
    this.dispatchEvent(
      new CustomEvent('gallery-created', {
        detail: { gallery: created },
        bubbles: true,
        composed: true,
      })
    );
  }

  private startEditingGallery(gallery: GalleryItemCategory, e?: Event) {
    e?.stopPropagation();
    this.editingGalleryId = gallery.id;
    this.editingGalleryName = gallery.name;
    setTimeout(() => {
      const input = this.querySelector(`#edit-gallery-input-${gallery.id}`) as HTMLInputElement | null;
      input?.focus();
      input?.select();
    }, 40);
  }

  private cancelEditingGallery = () => {
    this.editingGalleryId = null;
    this.editingGalleryName = '';
  };

  private saveEditedGallery(galleryId: string) {
    const target = this.galleries.find((g) => g.id === galleryId);
    const trimmed = this.editingGalleryName.trim();
    if (!target || !trimmed) {
      this.cancelEditingGallery();
      return;
    }

    const oldName = target.name;
    if (oldName !== trimmed) {
      galleryStore.getState().renameGallery(galleryId, trimmed);
      void this.persistGalleries();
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
    e?.stopPropagation();
    const target = this.galleries.find((g) => g.id === id);
    if (!target) return;

    galleryStore.getState().deleteGallery(id);
    if (this.editingGalleryId === id) {
      this.cancelEditingGallery();
    }
    void this.persistGalleries();
    this.dispatchEvent(
      new CustomEvent('gallery-deleted', {
        detail: { galleryId: id, galleryName: target.name },
        bubbles: true,
        composed: true,
      })
    );
  }

  private deleteFolder(id: string, e?: Event) {
    e?.stopPropagation();
    const target = this.folders.find((f) => f.id === id);
    if (!target) return;

    libraryStore.getState().deleteFolder(id);
    void this.persistFolders();
    this.dispatchEvent(
      new CustomEvent('folder-removed', {
        detail: { folderId: id, folderName: target.name },
        bubbles: true,
        composed: true,
      })
    );
  }

  private selectFolder(id: string) {
    const target = this.folders.find((f) => f.id === id);
    galleryStore.getState().selectGallery(null);
    libraryStore.getState().setSelection({
      activeView: 'folder',
      folderId: id,
      subfolderId: null,
      folderName: target?.name ?? null,
      subfolderName: null,
    });
    this.dispatchSelectionEvent();
  }

  private selectSubfolder(folderId: string, subfolderId: string, e?: Event) {
    e?.stopPropagation();
    const parent = this.folders.find((f) => f.id === folderId);
    const found = parent ? findSubfolderWithPath(parent.subfolders || [], subfolderId) : null;

    galleryStore.getState().selectGallery(null);
    libraryStore.getState().setSelection({
      activeView: 'folder',
      folderId,
      subfolderId,
      folderName: parent?.name ?? null,
      subfolderName: found?.relativePath ?? null,
    });
    this.dispatchSelectionEvent();
  }

  private selectGallery(id: string) {
    libraryStore.getState().setSelection({
      activeView: 'gallery',
      folderId: null,
      subfolderId: null,
      folderName: null,
      subfolderName: null,
    });
    galleryStore.getState().selectGallery(id);
    this.dispatchSelectionEvent();
  }

  private selectQuickView(view: 'all' | 'favorites') {
    galleryStore.getState().selectGallery(null);
    libraryStore.getState().setSelection({
      activeView: view,
      folderId: null,
      subfolderId: null,
      folderName: null,
      subfolderName: null,
    });
    this.dispatchSelectionEvent();
  }

  private renderSubfolderTree(folderId: string, subfolders: SubfolderItem[]) {
    if (!subfolders.length) return nothing;
    const lib = this.libraryState.value;

    return html`
      <div class="${styles.subfolderBranch}">
        ${repeat(
          subfolders,
          (subfolder) => subfolder.id,
          (subfolder) => {
            const hasChildren = Boolean(subfolder.subfolders && subfolder.subfolders.length > 0);
            const isExpanded = subfolder.expanded !== false;
            const isSelected =
              lib.selectedFolderId === folderId &&
              lib.selectedSubfolderId === subfolder.id &&
              lib.activeView === 'folder';

            return html`
              <div>
                <div
                  id="subfolder-item-${subfolder.id}"
                  data-subfolder-id="${subfolder.id}"
                  class="subfolder-row ${styles.row} ${styles.subfolderRow} ${isSelected
                    ? `is-selected ${styles.rowSelected}`
                    : ''}"
                  @click=${(e: Event) => this.selectSubfolder(folderId, subfolder.id, e)}
                  @contextmenu=${(e: MouseEvent) => {
                    e.preventDefault();
                    e.stopPropagation();
                    this.contextMenu = {
                      x: e.clientX,
                      y: e.clientY,
                      folderId,
                      subfolderId: subfolder.id,
                      name: subfolder.name,
                    };
                  }}
                >
                  <div class="${styles.rowLeft}">
                    ${hasChildren
                      ? html`
                          <button
                            id="toggle-expand-sub-${subfolder.id}"
                            class="${styles.caretBtn} ${isExpanded ? styles.caretExpanded : ''}"
                            title="${isExpanded ? 'Collapse' : 'Expand'}"
                            @click=${(e: Event) => {
                              e.stopPropagation();
                              libraryStore.getState().toggleSubfolderExpand(subfolder.id);
                            }}
                          >
                            ${renderIcon('chevron-right', '', 11)}
                          </button>
                        `
                      : html`<span class="${styles.caretSpacer}" aria-hidden="true"></span>`}
                    <span class="${styles.folderIcon}">
                      ${renderIcon(isExpanded && hasChildren ? 'folder-open' : 'folder', '', 13)}
                    </span>
                    <span class="${styles.truncateText}">${subfolder.name}</span>
                  </div>

                  <div class="${styles.rowRight}">
                    ${subfolder.itemCount !== undefined
                      ? html`<span class="${styles.countMono}">${subfolder.itemCount}</span>`
                      : nothing}
                  </div>
                </div>
                ${hasChildren && isExpanded
                  ? this.renderSubfolderTree(folderId, subfolder.subfolders!)
                  : nothing}
              </div>
            `;
          }
        )}
      </div>
    `;
  }

  render() {
    const { sidebarCollapsed, sidebarWidth } = this.uiState.value;
    const lib = this.libraryState.value;
    const gal = this.galleryState.value;

    return html`
      <aside
        id="explorer-sidebar"
        class="${styles.sidebar} ${sidebarCollapsed ? styles.sidebarCollapsed : ''} ${this.isResizing
          ? styles.sidebarResizing
          : ''}"
        style="${sidebarCollapsed ? '' : `width: ${sidebarWidth}px;`}"
      >
        <div class="${styles.header}">
          ${sidebarCollapsed ? nothing : html`<span class="${styles.headerTitle}">Explorer</span>`}
          <button
            id="collapse-sidebar-btn"
            class="${styles.collapseBtn}"
            title="${sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}"
            @click=${() => uiStore.getState().toggleSidebar()}
          >
            ${renderIcon(sidebarCollapsed ? 'chevron-right' : 'chevron-left', '', 14)}
          </button>
        </div>

        <div class="${styles.scrollArea} custom-scrollbar ${sidebarCollapsed ? 'is-hidden' : ''}">
          <!-- Quick Views Section -->
          <div>
            <div class="${styles.sectionHeader}">
              <span class="${styles.sectionTitle}">Quick Views</span>
            </div>
            <div class="${styles.list}">
              <button
                class="${styles.quickViewBtn} ${lib.activeView === 'all'
                  ? styles.quickViewActive
                  : ''}"
                @click=${() => this.selectQuickView('all')}
              >
                <span class="${styles.rowLeft}">
                  ${renderIcon('image', '', 14)}
                  <span>All Images</span>
                </span>
                <span class="${styles.quickViewBadge}">
                  ${Math.max(
                    lib.allImages.length,
                    lib.folders.reduce((sum, f) => sum + (f.itemCount || 0), 0)
                  )}
                </span>
              </button>

              <button
                class="${styles.quickViewBtn} ${lib.activeView === 'favorites'
                  ? styles.quickViewActive
                  : ''}"
                @click=${() => this.selectQuickView('favorites')}
              >
                <span class="${styles.rowLeft}">
                  ${renderIcon('heart', '', 14)}
                  <span>Starred Favorites</span>
                </span>
                <span class="${styles.quickViewBadge}">${lib.favoriteCount}</span>
              </button>
            </div>
          </div>

          <!-- Folders Section -->
          <div>
            <input
              type="file"
              id="folder-picker-input"
              class="is-hidden"
              webkitdirectory
              directory
              @change=${this.handleFolderSelected}
            />
            <div class="${styles.sectionHeader}">
              <span class="${styles.sectionTitle}">Folders</span>
              <button
                id="add-folder-btn"
                class="${styles.iconActionBtn}"
                title="Add Folder"
                @click=${this.triggerFolderPicker}
              >
                ${renderIcon('folder-plus', '', 14)}
              </button>
            </div>

            ${this.isAddingFolder
              ? html`
                  <div class="${styles.inlineFormWrap}">
                    <div class="${styles.inlineForm}">
                      <span class="${styles.folderIcon}">${renderIcon('folder', '', 14)}</span>
                      <input
                        id="new-folder-input"
                        type="text"
                        class="${styles.inlineInput}"
                        placeholder="Folder name..."
                        .value=${this.newFolderName}
                        @input=${(e: Event) =>
                          (this.newFolderName = (e.target as HTMLInputElement).value)}
                        @keydown=${(e: KeyboardEvent) => {
                          if (e.key === 'Enter') this.saveNewFolder();
                          else if (e.key === 'Escape') {
                            this.isAddingFolder = false;
                            this.newFolderName = '';
                          }
                        }}
                      />
                      <button
                        id="confirm-new-folder-btn"
                        class="${styles.confirmBtn}"
                        title="Create Folder"
                        @click=${this.saveNewFolder}
                      >
                        ${renderIcon('check', '', 13)}
                      </button>
                      <button
                        id="cancel-new-folder-btn"
                        class="${styles.cancelBtn}"
                        title="Cancel"
                        @click=${this.toggleAddFolderInput}
                      >
                        ${renderIcon('close', '', 13)}
                      </button>
                    </div>
                  </div>
                `
              : nothing}

            <div id="folders-list" class="${styles.list}">
              ${lib.folders.length === 0
                ? html`<div class="${styles.emptyHint}">
                    No folders added. Click '+' to add one.
                  </div>`
                : repeat(
                    lib.folders,
                    (folder) => folder.id,
                    (folder) => {
                      const hasSubfolders = Boolean(folder.subfolders && folder.subfolders.length > 0);
                      const isSelected =
                        lib.selectedFolderId === folder.id &&
                        lib.selectedSubfolderId === null &&
                        lib.activeView === 'folder';

                      return html`
                        <div>
                          <div
                            id="folder-item-${folder.id}"
                            data-folder-id="${folder.id}"
                            class="folder-row ${styles.row} ${isSelected
                              ? `is-selected ${styles.rowSelected}`
                              : ''}"
                            @click=${() => this.selectFolder(folder.id)}
                            @contextmenu=${(e: MouseEvent) => {
                              e.preventDefault();
                              e.stopPropagation();
                              this.contextMenu = {
                                x: e.clientX,
                                y: e.clientY,
                                folderId: folder.id,
                                name: folder.name,
                              };
                            }}
                          >
                            <div class="${styles.rowLeft}">
                              ${hasSubfolders
                                ? html`
                                    <button
                                      id="toggle-expand-${folder.id}"
                                      class="${styles.caretBtn} ${folder.expanded ? styles.caretExpanded : ''}"
                                      title="${folder.expanded ? 'Collapse Folder' : 'Expand Folder'}"
                                      @click=${(e: Event) => {
                                        e.stopPropagation();
                                        libraryStore.getState().toggleFolderExpand(folder.id);
                                      }}
                                    >
                                      ${renderIcon('chevron-right', '', 12)}
                                    </button>
                                  `
                                : html`<span class="${styles.caretSpacer}" aria-hidden="true"></span>`}
                              <span class="${styles.folderIcon}">
                                ${renderIcon(hasSubfolders && folder.expanded ? 'folder-open' : 'folder', '', 14)}
                              </span>
                              <span class="${styles.truncateText}" title="${folder.path || folder.name}">
                                ${folder.name}
                              </span>
                            </div>

                            <div class="${styles.rowRight}">
                              <span class="${styles.countMono}">${folder.itemCount}</span>
                              <div class="${styles.rowHoverActions}">
                                <button
                                  id="delete-folder-${folder.id}"
                                  class="delete-folder-btn ${styles.rowActionBtn} ${styles.rowDeleteBtn}"
                                  title="Remove Folder"
                                  @click=${(e: Event) => this.deleteFolder(folder.id, e)}
                                >
                                  ${renderIcon('trash', '', 13)}
                                </button>
                              </div>
                            </div>
                          </div>

                          ${folder.expanded && folder.subfolders && folder.subfolders.length > 0
                            ? this.renderSubfolderTree(folder.id, folder.subfolders)
                            : nothing}
                        </div>
                      `;
                    }
                  )}
            </div>
          </div>

          <!-- Galleries Section -->
          <div>
            <div class="${styles.sectionHeader}">
              <span class="${styles.sectionTitle}">Galleries</span>
              <button
                id="add-gallery-btn"
                class="${styles.textActionBtn}"
                title="New Gallery"
                @click=${this.toggleAddGalleryInput}
              >
                ${renderIcon('plus', '', 12)}
                <span>New</span>
              </button>
            </div>

            ${this.isAddingGallery
              ? html`
                  <div class="${styles.inlineFormWrap}">
                    <div class="${styles.inlineForm}">
                      <span class="${styles.galleryIcon}" data-color="text-indigo-400">
                        ${renderIcon('layers', '', 14)}
                      </span>
                      <input
                        id="new-gallery-input"
                        type="text"
                        class="${styles.inlineInput}"
                        placeholder="Gallery name..."
                        .value=${this.newGalleryName}
                        @input=${(e: Event) =>
                          (this.newGalleryName = (e.target as HTMLInputElement).value)}
                        @keydown=${(e: KeyboardEvent) => {
                          if (e.key === 'Enter') this.saveNewGallery();
                          else if (e.key === 'Escape') {
                            this.isAddingGallery = false;
                            this.newGalleryName = '';
                          }
                        }}
                      />
                      <button
                        id="confirm-new-gallery-btn"
                        class="${styles.confirmBtn}"
                        title="Create Gallery"
                        @click=${this.saveNewGallery}
                      >
                        ${renderIcon('check', '', 13)}
                      </button>
                      <button
                        id="cancel-new-gallery-btn"
                        class="${styles.cancelBtn}"
                        title="Cancel"
                        @click=${this.toggleAddGalleryInput}
                      >
                        ${renderIcon('close', '', 13)}
                      </button>
                    </div>
                  </div>
                `
              : nothing}

            <div id="galleries-list" class="${styles.list}">
              ${gal.galleries.map((gallery) =>
                this.editingGalleryId === gallery.id
                  ? html`
                      <div class="${styles.inlineFormWrap}">
                        <div class="${styles.inlineForm}">
                          <span
                            class="${styles.galleryIcon}"
                            data-color="${gallery.colorClass || 'text-indigo-400'}"
                          >
                            ${renderIcon('layers', '', 14)}
                          </span>
                          <input
                            id="edit-gallery-input-${gallery.id}"
                            type="text"
                            class="${styles.inlineInput}"
                            .value=${this.editingGalleryName}
                            @input=${(e: Event) =>
                              (this.editingGalleryName = (e.target as HTMLInputElement).value)}
                            @keydown=${(e: KeyboardEvent) => {
                              if (e.key === 'Enter') this.saveEditedGallery(gallery.id);
                              else if (e.key === 'Escape') this.cancelEditingGallery();
                            }}
                          />
                          <button
                            id="save-edit-gallery-btn-${gallery.id}"
                            class="${styles.confirmBtn}"
                            title="Save Name"
                            @click=${() => this.saveEditedGallery(gallery.id)}
                          >
                            ${renderIcon('check', '', 13)}
                          </button>
                          <button
                            id="cancel-edit-gallery-btn-${gallery.id}"
                            class="${styles.cancelBtn}"
                            title="Cancel"
                            @click=${this.cancelEditingGallery}
                          >
                            ${renderIcon('close', '', 13)}
                          </button>
                        </div>
                      </div>
                    `
                  : (() => {
                      const isSelected =
                        lib.activeView === 'gallery' &&
                        (gal.selectedGalleryId === gallery.id ||
                          gal.selectedGalleryName === gallery.name);

                      return html`
                        <div
                          id="gallery-item-${gallery.id}"
                          class="gallery-row ${styles.row} ${isSelected
                            ? `is-selected ${styles.rowSelected}`
                            : ''}"
                          @click=${() => this.selectGallery(gallery.id)}
                        >
                          <div class="${styles.rowLeft}">
                            <span
                              class="${styles.galleryIcon}"
                              data-color="${gallery.colorClass || 'text-indigo-400'}"
                            >
                              ${renderIcon('layers', '', 14)}
                            </span>
                            <span id="gallery-name-${gallery.id}" class="${styles.truncateText}">
                              ${gallery.name}
                            </span>
                          </div>
                          <div class="${styles.rowRight}">
                            <span class="${styles.galleryCountBadge}">${gallery.itemCount}</span>
                            <div class="${styles.rowHoverActions}">
                              <button
                                id="edit-gallery-btn-${gallery.id}"
                                class="${styles.rowActionBtn}"
                                title="Rename Gallery"
                                @click=${(e: Event) => this.startEditingGallery(gallery, e)}
                              >
                                ${renderIcon('edit', '', 13)}
                              </button>
                              <button
                                id="delete-gallery-btn-${gallery.id}"
                                class="${styles.rowActionBtn} ${styles.rowDeleteBtn}"
                                title="Delete Gallery"
                                @click=${(e: Event) => this.deleteGallery(gallery.id, e)}
                              >
                                ${renderIcon('trash', '', 13)}
                              </button>
                            </div>
                          </div>
                        </div>
                      `;
                    })()
              )}
            </div>
          </div>
        </div>

        ${sidebarCollapsed
          ? nothing
          : html`
              <div
                id="sidebar-resize-handle"
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize Explorer"
                class="${styles.resizeHandle} ${this.isResizing ? styles.resizeHandleActive : ''}"
                @mousedown=${this.handleResizeStart}
              ></div>
            `}

        ${lib.notification
          ? html`
              <div class="${styles.notification}">
                <span class="${styles.truncateText}">${lib.notification.message}</span>
                ${lib.notification.undoAction
                  ? html`
                      <button
                        class="${styles.undoBtn}"
                        @click=${() => {
                          lib.notification?.undoAction?.();
                          libraryStore.getState().clearNotification();
                        }}
                      >
                        Undo
                      </button>
                    `
                  : nothing}
              </div>
            `
          : nothing}

        ${this.contextMenu
          ? html`
              <div
                class="${styles.contextMenu}"
                style="top: ${Math.min(this.contextMenu.y, window.innerHeight - 140)}px; left: ${Math.min(this.contextMenu.x, window.innerWidth - 200)}px;"
                @click=${(e: Event) => e.stopPropagation()}
              >
                <div class="${styles.contextHeader}">${this.contextMenu.name}</div>

                <button
                  class="${styles.contextItem}"
                  @click=${() => {
                    if (this.contextMenu?.subfolderId) {
                      this.selectSubfolder(this.contextMenu.folderId, this.contextMenu.subfolderId);
                    } else if (this.contextMenu?.folderId) {
                      this.selectFolder(this.contextMenu.folderId);
                    }
                    this.closeContextMenu();
                  }}
                >
                  ${renderIcon('eye', '', 14)}
                  <span>Select View</span>
                </button>

                <button
                  class="${styles.contextItem}"
                  @click=${() => {
                    if (this.contextMenu?.subfolderId) {
                      libraryStore.getState().toggleSubfolderExpand(this.contextMenu.subfolderId);
                    } else if (this.contextMenu?.folderId) {
                      libraryStore.getState().toggleFolderExpand(this.contextMenu.folderId);
                    }
                    this.closeContextMenu();
                  }}
                >
                  ${renderIcon('menu', '', 14)}
                  <span>Toggle Expand/Collapse</span>
                </button>

                ${!this.contextMenu.subfolderId
                  ? html`
                      <div class="${styles.contextDivider}"></div>
                      <button
                        id="context-menu-remove-btn"
                        class="${styles.contextItem} ${styles.contextDanger}"
                        @click=${() => {
                          if (this.contextMenu?.folderId) {
                            this.deleteFolder(this.contextMenu.folderId);
                          }
                          this.closeContextMenu();
                        }}
                      >
                        ${renderIcon('trash', '', 14)}
                        <span>Remove Folder</span>
                      </button>
                    `
                  : nothing}
              </div>
            `
          : nothing}
      </aside>
    `;
  }
}
