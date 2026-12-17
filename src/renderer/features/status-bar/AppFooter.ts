import { LitElement, html } from 'lit';
import { customElement } from 'lit/decorators.js';
import { formatTotalByteSize, selectFilteredImages } from '../../services/imageSelector.js';
import { galleryStore } from '../../stores/galleryStore.js';
import { libraryStore } from '../../stores/libraryStore.js';
import { StoreController } from '../../stores/storeController.js';
import { uiStore } from '../../stores/uiStore.js';
import styles from './AppFooter.module.css';

@customElement('app-footer')
export class AppFooter extends LitElement {
  private uiState = new StoreController(this, uiStore, (s) => ({
    layoutMode: s.layoutMode,
    sortOption: s.sortOption,
    searchQuery: s.searchQuery,
    tagFilters: s.tagFilters,
    tagInputFilter: s.tagInputFilter,
    gridColumns: s.gridColumns,
  }));

  private libraryState = new StoreController(this, libraryStore, (s) => ({
    allImages: s.allImages,
    totalCount: s.totalCount,
    totalSizeBytes: s.totalSizeBytes,
    hasMore: s.hasMore,
    folders: s.folders,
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
  }));

  protected createRenderRoot() {
    return this;
  }

  private getModeLabel(): string {
    switch (this.uiState.value.layoutMode) {
      case 'masonry':
        return 'Masonry';
      case 'list':
        return 'List View';
      default:
        return 'Standard Grid';
    }
  }

  render() {
    const ui = this.uiState.value;
    const lib = this.libraryState.value;
    const gal = this.galleryState.value;

    const filtered = selectFilteredImages({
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

    const isPaginatedWindow = lib.hasMore || lib.totalCount > lib.allImages.length;
    const folderSum = lib.folders.reduce((sum, f) => sum + (f.itemCount || 0), 0);
    const totalCount = Math.max(lib.allImages.length, lib.totalCount || 0, folderSum);
    const filteredCount = isPaginatedWindow ? lib.totalCount : filtered.length;
    const sizeText =
      isPaginatedWindow && lib.totalSizeBytes > 0
        ? lib.totalSizeBytes < 1024 * 1024
          ? `${Math.round(lib.totalSizeBytes / 1024)} KB`
          : `${(lib.totalSizeBytes / (1024 * 1024)).toFixed(1)} MB`
        : formatTotalByteSize(filtered);

    return html`
      <footer class="${styles.footer}">
        <div class="${styles.group}">
          <span id="status-total-count">Total: ${totalCount} items</span>
          <span class="${styles.dot}">•</span>
          <span id="status-filtered-count">Filtered: ${filteredCount}</span>
          <span class="${styles.dot}">•</span>
          <span id="status-total-size">Total Size: ${sizeText}</span>
        </div>

        <div class="${styles.group}">
          <div class="${styles.sliderWrap}">
            <span>Grid Size:</span>
            <input
              id="grid-size-slider"
              type="range"
              min="2"
              max="6"
              step="1"
              .value=${String(ui.gridColumns)}
              class="${styles.slider}"
              title="Columns (${ui.gridColumns})"
              @input=${(e: Event) => {
                const val = Number((e.target as HTMLInputElement).value);
                uiStore.getState().setGridColumns(val);
              }}
            />
          </div>
          <span>Mode: ${this.getModeLabel()}</span>
          <span class="${styles.appBadge}">Gallery Desktop</span>
        </div>
      </footer>
    `;
  }
}
