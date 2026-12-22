import { LitElement, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import type {
  ImageCardItem,
  PaginatedImagesQuery,
  SortOption,
  TaskPriority,
  ThumbnailRequestItem,
  ViewMode,
} from '../../../shared/types/domain.js';
import { renderIcon } from '../../components/Icon/Icon.js';
import '../../components/FileOpsDialog/FileOpsDialog.js';
import type { ActiveFileOpsDialog } from '../../components/FileOpsDialog/FileOpsDialog.js';
import {
  platformBridge,
  resolveImageSrc,
  resolveThumbnailSrc,
} from '../../services/bridge.js';
import { selectFilteredImages } from '../../services/imageSelector.js';
import {
  DEFAULT_RENDERER_THUMB_CACHE_MAX_ENTRIES,
  thumbnailMemoryCache,
} from '../../services/thumbnailMemoryCache.js';
import { normalizeSubfolderPath } from '../../../shared/utils/pathUtils.js';
import { galleryStore } from '../../stores/galleryStore.js';
import { inspectorStore } from '../../stores/inspectorStore.js';
import { libraryStore } from '../../stores/libraryStore.js';
import { selectionStore } from '../../stores/selectionStore.js';
import { StoreController } from '../../stores/storeController.js';
import { uiStore } from '../../stores/uiStore.js';
import {
  INITIAL_FALLBACK_WINDOW,
  LIST_ROW_HEIGHT_PX,
  LIST_ROW_STEP_PX,
  PRELOAD_EXTRA_ITEMS,
  computeGridWindow as computePureGridWindow,
  computeListWindow as computePureListWindow,
  findDuplicateIds,
  getEffectiveGridColumns as getPureEffectiveGridColumns,
  measureInnerContentBox,
  validateVirtualWindowInvariants,
  type ScrollDirection,
  type VirtualWindow,
} from './gridVirtualizer.js';
import styles from './ImageGrid.module.css';

const PAGE_SIZE = 120;
const SCROLL_DIRECTION_HYSTERESIS_PX = 4;
const MAX_PRELOAD_CANDIDATES = Math.floor(DEFAULT_RENDERER_THUMB_CACHE_MAX_ENTRIES * 0.4);

export interface GridDiagnosticsSnapshot {
  layoutMode: ViewMode;
  dbTotalCount: number;
  loadedCount: number;
  displayedCount: number;
  renderedCount: number;
  colCount: number;
  rowHeightPx: number;
  cardHeightPx: number;
  totalRows: number;
  totalContentHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  scrollTop: number;
  maxScrollTop: number;
  scrollDirection: ScrollDirection;
  startIndex: number;
  endIndex: number;
  preloadStartIndex: number;
  preloadEndIndex: number;
  topSpacerPx: number;
  bottomSpacerPx: number;
  duplicateIdCount: number;
  invariantsValid: boolean;
  invariantErrors: string[];
  hasMore: boolean;
  isLoadingPage: boolean;
  nextOffset: number;
  cacheStats: ReturnType<typeof thumbnailMemoryCache.getStats>;
}

@customElement('image-grid')
export class ImageGrid extends LitElement {
  @state() private viewportScrollTop = 0;
  @state() private viewportHeight = 0;
  @state() private containerWidth = 0;
  @state() private dialogState: ActiveFileOpsDialog = null;

  private pendingCopyContext: {
    items: ImageCardItem[];
    destinationDir: string;
    conflicts: Array<{
      id: string;
      name: string;
      sourcePath: string;
      destinationPath: string;
      sourceSizeBytes: number;
      destinationSizeBytes: number;
    }>;
    decisions: Record<string, 'skip' | 'replace' | 'keep-both' | 'cancel'>;
    copiedCount: number;
    skippedCount: number;
    failedCount: number;
  } | null = null;
  private pendingDeleteItems: ImageCardItem[] = [];
  private lastDisplayedImages: ImageCardItem[] = [];

  private scrollContainer: HTMLElement | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private unsubSyncEvents: (() => void) | null = null;
  private filterQueryTimer: ReturnType<typeof setTimeout> | null = null;
  private thumbScheduleTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingThumbBatch: { requests: ThumbnailRequestItem[]; epoch: number } | null = null;
  private scrollRafId: number | null = null;
  private scrollDirection: ScrollDirection = 'idle';
  private lastScrollTop = 0;
  private pendingReconcileTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingReconcileAttempts = 0;
  private lastRequestedThumbKey = '';
  private lastQuerySignature = '';
  private nextOffset = 0;
  private manualOverride = false;
  private clientObjectUrlFolders = new Set<string>();
  private failedThumbnailIds = new Set<string>();
  private lastVirtualWindow: VirtualWindow | null = null;
  private lastDuplicateIds: string[] = [];
  private lastInvariantErrors: string[] = [];

  private uiState = new StoreController(this, uiStore, (s) => ({
    layoutMode: s.layoutMode,
    sortOption: s.sortOption,
    searchQuery: s.searchQuery,
    tagFilters: s.tagFilters,
    tagInputFilter: s.tagInputFilter,
    gridColumns: s.gridColumns,
    gridOverlaySettings: s.gridOverlaySettings,
  }));

  private libraryState = new StoreController(this, libraryStore, (s) => ({
    allImages: s.allImages,
    totalCount: s.totalCount,
    hasMore: s.hasMore,
    isLoadingPage: s.isLoadingPage,
    navigationEpoch: s.navigationEpoch,
    activeView: s.activeView,
    selectedFolderId: s.selectedFolderId,
    selectedFolderName: s.selectedFolderName,
    selectedSubfolderName: s.selectedSubfolderName,
  }));

  private galleryState = new StoreController(this, galleryStore, (s) => ({
    selectedGalleryId: s.selectedGalleryId,
    selectedGalleryName: s.selectedGalleryName,
    galleryRelations: s.galleryRelations,
    tagRelations: s.tagRelations,
    imageTagsMap: s.imageTagsMap,
  }));

  private inspectorState = new StoreController(this, inspectorStore, (s) => ({
    selectedImageId: s.selectedImage?.id ?? null,
  }));

  private selectionState = new StoreController(this, selectionStore, (s) => ({
    selectedIds: s.selectedIds,
  }));

  protected createRenderRoot() {
    return this;
  }

  public get allImages(): ImageCardItem[] {
    return libraryStore.getState().allImages;
  }

  public set allImages(images: ImageCardItem[]) {
    this.manualOverride = true;
    libraryStore.getState().setAllImages(images);
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('folder-selected', this.handleFolderSelected as EventListener);
    window.addEventListener('folder-upload-synced', this.handleFolderUploadSynced as EventListener);
    window.addEventListener('toggle-favorite', this.handleToggleFavoriteEvent as EventListener);
    window.addEventListener(
      'image-galleries-updated',
      this.handleImageGalleriesUpdated as EventListener
    );
    window.addEventListener('layout-mode-changed', this.handleLayoutModeChanged as EventListener);
    window.addEventListener('search-query-changed', this.handleSearchQueryChanged as EventListener);
    window.addEventListener('tag-filter-changed', this.handleTagFilterChanged as EventListener);
    window.addEventListener('image-tags-updated', this.handleImageTagsUpdated);
    window.addEventListener('keydown', this.handleGridKeyDown);

    this.unsubSyncEvents = platformBridge.onSyncEvent((event) => {
      if (event.type === 'permission-denied' && event.errorMessage) {
        libraryStore.getState().showNotification(event.errorMessage);
        return;
      }
      if (event.type === 'thumbnail-ready' && event.imageId) {
        this.failedThumbnailIds.delete(event.imageId);
      }
      const hadImageBeforeDelete =
        event.type === 'file-deleted' &&
        Boolean(event.imageId) &&
        libraryStore.getState().allImages.some((i) => i.id === event.imageId);
      libraryStore.getState().applySyncEvent(event);
      if (hadImageBeforeDelete && this.nextOffset > 0) {
        // Keep pagination offset aligned when a loaded row is deleted from the active view
        this.nextOffset = Math.max(0, this.nextOffset - 1);
      }
      if (event.type === 'file-deleted' && event.imageId) {
        selectionStore.getState().removeIds([event.imageId]);
      }
      if (
        (event.type === 'file-modified' || event.type === 'file-renamed') &&
        event.image &&
        inspectorStore.getState().selectedImage?.id === (event.oldImageId || event.image.id)
      ) {
        inspectorStore.getState().selectImage(event.image, false);
      }
      if (
        event.type === 'file-deleted' &&
        event.imageId &&
        inspectorStore.getState().selectedImage?.id === event.imageId
      ) {
        inspectorStore.getState().resetInspector();
      }
    });

    void this.fetchQueryPage(true);
    void galleryStore.getState().loadGalleryRelations();
    void galleryStore.getState().loadAllTags();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('folder-selected', this.handleFolderSelected as EventListener);
    window.removeEventListener('folder-upload-synced', this.handleFolderUploadSynced as EventListener);
    window.removeEventListener('toggle-favorite', this.handleToggleFavoriteEvent as EventListener);
    window.removeEventListener(
      'image-galleries-updated',
      this.handleImageGalleriesUpdated as EventListener
    );
    window.removeEventListener(
      'layout-mode-changed',
      this.handleLayoutModeChanged as EventListener
    );
    window.removeEventListener(
      'search-query-changed',
      this.handleSearchQueryChanged as EventListener
    );
    window.removeEventListener('tag-filter-changed', this.handleTagFilterChanged as EventListener);
    window.removeEventListener('image-tags-updated', this.handleImageTagsUpdated);
    window.removeEventListener('keydown', this.handleGridKeyDown);

    this.unsubSyncEvents?.();
    this.unsubSyncEvents = null;

    if (this.filterQueryTimer) clearTimeout(this.filterQueryTimer);
    if (this.thumbScheduleTimer) clearTimeout(this.thumbScheduleTimer);
    if (this.pendingReconcileTimer) clearTimeout(this.pendingReconcileTimer);
    if (this.scrollRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.scrollRafId);
      this.scrollRafId = null;
    }
    this.pendingThumbBatch = null;
    if (this.scrollContainer) {
      this.scrollContainer.removeEventListener('scroll', this.handleScroll);
      this.scrollContainer = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }

  private computeFilterSignature(): string {
    const ui = uiStore.getState();
    const lib = libraryStore.getState();
    const gal = galleryStore.getState();
    return JSON.stringify([
      lib.activeView,
      lib.selectedFolderId,
      lib.selectedFolderName,
      lib.selectedSubfolderName,
      gal.selectedGalleryId,
      gal.selectedGalleryName,
      ui.searchQuery,
      ui.tagFilters,
      ui.tagInputFilter,
      ui.sortOption,
    ]);
  }

  updated() {
    this.attachScrollAndResizeObservers();
    const filterSig = this.computeFilterSignature();

    if (this.lastQuerySignature && filterSig !== this.lastQuerySignature && !this.manualOverride) {
      this.lastQuerySignature = filterSig;
      if (this.filterQueryTimer) clearTimeout(this.filterQueryTimer);
      this.filterQueryTimer = setTimeout(() => {
        if (this.scrollContainer) {
          this.scrollContainer.scrollTop = 0;
        }
        this.viewportScrollTop = 0;
        this.lastScrollTop = 0;
        this.scrollDirection = 'idle';
        this.nextOffset = 0;
        if (!this.isClientBlobFolderActive()) {
          void this.fetchQueryPage(true);
        }
      }, 90);
    } else if (!this.lastQuerySignature) {
      this.lastQuerySignature = filterSig;
    }

    // If a resize or small page left the scroll container unscrollable while more server pages exist, fetch next page
    const lib = libraryStore.getState();
    if (
      this.scrollContainer &&
      this.viewportHeight > 0 &&
      lib.hasMore &&
      !lib.isLoadingPage &&
      !this.manualOverride &&
      !this.isClientBlobFolderActive() &&
      this.scrollContainer.scrollHeight > 0 &&
      this.scrollContainer.scrollHeight <= this.scrollContainer.clientHeight + 200
    ) {
      void this.fetchQueryPage(false);
    }
  }

  private attachScrollAndResizeObservers(): void {
    const el = this.querySelector('#gallery-scroll-area') as HTMLElement | null;
    if (!el || el === this.scrollContainer) return;

    if (this.scrollContainer) {
      this.scrollContainer.removeEventListener('scroll', this.handleScroll);
    }
    this.resizeObserver?.disconnect();

    this.scrollContainer = el;
    this.scrollContainer.addEventListener('scroll', this.handleScroll, { passive: true });
    const inner = measureInnerContentBox(el);
    this.viewportHeight = inner.height;
    this.containerWidth = inner.width;

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const nextH = Math.max(0, Math.round(entry.contentRect.height));
          const nextW = Math.max(0, Math.round(entry.contentRect.width));
          if (Math.abs(nextH - this.viewportHeight) >= 1) {
            this.viewportHeight = nextH;
          }
          if (Math.abs(nextW - this.containerWidth) >= 1) {
            this.containerWidth = nextW;
          }
        }
      });
      this.resizeObserver.observe(el);
    }
  }

  private syncScrollMetrics(): void {
    if (!this.scrollContainer) return;
    const nextScrollTop = Math.max(0, this.scrollContainer.scrollTop);
    const delta = nextScrollTop - this.lastScrollTop;
    if (delta <= -SCROLL_DIRECTION_HYSTERESIS_PX) {
      this.scrollDirection = 'up';
      this.lastScrollTop = nextScrollTop;
    } else if (delta >= SCROLL_DIRECTION_HYSTERESIS_PX) {
      this.scrollDirection = 'down';
      this.lastScrollTop = nextScrollTop;
    } else if (nextScrollTop === 0 && this.lastScrollTop !== 0) {
      this.scrollDirection = 'up';
      this.lastScrollTop = 0;
    }

    const inner = measureInnerContentBox(this.scrollContainer);
    if (inner.height > 0 && Math.abs(inner.height - this.viewportHeight) >= 1) {
      this.viewportHeight = inner.height;
    }
    if (inner.width > 0 && Math.abs(inner.width - this.containerWidth) >= 1) {
      this.containerWidth = inner.width;
    }
    this.viewportScrollTop = nextScrollTop;

    const remainingPx =
      this.scrollContainer.scrollHeight -
      (this.viewportScrollTop + this.scrollContainer.clientHeight);
    const lib = libraryStore.getState();
    if (
      lib.hasMore &&
      !lib.isLoadingPage &&
      !this.manualOverride &&
      !this.isClientBlobFolderActive() &&
      remainingPx < Math.max(600, this.viewportHeight * 2)
    ) {
      void this.fetchQueryPage(false);
    }
  }

  private handleScroll = () => {
    if (!this.scrollContainer) return;
    if (typeof requestAnimationFrame === 'function') {
      if (this.scrollRafId !== null) return;
      this.scrollRafId = requestAnimationFrame(() => {
        this.scrollRafId = null;
        this.syncScrollMetrics();
      });
    } else {
      this.syncScrollMetrics();
    }
  };

  private buildPaginatedQuery(offset: number): PaginatedImagesQuery {
    const ui = uiStore.getState();
    const lib = libraryStore.getState();
    const gal = galleryStore.getState();
    return {
      activeView: lib.activeView,
      folderId: lib.selectedFolderId,
      folderName: lib.selectedFolderName,
      subfolderName: lib.selectedSubfolderName,
      galleryId: gal.selectedGalleryId,
      galleryName: gal.selectedGalleryName,
      searchQuery: ui.searchQuery,
      tagFilters: ui.tagFilters,
      tagInputFilter: ui.tagInputFilter,
      sortOption: ui.sortOption,
      offset,
      limit: PAGE_SIZE,
    };
  }

  private isClientBlobFolderActive(): boolean {
    const lib = libraryStore.getState();
    if (lib.activeView !== 'folder') return false;
    const key = (lib.selectedFolderName || lib.selectedFolderId || '').toLowerCase().trim();
    return Boolean(key && this.clientObjectUrlFolders.has(key));
  }

  private async fetchQueryPage(reset: boolean): Promise<void> {
    if (this.manualOverride || this.isClientBlobFolderActive()) return;
    const lib = libraryStore.getState();
    const epoch = lib.navigationEpoch;
    const offset = reset ? 0 : this.nextOffset;
    if (reset) {
      this.nextOffset = 0;
    }
    const result = await lib.loadImagesPage(this.buildPaginatedQuery(offset), reset, epoch);
    if (result?.applied && libraryStore.getState().navigationEpoch === epoch) {
      this.nextOffset = result.nextOffset;
    }
  }

  private handleFolderSelected = (
    e: CustomEvent<{
      activeView?: 'all' | 'favorites' | 'folder' | 'gallery';
      folderId?: string | null;
      subfolderId?: string | null;
      folderName?: string | null;
      subfolderName?: string | null;
      galleryId?: string | null;
      galleryName?: string | null;
      images?: ImageCardItem[];
    }>
  ) => {
    const detail = e.detail || {};
    const activeView = detail.activeView || 'folder';

    void platformBridge.cancelThumbnailTasks().catch(() => {});
    if (this.filterQueryTimer) {
      clearTimeout(this.filterQueryTimer);
      this.filterQueryTimer = null;
    }
    if (this.pendingReconcileTimer) {
      clearTimeout(this.pendingReconcileTimer);
      this.pendingReconcileTimer = null;
    }
    if (this.thumbScheduleTimer) {
      clearTimeout(this.thumbScheduleTimer);
      this.thumbScheduleTimer = null;
    }
    this.pendingThumbBatch = null;
    this.pendingReconcileAttempts = 0;
    this.lastRequestedThumbKey = '';
    this.nextOffset = 0;
    this.failedThumbnailIds.clear();

    libraryStore.getState().setSelection({
      activeView,
      folderId: detail.folderId ?? null,
      subfolderId: detail.subfolderId ?? null,
      folderName: detail.folderName ?? null,
      subfolderName: normalizeSubfolderPath(detail.subfolderName),
    });

    if (activeView === 'gallery') {
      galleryStore.setState({
        selectedGalleryId: detail.galleryId ?? null,
        selectedGalleryName: detail.galleryName ?? null,
      });
      void galleryStore.getState().loadGalleryRelations();
    } else {
      galleryStore.setState({ selectedGalleryId: null, selectedGalleryName: null });
    }

    this.lastQuerySignature = this.computeFilterSignature();

    if (Array.isArray(detail.images) && detail.images.length > 0) {
      const hasClientUrls = detail.images.some(
        (img) => img.src.startsWith('blob:') || img.src.startsWith('data:')
      );
      if (hasClientUrls && detail.folderName) {
        this.clientObjectUrlFolders.add(detail.folderName.toLowerCase().trim());
      }
      if (!this.manualOverride) {
        libraryStore.getState().clearImagesForNavigation();
      }
      libraryStore.getState().mergeImages(detail.images);
    } else if (!this.manualOverride) {
      libraryStore.getState().clearImagesForNavigation();
    }

    selectionStore.getState().clear();
    if (this.scrollContainer) {
      this.scrollContainer.scrollTop = 0;
    }
    this.viewportScrollTop = 0;
    this.lastScrollTop = 0;
    this.scrollDirection = 'idle';

    if (!this.manualOverride && !this.isClientBlobFolderActive()) {
      void this.fetchQueryPage(true);
    }
  };

  private handleFolderUploadSynced = (
    e: CustomEvent<{ folderName?: string; folderId?: string; images?: ImageCardItem[] }>
  ) => {
    const folderName = e.detail?.folderName;
    if (!folderName) return;

    const norm = folderName.toLowerCase().trim();
    this.clientObjectUrlFolders.delete(norm);
    this.lastRequestedThumbKey = '';

    const oldBlobs = libraryStore
      .getState()
      .allImages.filter(
        (img) =>
          img.folderName?.toLowerCase().trim() === norm &&
          img.src.startsWith('blob:')
      );

    if (Array.isArray(e.detail?.images) && e.detail.images.length > 0) {
      for (const syncedImg of e.detail.images) {
        this.failedThumbnailIds.delete(syncedImg.id);
      }
      libraryStore.getState().replaceFolderImages(folderName, e.detail.folderId, e.detail.images);
      if (typeof URL !== 'undefined' && URL.revokeObjectURL) {
        for (const old of oldBlobs) {
          try {
            URL.revokeObjectURL(old.src);
          } catch {
            // Ignore revoke failures
          }
        }
      }
    }

    const lib = libraryStore.getState();
    const isViewingSynced =
      lib.activeView === 'all' ||
      (lib.activeView === 'folder' &&
        (e.detail?.folderId && lib.selectedFolderId
          ? lib.selectedFolderId === e.detail.folderId
          : lib.selectedFolderName?.toLowerCase().trim() === norm));
    if (isViewingSynced && !this.manualOverride) {
      void this.fetchQueryPage(true);
    }
  };

  private handleToggleFavoriteEvent = (
    e: CustomEvent<{ imageId: string; isFavorite?: boolean }>
  ) => {
    if (!e.detail?.imageId) return;
    const { imageId, isFavorite } = e.detail;
    libraryStore.setState((state) => {
      const nextImages = state.allImages.map((img) =>
        img.id === imageId ? { ...img, isFavorite: isFavorite ?? !img.isFavorite } : img
      );
      return {
        allImages: nextImages,
        favoriteCount: nextImages.filter((i) => i.isFavorite).length,
      };
    });
  };

  private handleImageGalleriesUpdated = (
    e: CustomEvent<{ imageId: string; galleries: string[] }>
  ) => {
    if (!e.detail?.imageId) return;
    libraryStore.setState((state) => ({
      allImages: state.allImages.map((img) =>
        img.id === e.detail.imageId ? { ...img, galleries: e.detail.galleries } : img
      ),
    }));
    void galleryStore.getState().loadGalleryRelations();
  };

  private handleLayoutModeChanged = (e: CustomEvent<{ mode: ViewMode }>) => {
    if (e.detail?.mode) {
      uiStore.getState().setLayoutMode(e.detail.mode);
    }
  };

  private handleSearchQueryChanged = (e: CustomEvent<{ query: string }>) => {
    if (e.detail !== undefined) {
      uiStore.getState().setSearchQuery(e.detail.query || '');
    }
  };

  private handleTagFilterChanged = (e: CustomEvent<{ tag?: string; tags?: string[] }>) => {
    if (Array.isArray(e.detail?.tags)) {
      uiStore.setState({ tagFilters: e.detail.tags, tagInputFilter: '' });
    } else if (e.detail?.tag !== undefined) {
      const list = e.detail.tag
        .split(',')
        .map((t) => t.toLowerCase().trim().replace(/^#/, ''))
        .filter(Boolean);
      uiStore.setState({ tagFilters: list, tagInputFilter: '' });
    }
  };

  private handleImageTagsUpdated = () => {
    void galleryStore.getState().loadAllTags();
  };

  private getCurrentTitle(): string {
    const lib = this.libraryState.value;
    const gal = this.galleryState.value;

    if (lib.activeView === 'all') return 'All Images';
    if (lib.activeView === 'favorites') return 'Starred Favorites';
    if (lib.activeView === 'gallery' && (gal.selectedGalleryName || gal.selectedGalleryId)) {
      return `Gallery: ${gal.selectedGalleryName || gal.selectedGalleryId}`;
    }
    if (lib.selectedFolderName) {
      return lib.selectedSubfolderName
        ? `${lib.selectedFolderName} / ${lib.selectedSubfolderName}`
        : lib.selectedFolderName;
    }
    return 'All Images';
  }

  private getEffectiveGridColumns(configuredCols: number): number {
    return getPureEffectiveGridColumns(configuredCols, this.containerWidth);
  }

  private computeGridWindow(totalItems: number, configuredCols: number): VirtualWindow {
    const contentWidth =
      this.containerWidth > 0
        ? this.containerWidth
        : this.scrollContainer
          ? measureInnerContentBox(this.scrollContainer).width
          : 928;
    const win = computePureGridWindow({
      totalItems,
      configuredCols,
      contentWidth,
      viewportHeight: this.viewportHeight,
      scrollTop: this.viewportScrollTop,
      scrollDirection: this.scrollDirection,
    });
    this.recordWindowDiagnostics(win, totalItems);
    return win;
  }

  private computeListWindow(totalItems: number): VirtualWindow {
    const win = computePureListWindow({
      totalItems,
      viewportHeight: this.viewportHeight,
      scrollTop: this.viewportScrollTop,
      scrollDirection: this.scrollDirection,
    });
    this.recordWindowDiagnostics(win, totalItems);
    return win;
  }

  private recordWindowDiagnostics(win: VirtualWindow, totalItems: number): void {
    this.lastVirtualWindow = win;
    const check = validateVirtualWindowInvariants(win, totalItems);
    this.lastInvariantErrors = check.errors;
    if (this.isGridDebugEnabled()) {
      if (!check.valid) {
        console.warn('[GalleryGrid] Virtual window invariant violation:', check.errors, win);
      }
      if (this.lastDuplicateIds.length > 0) {
        console.warn('[GalleryGrid] Duplicate image IDs in displayed list:', this.lastDuplicateIds);
      }
    }
  }

  private isGridDebugEnabled(): boolean {
    return (
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { __GALLERY_GRID_DEBUG__?: boolean }).__GALLERY_GRID_DEBUG__)
    );
  }

  public getGridDiagnostics(): GridDiagnosticsSnapshot {
    const lib = libraryStore.getState();
    const ui = uiStore.getState();
    const win = this.lastVirtualWindow;
    return {
      layoutMode: ui.layoutMode,
      dbTotalCount: lib.totalCount,
      loadedCount: lib.allImages.length,
      displayedCount: this.lastDisplayedImages.length,
      renderedCount: this.querySelectorAll('[data-image-card]').length,
      colCount: win?.colCount ?? this.getEffectiveGridColumns(ui.gridColumns),
      rowHeightPx: win?.rowHeightPx ?? (ui.layoutMode === 'list' ? LIST_ROW_STEP_PX : 0),
      cardHeightPx: win?.cardHeightPx ?? (ui.layoutMode === 'list' ? LIST_ROW_HEIGHT_PX : 0),
      totalRows: win?.totalRows ?? 0,
      totalContentHeight: win?.totalContentHeight ?? 0,
      viewportWidth: this.containerWidth,
      viewportHeight: this.viewportHeight,
      scrollTop: this.viewportScrollTop,
      maxScrollTop: win?.maxScrollTop ?? 0,
      scrollDirection: this.scrollDirection,
      startIndex: win?.startIndex ?? 0,
      endIndex: win?.endIndex ?? 0,
      preloadStartIndex: win?.preloadStartIndex ?? 0,
      preloadEndIndex: win?.preloadEndIndex ?? 0,
      topSpacerPx: win?.topSpacerPx ?? 0,
      bottomSpacerPx: win?.bottomSpacerPx ?? 0,
      duplicateIdCount: this.lastDuplicateIds.length,
      invariantsValid: this.lastInvariantErrors.length === 0,
      invariantErrors: [...this.lastInvariantErrors],
      hasMore: lib.hasMore,
      isLoadingPage: lib.isLoadingPage,
      nextOffset: this.nextOffset,
      cacheStats: thumbnailMemoryCache.getStats(),
    };
  }

  private schedulePendingReconcile(
    pendingVisible: ThumbnailRequestItem[],
    epoch: number
  ): void {
    if (pendingVisible.length === 0 || this.pendingReconcileTimer || !this.isConnected) {
      return;
    }
    const delayMs = Math.min(2000, 650 + this.pendingReconcileAttempts * 150);
    this.pendingReconcileTimer = setTimeout(async () => {
      this.pendingReconcileTimer = null;
      if (!this.isConnected) return;
      if (libraryStore.getState().navigationEpoch !== epoch) return;

      try {
        const res = await platformBridge.requestThumbnails(pendingVisible, epoch);
        if (!this.isConnected || libraryStore.getState().navigationEpoch !== epoch) return;

        if (res?.results?.length) {
          libraryStore.getState().applyThumbnailBatchUpdates(res.results);
          const stillPending = res.results.filter(
            (r) => r.status === 'Queued' || r.status === 'Processing'
          );
          if (stillPending.length > 0) {
            this.pendingReconcileAttempts += 1;
            if (this.pendingReconcileAttempts < 20) {
              const nextRequests = pendingVisible.filter((req) =>
                stillPending.some((s) => s.imageId === req.imageId)
              );
              this.schedulePendingReconcile(nextRequests, epoch);
            } else {
              for (const s of stillPending) {
                this.failedThumbnailIds.add(s.imageId);
              }
              libraryStore.getState().applyThumbnailBatchUpdates(
                stillPending.map((s) => ({ imageId: s.imageId, status: 'Failed' }))
              );
            }
          } else {
            this.pendingReconcileAttempts = 0;
          }
        }
      } catch {
        for (const p of pendingVisible) {
          this.failedThumbnailIds.add(p.imageId);
        }
        libraryStore.getState().applyThumbnailBatchUpdates(
          pendingVisible.map((p) => ({ imageId: p.imageId, status: 'Failed' }))
        );
      }
    }, delayMs);
  }

  private scheduleThumbnailWindow(
    displayed: ImageCardItem[],
    win: VirtualWindow,
    epoch: number
  ): void {
    const requests: ThumbnailRequestItem[] = [];
    const seen = new Set<string>();
    const readyPreloadCandidates: ImageCardItem[] = [];

    const pushSlice = (from: number, to: number, priority: TaskPriority, reverse = false) => {
      const start = Math.max(0, from);
      const end = Math.min(displayed.length, to);
      if (start >= end) return;

      const step = reverse ? -1 : 1;
      const first = reverse ? end - 1 : start;
      const stop = reverse ? start - 1 : end;

      for (let i = first; i !== stop; i += step) {
        const img = displayed[i];
        if (!img || seen.has(img.id)) continue;

        if (
          img.thumbnailStatus === 'Ready' &&
          !this.failedThumbnailIds.has(img.id) &&
          (img.thumbnailUrl || img.thumbnailKey)
        ) {
          if (i < win.startIndex || i >= win.endIndex) {
            readyPreloadCandidates.push(img);
          }
          continue;
        }

        // Skip terminal, in-flight, synthetic/SVG, or client-only items to prevent retry loops
        if (
          img.thumbnailStatus === 'Failed' ||
          img.thumbnailStatus === 'Processing' ||
          img.thumbnailStatus === 'Queued' ||
          !img.thumbnailStatus
        ) {
          continue;
        }
        if (
          img.format === 'SVG' ||
          img.src.startsWith('blob:') ||
          img.src.startsWith('data:') ||
          this.failedThumbnailIds.has(img.id)
        ) {
          continue;
        }
        seen.add(img.id);
        requests.push({ imageId: img.id, priority, variant: 'grid-320' });
      }
    };

    // Visible window always gets CRITICAL priority
    pushSlice(win.startIndex, win.endIndex, 'CRITICAL');

    // Directional preloading: prioritize rows above the viewport when scrolling up,
    // and rows below when scrolling down, while keeping a buffer in the opposite direction.
    if (this.scrollDirection === 'up') {
      pushSlice(win.preloadStartIndex, win.startIndex, 'HIGH', true);
      pushSlice(win.preloadStartIndex - PRELOAD_EXTRA_ITEMS, win.preloadStartIndex, 'MEDIUM', true);
      pushSlice(win.endIndex, win.preloadEndIndex, 'MEDIUM');
    } else {
      pushSlice(win.endIndex, win.preloadEndIndex, 'HIGH');
      pushSlice(win.preloadStartIndex, win.startIndex, 'HIGH', true);
      pushSlice(win.preloadEndIndex, win.preloadEndIndex + PRELOAD_EXTRA_ITEMS, 'MEDIUM');
    }

    // Warm the renderer LRU bitmap cache for adjacent ready thumbnails outside the DOM slice
    // (capped so preloading never evicts currently visible/cached entries)
    if (readyPreloadCandidates.length > 0) {
      thumbnailMemoryCache.preloadImages(
        readyPreloadCandidates.slice(0, MAX_PRELOAD_CANDIDATES)
      );
    }

    // Reconcile pending Queued/Processing thumbnails in case SSE completion fired before EventSource connected
    const pendingVisible: ThumbnailRequestItem[] = [];
    for (
      let i = Math.max(0, win.preloadStartIndex);
      i < Math.min(displayed.length, win.preloadEndIndex);
      i++
    ) {
      const img = displayed[i];
      if (
        img &&
        (img.thumbnailStatus === 'Queued' || img.thumbnailStatus === 'Processing') &&
        !this.failedThumbnailIds.has(img.id)
      ) {
        pendingVisible.push({ imageId: img.id, priority: 'HIGH', variant: 'grid-320' });
      }
    }
    if (pendingVisible.length > 0 && !this.pendingReconcileTimer) {
      this.schedulePendingReconcile(pendingVisible, epoch);
    } else if (pendingVisible.length === 0) {
      this.pendingReconcileAttempts = 0;
    }

    if (requests.length === 0) return;

    const batchKey = `${epoch}:${requests.map((r) => `${r.imageId}:${r.priority}`).join(',')}`;
    if (batchKey === this.lastRequestedThumbKey) return;
    this.lastRequestedThumbKey = batchKey;
    this.pendingThumbBatch = { requests, epoch };

    // Coalesce without clearing the active timer so continuous scrolling doesn't starve thumbnail requests
    if (this.thumbScheduleTimer) return;
    this.thumbScheduleTimer = setTimeout(async () => {
      this.thumbScheduleTimer = null;
      const batch = this.pendingThumbBatch;
      this.pendingThumbBatch = null;
      if (!batch || !this.isConnected || libraryStore.getState().navigationEpoch !== batch.epoch) {
        return;
      }
      try {
        const res = await platformBridge.requestThumbnails(batch.requests, batch.epoch);
        if (!this.isConnected || libraryStore.getState().navigationEpoch !== batch.epoch) return;
        if (res?.results?.length) {
          for (const item of res.results) {
            if (item.status === 'Failed') {
              this.failedThumbnailIds.add(item.imageId);
              thumbnailMemoryCache.markFailed(item.imageId, item.thumbnailKey);
            }
          }
          libraryStore.getState().applyThumbnailBatchUpdates(res.results);
        }
      } catch {
        if (!this.isConnected || libraryStore.getState().navigationEpoch !== batch.epoch) return;
        for (const r of batch.requests) {
          this.failedThumbnailIds.add(r.imageId);
          thumbnailMemoryCache.markFailed(r.imageId);
        }
        libraryStore.getState().applyThumbnailBatchUpdates(
          batch.requests.map((r) => ({ imageId: r.imageId, status: 'Failed' }))
        );
      }
    }, 30);
  }

  private renderCardMedia(img: ImageCardItem, imgClass: string) {
    const isFailedThumb = this.failedThumbnailIds.has(img.id);
    const cachedLoadedUrl = !isFailedThumb ? thumbnailMemoryCache.getLoadedUrl(img) : null;
    const resolvedThumbUrl =
      img.thumbnailStatus === 'Ready' && !isFailedThumb && (img.thumbnailUrl || img.thumbnailKey)
        ? resolveThumbnailSrc(img.thumbnailUrl, img.thumbnailKey)
        : '';

    const hasReadyThumb = Boolean(resolvedThumbUrl);

    if (hasReadyThumb || (cachedLoadedUrl && img.thumbnailStatus !== 'Failed')) {
      const targetSrc = resolvedThumbUrl || cachedLoadedUrl!;
      const isAlreadyLoaded = Boolean(cachedLoadedUrl && cachedLoadedUrl === targetSrc);
      return html`
        <img
          data-image-id="${img.id}"
          src="${targetSrc}"
          alt="${img.name}"
          class="${imgClass}"
          decoding="${isAlreadyLoaded ? 'sync' : 'async'}"
          loading="eager"
          @load=${(e: Event) => {
            const target = e.currentTarget as HTMLImageElement;
            if (target.dataset.imageId !== img.id || target.dataset.fallbackApplied === '1') return;
            thumbnailMemoryCache.retainLoadedUrl(
              img,
              target.getAttribute('src') || targetSrc,
              target.naturalWidth || img.width,
              target.naturalHeight || img.height
            );
          }}
          @error=${(e: Event) => {
            const target = e.currentTarget as HTMLImageElement;
            if (target.dataset.imageId !== img.id || target.dataset.fallbackApplied === '1') return;
            this.failedThumbnailIds.add(img.id);
            thumbnailMemoryCache.markFailed(img.id, img.thumbnailKey);
            const fallback = resolveImageSrc(img.src);
            if (fallback && target.src !== fallback) {
              target.dataset.fallbackApplied = '1';
              target.src = fallback;
            }
            libraryStore
              .getState()
              .applyThumbnailBatchUpdates([{ imageId: img.id, status: 'Failed' }]);
          }}
        />
      `;
    }

    const canShowDirectSource =
      !img.thumbnailStatus ||
      img.thumbnailStatus === 'Failed' ||
      img.format === 'SVG' ||
      img.src.startsWith('blob:') ||
      img.src.startsWith('data:');

    if (canShowDirectSource) {
      const directSrc = resolveImageSrc(img.src);
      const isDirectLoaded = thumbnailMemoryCache.getLoadedUrl(img) === directSrc;
      return html`
        <img
          data-image-id="${img.id}"
          src="${directSrc}"
          alt="${img.name}"
          class="${imgClass}"
          decoding="${isDirectLoaded ? 'sync' : 'async'}"
          loading="eager"
          @load=${(e: Event) => {
            const target = e.currentTarget as HTMLImageElement;
            if (target.dataset.imageId !== img.id) return;
            thumbnailMemoryCache.retainLoadedUrl(
              img,
              target.getAttribute('src') || directSrc,
              target.naturalWidth || img.width,
              target.naturalHeight || img.height
            );
          }}
        />
      `;
    }

    return html`
      <div class="${styles.thumbPlaceholder}" data-thumb-status="${img.thumbnailStatus}">
        ${renderIcon('image', '', 22)}
      </div>
    `;
  }

  private async handleToggleFavorite(imageId: string, e: Event) {
    e.stopPropagation();
    const img = libraryStore.getState().allImages.find((i) => i.id === imageId);
    if (!img) return;
    await libraryStore.getState().toggleFavorite(imageId, !img.isFavorite, img);
    const updated = libraryStore.getState().allImages.find((i) => i.id === imageId);

    window.dispatchEvent(
      new CustomEvent('images-updated', {
        detail: { images: libraryStore.getState().allImages },
      })
    );
    if (updated && this.inspectorState.value.selectedImageId === imageId) {
      inspectorStore.getState().selectImage(updated, false);
      window.dispatchEvent(
        new CustomEvent('image-selected', {
          detail: { image: updated },
          bubbles: true,
          composed: true,
        })
      );
    }
  }

  private isTextInputTarget(target: EventTarget | null): boolean {
    if (!target || !(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      target.isContentEditable
    );
  }

  private handleGridKeyDown = (e: KeyboardEvent) => {
    if (this.isTextInputTarget(e.target)) return;
    if (inspectorStore.getState().isFullPageOpen || this.dialogState) return;

    const isMod = e.ctrlKey || e.metaKey;
    if (isMod && (e.key === 'a' || e.key === 'A')) {
      if (this.lastDisplayedImages.length === 0) return;
      e.preventDefault();
      selectionStore.getState().selectAll(this.lastDisplayedImages.map((img) => img.id));
      return;
    }

    if (e.key === 'Escape') {
      if (selectionStore.getState().selectedIds.length > 0) {
        e.preventDefault();
        selectionStore.getState().clear();
      }
      return;
    }

    if (e.key === 'Delete' && selectionStore.getState().selectedIds.length > 0) {
      e.preventDefault();
      this.openDeleteSelectedDialog();
    }
  };

  private selectCard(image: ImageCardItem, e?: MouseEvent) {
    const orderedIds = this.lastDisplayedImages.map((i) => i.id);
    const isCtrlOrCmd = Boolean(e && (e.ctrlKey || e.metaKey));
    const isShift = Boolean(e && e.shiftKey);

    if (isShift) {
      selectionStore.getState().selectRange(image.id, orderedIds, isCtrlOrCmd);
      inspectorStore.getState().selectImage(image, false);
    } else if (isCtrlOrCmd) {
      selectionStore.getState().toggle(image.id);
      inspectorStore.getState().selectImage(image, false);
    } else {
      selectionStore.getState().selectOnly(image.id);
      inspectorStore.getState().selectImage(image, true);
    }

    window.dispatchEvent(
      new CustomEvent('image-selected', {
        detail: { image },
        bubbles: true,
        composed: true,
      })
    );
  }

  private getSelectedImages(): ImageCardItem[] {
    const selectedSet = new Set(selectionStore.getState().selectedIds);
    return this.lastDisplayedImages.filter((img) => selectedSet.has(img.id));
  }

  private openDeleteSelectedDialog() {
    const selected = this.getSelectedImages();
    if (selected.length === 0) return;
    this.pendingDeleteItems = selected;
    this.dialogState = {
      mode: 'delete',
      names: selected.map((img) => img.name),
    };
  }

  private async executeDeleteSelected(allowPermanent: boolean) {
    const items = this.pendingDeleteItems;
    if (items.length === 0) {
      this.dialogState = null;
      return;
    }

    this.dialogState = {
      mode: 'delete',
      names: items.map((i) => i.name),
      trashUnavailable: allowPermanent,
      isBusy: true,
    };

    try {
      const res = await platformBridge.deleteImages({
        items: items.map((i) => ({
          id: i.id,
          name: i.name,
          absolutePath: i.absolutePath,
          relativePath: i.relativePath || i.src,
          folderId: i.folderId,
          folderName: i.folderName,
        })),
        allowPermanent,
      });

      const succeededIds = res.succeeded.map((s) => s.id);
      if (succeededIds.length > 0) {
        const succeededSet = new Set(succeededIds);
        selectionStore.getState().removeIds(succeededSet);
        for (const id of succeededIds) {
          libraryStore.getState().applySyncEvent({ type: 'file-deleted', imageId: id });
        }
        const selectedInsp = inspectorStore.getState().selectedImage;
        if (selectedInsp && succeededSet.has(selectedInsp.id)) {
          inspectorStore.getState().resetInspector();
        }
        if (Array.isArray(res.folders)) {
          libraryStore.getState().setFolders(res.folders);
        }
      }

      if (!allowPermanent && res.trashUnavailableCount > 0) {
        const remainingItems = items.filter((item) =>
          res.failed.some((f) => f.id === item.id && f.trashUnavailable)
        );
        if (remainingItems.length > 0) {
          this.pendingDeleteItems = remainingItems;
          const firstMsg = res.failed.find((f) => f.trashUnavailable)?.errorMessage;
          this.dialogState = {
            mode: 'delete',
            names: remainingItems.map((i) => i.name),
            trashUnavailable: true,
            errorMessage: firstMsg,
          };
          return;
        }
      }

      this.dialogState = null;
      this.pendingDeleteItems = [];

      if (res.failed.length > 0 && res.succeeded.length > 0) {
        libraryStore
          .getState()
          .showNotification(
            `Deleted ${res.succeeded.length} item(s). ${res.failed.length} failed: ${res.failed[0].errorMessage || 'Error'}`
          );
      } else if (res.failed.length > 0) {
        libraryStore
          .getState()
          .showNotification(
            `Failed to delete ${res.failed.length} item(s): ${res.failed[0].errorMessage || 'Error'}`
          );
      } else if (res.succeeded.length > 0) {
        libraryStore
          .getState()
          .showNotification(
            allowPermanent
              ? `Permanently deleted ${res.succeeded.length} item(s).`
              : `Moved ${res.succeeded.length} item(s) to Trash.`
          );
      }
    } catch (err) {
      this.dialogState = null;
      this.pendingDeleteItems = [];
      libraryStore
        .getState()
        .showNotification(
          `Delete failed: ${err instanceof Error ? err.message : String(err)}`
        );
    }
  }

  private async openCopySelectedDialog() {
    const selected = this.getSelectedImages();
    if (selected.length === 0) return;

    const picked = await platformBridge.pickDestinationFolder({
      title: `Copy ${selected.length} ${selected.length === 1 ? 'Image' : 'Images'} to Folder`,
    });
    if (picked) {
      await this.executeCopyBatch(selected, picked, {});
      return;
    }

    this.pendingCopyContext = {
      items: selected,
      destinationDir: '',
      conflicts: [],
      decisions: {},
      copiedCount: 0,
      skippedCount: 0,
      failedCount: 0,
    };
    this.dialogState = {
      mode: 'copy-destination',
      itemCount: selected.length,
      destinationDir: '',
    };
  }

  private async executeCopyBatch(
    items: ImageCardItem[],
    destinationDir: string,
    perFileDecisions: Record<string, 'skip' | 'replace' | 'keep-both' | 'cancel'>,
    conflictStrategy: 'ask' | 'skip' | 'replace' | 'keep-both' | 'cancel' = 'ask'
  ) {
    try {
      const res = await platformBridge.copyImages({
        items: items.map((i) => ({
          id: i.id,
          name: i.name,
          absolutePath: i.absolutePath,
          relativePath: i.relativePath || i.src,
          folderId: i.folderId,
          folderName: i.folderName,
        })),
        destinationDir,
        conflictStrategy,
        perFileDecisions,
      });

      if (Array.isArray(res.folders)) {
        libraryStore.getState().setFolders(res.folders);
      }
      for (const c of res.copied) {
        if (c.indexedImage) {
          libraryStore.getState().applySyncEvent({
            type: 'file-added',
            folderId: c.indexedImage.folderId,
            image: c.indexedImage,
          });
        }
      }

      const prev = this.pendingCopyContext;
      const copiedCount = (prev?.copiedCount || 0) + res.copied.length;
      const skippedCount = (prev?.skippedCount || 0) + res.skipped.length;
      const failedCount = (prev?.failedCount || 0) + res.failed.length;

      if (res.conflicts.length > 0 && !res.cancelled) {
        const conflictItems = items.filter((item) =>
          res.conflicts.some((cf) => cf.id === item.id)
        );
        this.pendingCopyContext = {
          items: conflictItems,
          destinationDir,
          conflicts: res.conflicts,
          decisions: {},
          copiedCount,
          skippedCount,
          failedCount,
        };
        this.dialogState = {
          mode: 'copy-conflict',
          conflict: res.conflicts[0],
          remainingCount: res.conflicts.length,
          destinationDir,
        };
        return;
      }

      this.pendingCopyContext = null;
      this.dialogState = null;

      if (res.cancelled) {
        libraryStore
          .getState()
          .showNotification(
            `Copy cancelled. ${copiedCount} copied, ${skippedCount} skipped.`
          );
      } else if (failedCount > 0) {
        const firstErr = res.failed[0]?.errorMessage || 'Error';
        libraryStore
          .getState()
          .showNotification(
            `Copied ${copiedCount}, skipped ${skippedCount}, failed ${failedCount}: ${firstErr}`
          );
      } else {
        libraryStore
          .getState()
          .showNotification(
            `Copied ${copiedCount} item(s)${skippedCount > 0 ? `, skipped ${skippedCount}` : ''}.`
          );
      }
    } catch (err) {
      this.pendingCopyContext = null;
      this.dialogState = null;
      libraryStore
        .getState()
        .showNotification(`Copy failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private handleCopyConflictChoice = (
    e: CustomEvent<{
      conflictId: string;
      action: 'skip' | 'replace' | 'keep-both' | 'cancel';
      applyToAll: boolean;
    }>
  ) => {
    const ctx = this.pendingCopyContext;
    if (!ctx) {
      this.dialogState = null;
      return;
    }

    const { conflictId, action, applyToAll } = e.detail;
    if (action === 'cancel') {
      const copied = ctx.copiedCount;
      const skipped = ctx.skippedCount;
      this.pendingCopyContext = null;
      this.dialogState = null;
      libraryStore
        .getState()
        .showNotification(`Copy cancelled. ${copied} copied, ${skipped} skipped.`);
      return;
    }

    if (applyToAll) {
      const decisions = { ...ctx.decisions };
      for (const cf of ctx.conflicts) {
        decisions[cf.id] = action;
      }
      this.dialogState = null;
      void this.executeCopyBatch(ctx.items, ctx.destinationDir, decisions, action);
      return;
    }

    const nextDecisions = { ...ctx.decisions, [conflictId]: action };
    const remaining = ctx.conflicts.filter((c) => !nextDecisions[c.id]);
    if (remaining.length > 0) {
      this.pendingCopyContext = { ...ctx, decisions: nextDecisions };
      this.dialogState = {
        mode: 'copy-conflict',
        conflict: remaining[0],
        remainingCount: remaining.length,
        destinationDir: ctx.destinationDir,
      };
      return;
    }

    this.dialogState = null;
    void this.executeCopyBatch(ctx.items, ctx.destinationDir, nextDecisions, 'ask');
  };

  private handleBrowseDestination = async (
    e: CustomEvent<{ mode: string; currentPath?: string }>
  ) => {
    const picked = await platformBridge.pickDestinationFolder({
      defaultPath: e.detail.currentPath || undefined,
    });
    if (picked && e.detail.mode === 'copy-destination' && this.dialogState?.mode === 'copy-destination') {
      this.dialogState = {
        ...this.dialogState,
        destinationDir: picked,
      };
    }
  };

  private openCardFullPage(image: ImageCardItem) {
    inspectorStore.getState().selectImage(image, false);
    inspectorStore.getState().openFullPage();
  }

  private formatCardSize(img: ImageCardItem): string {
    if (img.size) return img.size;
    if (typeof img.sizeBytes === 'number' && img.sizeBytes > 0) {
      if (img.sizeBytes < 1024 * 1024) {
        return `${Math.max(1, Math.round(img.sizeBytes / 1024))} KB`;
      }
      return `${(img.sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
    }
    return img.dimensions || '';
  }

  private getImageOverlayTags(img: ImageCardItem): string[] {
    const galState = this.galleryState.value;
    const fromStore = galState.imageTagsMap[img.id] || [];
    const fromRelations = galState.tagRelations
      .filter((rel) => rel.image_id === img.id && rel.tag_name)
      .map((rel) => rel.tag_name as string);
    const combined = [...(img.tags || []), ...fromStore, ...fromRelations]
      .map((t) => t.trim().replace(/^#/, ''))
      .filter(Boolean);
    return Array.from(new Set(combined));
  }

  private renderCardOverlayInfo(img: ImageCardItem) {
    const settings = this.uiState.value.gridOverlaySettings;
    if (!settings.size && !settings.name && !settings.folder && !settings.tags) {
      return nothing;
    }

    const sizeLabel = settings.size ? this.formatCardSize(img) : '';
    const folderLabel = settings.folder
      ? img.subfolderName
        ? `${img.folderName} / ${img.subfolderName}`
        : img.folderName
      : '';
    const tags = settings.tags ? this.getImageOverlayTags(img) : [];

    return html`
      <div class="${styles.thumbOverlayInfo}" data-card-overlay="true">
        ${settings.name ? html`<div class="${styles.overlayName}">${img.name}</div>` : nothing}
        ${settings.folder || settings.size
          ? html`
              <div class="${styles.overlayMetaRow}">
                ${settings.folder
                  ? html`<span class="${styles.overlayMetaText}">${folderLabel}</span>`
                  : html`<span></span>`}
                ${settings.size && sizeLabel
                  ? html`<span class="${styles.overlaySizeMono}">${sizeLabel}</span>`
                  : nothing}
              </div>
            `
          : nothing}
        ${settings.tags && tags.length > 0
          ? html`
              <div class="${styles.overlayTagsRow}">
                ${tags.slice(0, 4).map(
                  (tag) => html`<span class="${styles.overlayTagChip}">#${tag}</span>`
                )}
              </div>
            `
          : nothing}
      </div>
    `;
  }

  render() {
    const ui = this.uiState.value;
    const lib = this.libraryState.value;
    const gal = this.galleryState.value;
    const displayed = selectFilteredImages({
      allImages: lib.allImages,
      activeView: lib.activeView,
      selectedFolderId: lib.selectedFolderId,
      selectedFolderName: lib.selectedFolderName,
      selectedSubfolderName: lib.selectedSubfolderName,
      selectedGalleryId: gal.selectedGalleryId,
      selectedGalleryName: gal.selectedGalleryName,
      galleryRelations: gal.galleryRelations,
      tagRelations: gal.tagRelations,
      searchQuery: ui.searchQuery,
      tagFilters: ui.tagFilters,
      tagInputFilter: ui.tagInputFilter,
      sortOption: ui.sortOption,
    });

    this.lastDisplayedImages = displayed;
    this.lastDuplicateIds = findDuplicateIds(displayed);
    const selectedIds = this.selectionState.value.selectedIds;
    const validIdSet = new Set(displayed.map((i) => i.id));
    const visibleSelectedCount = selectedIds.filter((id) => validIdSet.has(id)).length;

    return html`
      <main class="${styles.main}">
        <div class="${styles.subheader}">
          <div class="${styles.titleGroup}">
            <span id="current-folder-title" class="${styles.folderTitle}">
              ${this.getCurrentTitle()}
            </span>
            <span class="${styles.dot}">•</span>
            <span id="current-item-count">
              Showing ${displayed.length} items
            </span>
          </div>

          <div class="${styles.sortGroup}">
            <span>Sort:</span>
            <select
              id="sort-select"
              class="${styles.sortSelect}"
              .value=${ui.sortOption}
              @change=${(e: Event) => {
                uiStore.getState().setSortOption((e.target as HTMLSelectElement).value as SortOption);
              }}
            >
              <option value="name-asc">Name (A-Z)</option>
              <option value="name-desc">Name (Z-A)</option>
              <option value="dimensions">Dimensions</option>
              <option value="format">Format</option>
            </select>
          </div>
        </div>

        ${visibleSelectedCount > 0
          ? html`
              <div id="selection-toolbar" class="${styles.selectionToolbar}">
                <span id="selection-count-label" class="${styles.selectionCount}">
                  ${visibleSelectedCount} selected
                </span>
                <div class="${styles.selectionActions}">
                  <button
                    type="button"
                    id="selection-copy-btn"
                    class="${styles.selBtn}"
                    @click=${() => void this.openCopySelectedDialog()}
                  >
                    ${renderIcon('copy', '', 13)}
                    <span>Copy</span>
                  </button>
                  <button
                    type="button"
                    id="selection-delete-btn"
                    class="${styles.selBtn} ${styles.selBtnDanger}"
                    @click=${() => this.openDeleteSelectedDialog()}
                  >
                    ${renderIcon('trash', '', 13)}
                    <span>Delete</span>
                  </button>
                  <button
                    type="button"
                    id="selection-clear-btn"
                    class="${styles.selBtn}"
                    @click=${() => selectionStore.getState().clear()}
                  >
                    ${renderIcon('close', '', 13)}
                    <span>Clear</span>
                  </button>
                </div>
              </div>
            `
          : nothing}

        <div id="gallery-scroll-area" class="${styles.scrollArea} custom-scrollbar">
          ${displayed.length === 0
            ? html`
                <div class="${styles.emptyState}">
                  ${renderIcon('image', '', 44)}
                  <p class="${styles.emptyTitle}">No images found</p>
                  <p class="${styles.emptySubtitle}">
                    Add files or select another folder from the explorer.
                  </p>
                </div>
              `
            : ui.layoutMode === 'masonry'
              ? this.renderMasonryLayout(displayed, ui.gridColumns, lib.navigationEpoch)
              : ui.layoutMode === 'list'
                ? this.renderListLayout(displayed, lib.navigationEpoch)
                : this.renderGridLayout(displayed, ui.gridColumns, lib.navigationEpoch)}
          ${lib.isLoadingPage
            ? html`<div class="${styles.paginationHint}">Loading more images...</div>`
            : nothing}
        </div>

        <file-ops-dialog
          .dialogState=${this.dialogState}
          @dialog-cancel=${() => {
            this.dialogState = null;
            this.pendingCopyContext = null;
            this.pendingDeleteItems = [];
          }}
          @delete-confirm=${(e: CustomEvent<{ allowPermanent: boolean }>) => {
            void this.executeDeleteSelected(Boolean(e.detail?.allowPermanent));
          }}
          @browse-destination=${this.handleBrowseDestination}
          @copy-destination-confirm=${(e: CustomEvent<{ destinationDir: string }>) => {
            const ctx = this.pendingCopyContext;
            if (!ctx) return;
            void this.executeCopyBatch(ctx.items, e.detail.destinationDir, {});
          }}
          @copy-conflict-choice=${this.handleCopyConflictChoice}
        ></file-ops-dialog>
      </main>
    `;
  }

  private renderGridLayout(
    displayed: ImageCardItem[],
    gridColumns: number,
    epoch: number
  ) {
    const selectedId = this.inspectorState.value.selectedImageId;
    const selectedIdsSet = new Set(this.selectionState.value.selectedIds);
    const win = this.computeGridWindow(displayed.length, gridColumns);
    this.scheduleThumbnailWindow(displayed, win, epoch);
    const slice = displayed.slice(win.startIndex, win.endIndex);

    const isVirtualized =
      win.topSpacerPx > 0 ||
      win.bottomSpacerPx > 0 ||
      displayed.length > INITIAL_FALLBACK_WINDOW;

    return html`
      <div>
        <div
          class="${styles.virtualSpacer}"
          aria-hidden="true"
          style="height: ${win.topSpacerPx}px"
        ></div>
        <div
          class="${styles.gridContainer}"
          data-columns="${win.colCount}"
          data-virtualized="${isVirtualized}"
          style="${isVirtualized ? `grid-auto-rows: ${win.cardHeightPx}px;` : ''}"
        >
          ${repeat(
            slice,
            (img) => img.id,
            (img) => {
              const isSelected =
                selectedIdsSet.size > 0
                  ? selectedIdsSet.has(img.id)
                  : selectedId === img.id;
              return html`
                <div
                  id="image-card-${img.id}"
                  data-image-card="true"
                  data-image-id="${img.id}"
                  data-selected="${isSelected}"
                  class="${styles.card} ${isSelected ? `is-selected ${styles.cardSelected}` : ''}"
                  @click=${(e: MouseEvent) => this.selectCard(img, e)}
                  @dblclick=${() => this.openCardFullPage(img)}
                >
                  <div class="${styles.thumbStage}">
                    ${this.renderCardMedia(img, styles.thumbImg)}
                    ${isSelected
                      ? html`<div class="${styles.selectedCheck}">${renderIcon('check', '', 13)}</div>`
                      : nothing}
                    <div class="${styles.starWrap}">
                      <button
                        id="star-btn-${img.id}"
                        class="${styles.starBtn} ${img.isFavorite ? styles.starBtnActive : ''}"
                        title="${img.isFavorite ? 'Remove Favorite' : 'Mark as Favorite'}"
                        @click=${(e: Event) => this.handleToggleFavorite(img.id, e)}
                        @dblclick=${(e: Event) => e.stopPropagation()}
                      >
                        ${renderIcon('star', '', 14)}
                      </button>
                    </div>
                    ${this.renderCardOverlayInfo(img)}
                  </div>
                </div>
              `;
            }
          )}
        </div>
        <div
          class="${styles.virtualSpacer}"
          aria-hidden="true"
          style="height: ${win.bottomSpacerPx}px"
        ></div>
      </div>
    `;
  }

  private renderMasonryLayout(
    displayed: ImageCardItem[],
    gridColumns: number,
    epoch: number
  ) {
    const selectedId = this.inspectorState.value.selectedImageId;
    const selectedIdsSet = new Set(this.selectionState.value.selectedIds);
    const colCount = this.getEffectiveGridColumns(gridColumns);
    const visibleLimit =
      this.viewportHeight > 0
        ? Math.min(
            displayed.length,
            Math.max(
              INITIAL_FALLBACK_WINDOW,
              Math.ceil(((this.viewportScrollTop + this.viewportHeight * 2.5) / 220) * colCount)
            )
          )
        : displayed.length;

    const win: VirtualWindow = {
      startIndex: 0,
      endIndex: visibleLimit,
      startRow: 0,
      endRow: Math.ceil(visibleLimit / colCount),
      totalRows: Math.ceil(displayed.length / colCount),
      colCount,
      rowHeightPx: 220,
      cardHeightPx: 204,
      gapPx: 16,
      totalContentHeight: Math.ceil(displayed.length / colCount) * 220,
      maxScrollTop: 0,
      clampedScrollTop: this.viewportScrollTop,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
      preloadStartIndex: 0,
      preloadEndIndex: Math.min(displayed.length, visibleLimit + colCount * 4),
    };
    this.lastVirtualWindow = win;
    this.scheduleThumbnailWindow(displayed, win, epoch);
    const slice = displayed.slice(0, visibleLimit);

    return html`
      <div class="${styles.masonryContainer}" data-columns="${colCount}">
        ${repeat(
          slice,
          (img) => img.id,
          (img) => {
            const isSelected =
              selectedIdsSet.size > 0
                ? selectedIdsSet.has(img.id)
                : selectedId === img.id;
            const aspectStyle =
              img.width && img.height ? `aspect-ratio: ${img.width} / ${img.height};` : '';
            return html`
              <div
                id="image-card-${img.id}"
                data-image-card="true"
                data-image-id="${img.id}"
                data-selected="${isSelected}"
                class="${styles.card} ${styles.masonryCard} ${isSelected
                  ? `is-selected ${styles.cardSelected}`
                  : ''}"
                @click=${(e: MouseEvent) => this.selectCard(img, e)}
                @dblclick=${() => this.openCardFullPage(img)}
              >
                <div class="${styles.thumbStage}" style="${aspectStyle}">
                  ${this.renderCardMedia(img, styles.masonryImg)}
                  ${isSelected
                    ? html`<div class="${styles.selectedCheck}">${renderIcon('check', '', 13)}</div>`
                    : nothing}
                  <div class="${styles.starWrap}">
                    <button
                      id="star-btn-${img.id}"
                      class="${styles.starBtn} ${img.isFavorite ? styles.starBtnActive : ''}"
                      title="${img.isFavorite ? 'Remove Favorite' : 'Mark as Favorite'}"
                      @click=${(e: Event) => this.handleToggleFavorite(img.id, e)}
                      @dblclick=${(e: Event) => e.stopPropagation()}
                    >
                      ${renderIcon('star', '', 14)}
                    </button>
                  </div>
                  ${this.renderCardOverlayInfo(img)}
                </div>
              </div>
            `;
          }
        )}
      </div>
    `;
  }

  private renderListLayout(displayed: ImageCardItem[], epoch: number) {
    const selectedId = this.inspectorState.value.selectedImageId;
    const selectedIdsSet = new Set(this.selectionState.value.selectedIds);
    const win = this.computeListWindow(displayed.length);
    this.scheduleThumbnailWindow(displayed, win, epoch);
    const slice = displayed.slice(win.startIndex, win.endIndex);

    return html`
      <div class="${styles.listContainer}">
        <div class="${styles.listHeader}">
          <div>Name</div>
          <div>Folder</div>
          <div>Dimensions</div>
          <div>Format</div>
          <div class="${styles.listAlignRight}">Favorite</div>
        </div>
        <div
          class="${styles.virtualSpacer}"
          aria-hidden="true"
          style="height: ${win.topSpacerPx}px"
        ></div>
        <div class="${styles.listRows}">
          ${repeat(
            slice,
            (img) => img.id,
            (img) => {
              const isSelected =
                selectedIdsSet.size > 0
                  ? selectedIdsSet.has(img.id)
                  : selectedId === img.id;
              return html`
                <div
                  id="image-card-${img.id}"
                  data-image-card="true"
                  data-image-id="${img.id}"
                  data-selected="${isSelected}"
                  class="${styles.listRow} ${isSelected ? `is-selected ${styles.listRowSelected}` : ''}"
                  @click=${(e: MouseEvent) => this.selectCard(img, e)}
                  @dblclick=${() => this.openCardFullPage(img)}
                >
                  <div class="${styles.listNameCell}">
                    <div class="${styles.listThumb}">
                      ${this.renderCardMedia(img, styles.listThumbImg)}
                    </div>
                    <div class="${styles.cardTitle}">${img.name}</div>
                  </div>
                  <div>
                    <span class="${styles.listFolderPill}">
                      ${img.subfolderName || img.folderName || 'Root'}
                    </span>
                  </div>
                  <div class="${styles.countMono}">${img.dimensions}</div>
                  <div><span class="${styles.formatBadge}">${img.format}</span></div>
                  <div class="${styles.listAlignRight}">
                    <button
                      id="star-btn-${img.id}"
                      class="${styles.starBtn} ${img.isFavorite ? styles.starBtnActive : ''}"
                      title="${img.isFavorite ? 'Remove Favorite' : 'Mark as Favorite'}"
                      @click=${(e: Event) => this.handleToggleFavorite(img.id, e)}
                      @dblclick=${(e: Event) => e.stopPropagation()}
                    >
                      ${renderIcon('star', '', 15)}
                    </button>
                  </div>
                </div>
              `;
            }
          )}
        </div>
        <div
          class="${styles.virtualSpacer}"
          aria-hidden="true"
          style="height: ${win.bottomSpacerPx}px"
        ></div>
      </div>
    `;
  }
}
