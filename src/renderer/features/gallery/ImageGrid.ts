import { LitElement, html, nothing } from 'lit';
import { customElement } from 'lit/decorators.js';
import type { ImageCardItem, SortOption, ViewMode } from '../../../shared/types/domain.js';
import { renderIcon } from '../../components/Icon/Icon.js';
import { resolveImageSrc } from '../../services/bridge.js';
import { selectFilteredImages } from '../../services/imageSelector.js';
import { galleryStore } from '../../stores/galleryStore.js';
import { inspectorStore } from '../../stores/inspectorStore.js';
import { libraryStore } from '../../stores/libraryStore.js';
import { StoreController } from '../../stores/storeController.js';
import { uiStore } from '../../stores/uiStore.js';
import styles from './ImageGrid.module.css';

@customElement('image-grid')
export class ImageGrid extends LitElement {
  private uiState = new StoreController(this, uiStore, (s) => ({
    layoutMode: s.layoutMode,
    sortOption: s.sortOption,
    searchQuery: s.searchQuery,
    formatFilter: s.formatFilter,
    tagFilters: s.tagFilters,
    tagInputFilter: s.tagInputFilter,
    gridColumns: s.gridColumns,
  }));

  private libraryState = new StoreController(this, libraryStore, (s) => ({
    allImages: s.allImages,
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

  private inspectorState = new StoreController(this, inspectorStore, (s) => ({
    selectedImageId: s.selectedImage?.id ?? null,
  }));

  protected createRenderRoot() {
    return this;
  }

  public get allImages(): ImageCardItem[] {
    return libraryStore.getState().allImages;
  }

  public set allImages(images: ImageCardItem[]) {
    libraryStore.getState().setAllImages(images);
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('folder-selected', this.handleFolderSelected as EventListener);
    window.addEventListener('toggle-favorite', this.handleToggleFavoriteEvent as EventListener);
    window.addEventListener(
      'image-galleries-updated',
      this.handleImageGalleriesUpdated as EventListener
    );
    window.addEventListener('layout-mode-changed', this.handleLayoutModeChanged as EventListener);
    window.addEventListener('search-query-changed', this.handleSearchQueryChanged as EventListener);
    window.addEventListener('tag-filter-changed', this.handleTagFilterChanged as EventListener);
    window.addEventListener('image-tags-updated', this.handleImageTagsUpdated);

    void libraryStore.getState().loadImages();
    void galleryStore.getState().loadGalleryRelations();
    void galleryStore.getState().loadAllTags();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('folder-selected', this.handleFolderSelected as EventListener);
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

    libraryStore.getState().setSelection({
      activeView,
      folderId: detail.folderId ?? null,
      subfolderId: detail.subfolderId ?? null,
      folderName: detail.folderName ?? null,
      subfolderName: detail.subfolderName ?? null,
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

    if (Array.isArray(detail.images) && detail.images.length > 0) {
      libraryStore.getState().mergeImages(detail.images);
    }

    if (activeView === 'folder' && detail.folderName) {
      void libraryStore.getState().loadImages(detail.folderName, detail.subfolderName);
    } else if (activeView !== 'favorites') {
      void libraryStore.getState().loadImages();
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

  private selectCard(image: ImageCardItem) {
    inspectorStore.getState().selectImage(image, true);
    window.dispatchEvent(
      new CustomEvent('image-selected', {
        detail: { image },
        bubbles: true,
        composed: true,
      })
    );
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
      formatFilter: ui.formatFilter,
      tagFilters: ui.tagFilters,
      tagInputFilter: ui.tagInputFilter,
      sortOption: ui.sortOption,
    });

    return html`
      <main class="${styles.main}">
        <div class="${styles.subheader}">
          <div class="${styles.titleGroup}">
            <span id="current-folder-title" class="${styles.folderTitle}">
              ${this.getCurrentTitle()}
            </span>
            <span class="${styles.dot}">•</span>
            <span id="current-item-count">
              Showing ${displayed.length} of ${displayed.length} items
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

        <div class="${styles.scrollArea} custom-scrollbar">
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
              ? this.renderMasonryLayout(displayed, ui.gridColumns)
              : ui.layoutMode === 'list'
                ? this.renderListLayout(displayed)
                : this.renderGridLayout(displayed, ui.gridColumns)}
        </div>
      </main>
    `;
  }

  private renderGridLayout(displayed: ImageCardItem[], gridColumns: number) {
    const selectedId = this.inspectorState.value.selectedImageId;

    return html`
      <div class="${styles.gridContainer}" data-columns="${gridColumns}">
        ${displayed.map((img) => {
          const isSelected = selectedId === img.id;
          return html`
            <div
              id="image-card-${img.id}"
              data-image-card="true"
              data-selected="${isSelected}"
              class="${styles.card} ${isSelected ? `is-selected ${styles.cardSelected}` : ''}"
              @click=${() => this.selectCard(img)}
            >
              <div class="${styles.thumbStage}">
                <img
                  src="${resolveImageSrc(img.src)}"
                  alt="${img.name}"
                  class="${styles.thumbImg}"
                  loading="lazy"
                />
                ${isSelected
                  ? html`<div class="${styles.selectedCheck}">${renderIcon('check', '', 13)}</div>`
                  : nothing}
                <div class="${styles.starWrap}">
                  <button
                    id="star-btn-${img.id}"
                    class="${styles.starBtn} ${img.isFavorite ? styles.starBtnActive : ''}"
                    title="${img.isFavorite ? 'Remove Favorite' : 'Mark as Favorite'}"
                    @click=${(e: Event) => this.handleToggleFavorite(img.id, e)}
                  >
                    ${renderIcon('star', '', 14)}
                  </button>
                </div>
                <div class="${styles.dimensionsBadge}">${img.dimensions}</div>
              </div>
              <div class="${styles.cardMeta}">
                <div class="${styles.cardTitle}">${img.name}</div>
                <div class="${styles.cardSub}">
                  <span>${img.folderName}</span>
                  <span class="${styles.formatBadge}">${img.format}</span>
                </div>
              </div>
            </div>
          `;
        })}
      </div>
    `;
  }

  private renderMasonryLayout(displayed: ImageCardItem[], gridColumns: number) {
    const selectedId = this.inspectorState.value.selectedImageId;

    return html`
      <div class="${styles.masonryContainer}" data-columns="${gridColumns}">
        ${displayed.map((img) => {
          const isSelected = selectedId === img.id;
          return html`
            <div
              id="image-card-${img.id}"
              data-image-card="true"
              data-selected="${isSelected}"
              class="${styles.card} ${styles.masonryCard} ${isSelected
                ? `is-selected ${styles.cardSelected}`
                : ''}"
              @click=${() => this.selectCard(img)}
            >
              <div class="${styles.thumbStage}">
                <img
                  src="${resolveImageSrc(img.src)}"
                  alt="${img.name}"
                  class="${styles.masonryImg}"
                  loading="lazy"
                />
                ${isSelected
                  ? html`<div class="${styles.selectedCheck}">${renderIcon('check', '', 13)}</div>`
                  : nothing}
                <div class="${styles.starWrap}">
                  <button
                    id="star-btn-${img.id}"
                    class="${styles.starBtn} ${img.isFavorite ? styles.starBtnActive : ''}"
                    title="${img.isFavorite ? 'Remove Favorite' : 'Mark as Favorite'}"
                    @click=${(e: Event) => this.handleToggleFavorite(img.id, e)}
                  >
                    ${renderIcon('star', '', 14)}
                  </button>
                </div>
                <div class="${styles.dimensionsBadge}">${img.dimensions}</div>
              </div>
              <div class="${styles.masonryFooter}">
                <div class="${styles.cardTitle}">${img.name}</div>
                <span class="${styles.formatBadge}">${img.format}</span>
              </div>
            </div>
          `;
        })}
      </div>
    `;
  }

  private renderListLayout(displayed: ImageCardItem[]) {
    const selectedId = this.inspectorState.value.selectedImageId;

    return html`
      <div class="${styles.listContainer}">
        <div class="${styles.listHeader}">
          <div>Name</div>
          <div>Folder</div>
          <div>Dimensions</div>
          <div>Format</div>
          <div class="${styles.listAlignRight}">Favorite</div>
        </div>
        ${displayed.map((img) => {
          const isSelected = selectedId === img.id;
          return html`
            <div
              id="image-card-${img.id}"
              data-image-card="true"
              data-selected="${isSelected}"
              class="${styles.listRow} ${isSelected ? `is-selected ${styles.listRowSelected}` : ''}"
              @click=${() => this.selectCard(img)}
            >
              <div class="${styles.listNameCell}">
                <div class="${styles.listThumb}">
                  <img
                    src="${resolveImageSrc(img.src)}"
                    alt="${img.name}"
                    class="${styles.listThumbImg}"
                    loading="lazy"
                  />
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
                >
                  ${renderIcon('star', '', 15)}
                </button>
              </div>
            </div>
          `;
        })}
      </div>
    `;
  }
}
