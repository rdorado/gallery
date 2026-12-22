import { LitElement, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import type { DetectedImageFormat, ImageCardItem } from '../../../shared/types/domain.js';
import { renderIcon } from '../../components/Icon/Icon.js';
import { platformBridge, resolveImageSrc } from '../../services/bridge.js';
import { galleryStore } from '../../stores/galleryStore.js';
import { inspectorStore } from '../../stores/inspectorStore.js';
import { libraryStore } from '../../stores/libraryStore.js';
import { StoreController } from '../../stores/storeController.js';
import { uiStore } from '../../stores/uiStore.js';
import './LightboxModal.js';
import styles from './ImageInspector.module.css';

@customElement('image-inspector')
export class ImageInspector extends LitElement {
  @state() private gallerySearchQuery = '';
  @state() private tagInputQuery = '';
  @state() private isResizing = false;
  @state() private detectedFormatMap: Record<string, DetectedImageFormat> = {};

  private resizeStartX = 0;
  private resizeStartWidth = 320;
  private inFlightFormatKeys = new Set<string>();

  private uiState = new StoreController(this, uiStore, (s) => ({
    inspectorWidth: s.inspectorWidth,
  }));

  private inspectorState = new StoreController(this, inspectorStore, (s) => ({
    selectedImage: s.selectedImage,
    isVisible: s.isVisible,
    rotationDeg: s.rotationDeg,
    isCoverFit: s.isCoverFit,
    isFullPageOpen: s.isFullPageOpen,
  }));

  private galleryState = new StoreController(this, galleryStore, (s) => ({
    galleries: s.galleries,
    imageGalleriesMap: s.imageGalleriesMap,
    imageTagsMap: s.imageTagsMap,
  }));

  protected createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('image-selected', this.handleImageSelected as EventListener);
    window.addEventListener('images-updated', this.handleImagesUpdated as EventListener);
    window.addEventListener('toggle-inspector', this.handleToggleInspector);
    window.addEventListener('toggle-favorite', this.handleToggleFavorite as EventListener);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('gallery-created', this.handleGalleryCreated as EventListener);
    window.addEventListener('gallery-updated', this.handleGalleryUpdated as EventListener);
    window.addEventListener('gallery-deleted', this.handleGalleryDeleted as EventListener);
    void galleryStore.getState().loadGalleries();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('image-selected', this.handleImageSelected as EventListener);
    window.removeEventListener('images-updated', this.handleImagesUpdated as EventListener);
    window.removeEventListener('toggle-inspector', this.handleToggleInspector);
    window.removeEventListener('toggle-favorite', this.handleToggleFavorite as EventListener);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('gallery-created', this.handleGalleryCreated as EventListener);
    window.removeEventListener('gallery-updated', this.handleGalleryUpdated as EventListener);
    window.removeEventListener('gallery-deleted', this.handleGalleryDeleted as EventListener);
    this.stopResizing();
  }

  private handleResizeStart = (e: MouseEvent) => {
    if (e.button !== 0 || !this.inspectorState.value.isVisible) return;
    e.preventDefault();
    this.isResizing = true;
    this.resizeStartX = e.clientX;
    this.resizeStartWidth = this.uiState.value.inspectorWidth;
    window.addEventListener('mousemove', this.handleResizeMove);
    window.addEventListener('mouseup', this.handleResizeEnd);
  };

  private handleResizeMove = (e: MouseEvent) => {
    if (!this.isResizing) return;
    const delta = this.resizeStartX - e.clientX;
    uiStore.getState().setInspectorWidth(this.resizeStartWidth + delta);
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

  private handleImageSelected = (e: CustomEvent<{ image?: ImageCardItem }>) => {
    if (e.detail?.image) {
      inspectorStore.getState().selectImage(e.detail.image, true);
    }
  };

  private handleImagesUpdated = (e: CustomEvent<{ images?: ImageCardItem[] }>) => {
    if (Array.isArray(e.detail?.images)) {
      libraryStore.getState().mergeImages(e.detail.images);
    }
  };

  private handleToggleInspector = () => {
    inspectorStore.getState().toggleVisible();
  };

  private handleToggleFavorite = (e: CustomEvent<{ imageId?: string; isFavorite?: boolean }>) => {
    const selected = inspectorStore.getState().selectedImage;
    if (selected && e.detail?.imageId === selected.id) {
      inspectorStore.setState({
        selectedImage: {
          ...selected,
          isFavorite: e.detail.isFavorite ?? !selected.isFavorite,
        },
      });
    }
  };

  private handleGalleryCreated = (e: CustomEvent<{ gallery?: { id?: string; name: string } }>) => {
    const name = e.detail?.gallery?.name;
    if (!name) return;
    const current = galleryStore.getState().galleries;
    if (!current.some((g) => g.name === name)) {
      galleryStore.getState().setGalleries([
        ...current,
        {
          id: e.detail.gallery?.id || `gal-${Date.now()}`,
          name,
          itemCount: 0,
          colorClass: 'text-indigo-400',
        },
      ]);
    }
  };

  private handleGalleryUpdated = (e: CustomEvent<{ oldName?: string; newName?: string }>) => {
    const { oldName, newName } = e.detail || {};
    if (!oldName || !newName) return;
    const target = galleryStore.getState().galleries.find((g) => g.name === oldName);
    if (target) {
      galleryStore.getState().renameGallery(target.id, newName);
    }
  };

  private handleGalleryDeleted = (e: CustomEvent<{ galleryName?: string }>) => {
    const galleryName = e.detail?.galleryName;
    if (!galleryName) return;
    const target = galleryStore.getState().galleries.find((g) => g.name === galleryName);
    if (target) {
      galleryStore.getState().deleteGallery(target.id);
    }
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (!inspectorStore.getState().isFullPageOpen) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    if (this.querySelector('[role="dialog"]')) return;

    if (e.key === 'Escape') {
      inspectorStore.getState().closeFullPage();
    } else if (e.key === 'ArrowLeft') {
      inspectorStore.getState().navigateImage('prev');
    } else if (e.key === 'ArrowRight') {
      inspectorStore.getState().navigateImage('next');
    } else if (e.key === 'r' || e.key === 'R') {
      inspectorStore.getState().rotate90();
    } else if (e.key === 'f' || e.key === 'F') {
      inspectorStore.getState().toggleFlipH();
    }
  };

  private getFormatCacheKey(img: ImageCardItem): string {
    return `${img.id}:${img.sizeBytes ?? 0}:${Math.round(img.mtimeMs ?? 0)}`;
  }

  private ensureFormatDetected(img: ImageCardItem | null): void {
    if (!img) return;
    if (img.src.startsWith('blob:') || img.src.startsWith('data:')) return;
    const cacheKey = this.getFormatCacheKey(img);
    if (this.detectedFormatMap[cacheKey] || this.inFlightFormatKeys.has(cacheKey)) {
      return;
    }
    this.inFlightFormatKeys.add(cacheKey);
    void platformBridge
      .detectImageFormat({
        id: img.id,
        absolutePath: img.absolutePath,
        relativePath: img.relativePath || img.src,
      })
      .then((res) => {
        this.inFlightFormatKeys.delete(cacheKey);
        if (!this.isConnected) return;
        this.detectedFormatMap = {
          ...this.detectedFormatMap,
          [cacheKey]: res || { format: 'Unknown', source: 'unknown' },
        };
      })
      .catch(() => {
        this.inFlightFormatKeys.delete(cacheKey);
        if (!this.isConnected) return;
        this.detectedFormatMap = {
          ...this.detectedFormatMap,
          [cacheKey]: { format: 'Unknown', source: 'unknown' },
        };
      });
  }

  private getDisplayedRealFormat(img: ImageCardItem): string {
    const cacheKey = this.getFormatCacheKey(img);
    const detected = this.detectedFormatMap[cacheKey];
    if (detected?.format) {
      return detected.format;
    }
    return 'Detecting...';
  }

  private getAssignedGalleries(img: ImageCardItem): string[] {
    const fromStore = this.galleryState.value.imageGalleriesMap[img.id];
    if (fromStore) return fromStore;
    if (Array.isArray(img.galleries)) return img.galleries;
    return [];
  }

  private getAvailableGalleryNames(img: ImageCardItem): string[] {
    const names = new Set(this.galleryState.value.galleries.map((g) => g.name));
    for (const g of this.getAssignedGalleries(img)) {
      names.add(g);
    }
    return Array.from(names);
  }

  private updateGalleries(img: ImageCardItem, nextGalleries: string[]) {
    const { added, removed } = galleryStore.getState().setImageGalleries(img, nextGalleries);
    inspectorStore.setState({
      selectedImage: { ...img, galleries: [...nextGalleries] },
    });

    window.dispatchEvent(
      new CustomEvent('image-galleries-updated', {
        detail: {
          imageId: img.id,
          galleries: nextGalleries,
          addedGalleries: added,
          removedGalleries: removed,
        },
        bubbles: true,
        composed: true,
      })
    );
  }

  private handleAddSearchedGallery() {
    const img = this.inspectorState.value.selectedImage;
    const query = this.gallerySearchQuery.trim();
    if (!img || !query) return;

    const currentGalleries = galleryStore.getState().galleries;
    const matched = currentGalleries.find((g) => g.name.toLowerCase() === query.toLowerCase());
    const targetName = matched ? matched.name : query;
    if (!matched) {
      galleryStore.getState().createGallery(targetName);
    }

    const assigned = this.getAssignedGalleries(img);
    if (!assigned.some((g) => g.toLowerCase() === targetName.toLowerCase())) {
      this.updateGalleries(img, [...assigned, targetName]);
    }
    this.gallerySearchQuery = '';
  }

  private toggleGallery(img: ImageCardItem, galleryName: string) {
    const assigned = this.getAssignedGalleries(img);
    if (assigned.includes(galleryName)) {
      this.updateGalleries(
        img,
        assigned.filter((g) => g !== galleryName)
      );
    } else {
      this.updateGalleries(img, [...assigned, galleryName]);
    }
  }

  private getTags(img: ImageCardItem): string[] {
    const tags: string[] = [];
    if (img.folderName) tags.push(img.folderName.toLowerCase().replace(/\s+/g, ''));
    if (img.subfolderName) tags.push(img.subfolderName.toLowerCase().replace(/\s+/g, ''));
    if (img.format) tags.push(img.format.toLowerCase());

    const baseName = img.name
      .replace(/\.[^/.]+$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    if (baseName && baseName.length <= 15 && !tags.includes(baseName)) {
      tags.push(baseName);
    }

    const customTags =
      galleryStore.getState().imageTagsMap[img.id] ||
      this.galleryState.value.imageTagsMap[img.id] ||
      img.tags ||
      [];
    for (const tag of customTags) {
      if (tag && !tags.includes(tag)) {
        tags.push(tag);
      }
    }

    return Array.from(new Set(tags.filter(Boolean)));
  }

  private async handleAddTag() {
    const img = this.inspectorState.value.selectedImage;
    const rawTag = this.tagInputQuery.trim().replace(/^#/, '');
    if (!img || !rawTag) return;

    const currentTags = this.getTags(img);
    if (!currentTags.includes(rawTag)) {
      await galleryStore.getState().addImageTag(rawTag, img);
      const updatedTags = this.getTags({
        ...img,
        tags: galleryStore.getState().imageTagsMap[img.id],
      });
      inspectorStore.setState({
        selectedImage: {
          ...img,
          tags: galleryStore.getState().imageTagsMap[img.id],
        },
      });
      window.dispatchEvent(
        new CustomEvent('image-tags-updated', {
          detail: { imageId: img.id, tags: updatedTags },
          bubbles: true,
          composed: true,
        })
      );
    }
    this.tagInputQuery = '';
  }

  private async handleRemoveTag(tagToRemove: string) {
    const img = this.inspectorState.value.selectedImage;
    if (!img) return;

    await galleryStore.getState().removeImageTag(tagToRemove, img.id);
    const updatedCustomTags = galleryStore.getState().imageTagsMap[img.id] || [];
    const updatedSelected = { ...img, tags: updatedCustomTags };
    inspectorStore.setState({ selectedImage: updatedSelected });

    window.dispatchEvent(
      new CustomEvent('image-tags-updated', {
        detail: { imageId: img.id, tags: this.getTags(updatedSelected) },
        bubbles: true,
        composed: true,
      })
    );
  }

  private async toggleFavorite(e: Event) {
    e.stopPropagation();
    const img = this.inspectorState.value.selectedImage;
    if (!img) return;

    const nextFav = !img.isFavorite;
    inspectorStore.setState({ selectedImage: { ...img, isFavorite: nextFav } });

    window.dispatchEvent(
      new CustomEvent('toggle-favorite', {
        detail: { imageId: img.id, isFavorite: nextFav, image: img },
        bubbles: true,
        composed: true,
      })
    );

    await libraryStore.getState().toggleFavorite(img.id, nextFav, img);
  }

  render() {
    const state = this.inspectorState.value;
    const { inspectorWidth } = this.uiState.value;
    const isCollapsed = !state.isVisible;

    const img = state.selectedImage;
    const assignedGalleries = img ? this.getAssignedGalleries(img) : [];
    const availableGalleryNames = img ? this.getAvailableGalleryNames(img) : [];
    const galleryQuery = this.gallerySearchQuery.trim().toLowerCase();
    const matchingGalleries = galleryQuery
      ? availableGalleryNames.filter((g) => g.toLowerCase().includes(galleryQuery))
      : [];
    const tags = img ? this.getTags(img) : [];
    if (img && !isCollapsed) {
      this.ensureFormatDetected(img);
    }
    const realFormat = img ? this.getDisplayedRealFormat(img) : '';

    return html`
      <aside
        id="inspector-panel"
        class="${styles.panel} custom-scrollbar ${isCollapsed
          ? `is-collapsed ${styles.panelCollapsed}`
          : ''} ${this.isResizing ? styles.panelResizing : ''}"
        style="${isCollapsed ? '' : `width: ${inspectorWidth}px;`}"
      >
        ${isCollapsed
          ? nothing
          : html`
              <div
                id="inspector-resize-handle"
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize Details"
                class="${styles.resizeHandle} ${this.isResizing ? styles.resizeHandleActive : ''}"
                @mousedown=${this.handleResizeStart}
              ></div>
            `}

        <div class="${styles.header}">
          ${isCollapsed
            ? nothing
            : html`
                <div class="${styles.headerTitleWrap}">
                  <span class="${styles.headerIcon}">${renderIcon('info', '', 15)}</span>
                  <span class="${styles.headerTitle}">Details</span>
                </div>
              `}
          <button
            id="close-inspector-btn"
            class="${styles.iconBtn}"
            title="${isCollapsed ? 'Expand Details' : 'Collapse Details'}"
            @click=${() => inspectorStore.getState().toggleVisible()}
          >
            ${renderIcon(isCollapsed ? 'chevron-left' : 'chevron-right', '', 15)}
          </button>
        </div>

        ${isCollapsed
          ? nothing
          : !img
          ? html`
              <div class="${styles.emptyState}">
                ${renderIcon('info', '', 42)}
                <p class="${styles.emptyTitle}">No Image Selected</p>
                <p class="${styles.emptyText}">
                  Select an image from the gallery to view its properties and metadata.
                </p>
              </div>
            `
          : html`
              <div class="${styles.body}">
                <div class="${styles.previewSection}">
                  <div
                    class="${styles.previewFrame}"
                    title="Click to view full page"
                    @click=${() => inspectorStore.getState().openFullPage()}
                  >
                    <img
                      id="inspector-image-preview"
                      src="${resolveImageSrc(img.src)}"
                      alt="${img.name}"
                      class="${styles.previewImg} ${state.isCoverFit
                        ? `object-cover ${styles.previewCover}`
                        : styles.previewContain}"
                      style="transform: rotate(${state.rotationDeg}deg)"
                    />
                    <div class="${styles.previewGradient}"></div>
                    <div class="${styles.previewCaption}">
                      <h4 class="${styles.previewTitle}">${img.name}</h4>
                      <p class="${styles.previewSubtitle}">
                        ${img.dimensions || '1920 × 1080'} • ${img.folderName || 'Collection'}
                      </p>
                    </div>

                    <div
                      class="${styles.overlayToolbar}"
                      @click=${(e: Event) => e.stopPropagation()}
                    >
                      <button
                        id="inspector-favorite-btn"
                        class="${styles.overlayBtn} ${img.isFavorite ? styles.overlayFavBtnActive : ''}"
                        title="${img.isFavorite ? 'Remove Favorite' : 'Add Favorite'}"
                        @click=${this.toggleFavorite}
                      >
                        ${renderIcon('star', '', 15)}
                      </button>
                      <button
                        id="full-page-btn"
                        class="${styles.overlayBtn} ${styles.overlayPrimaryBtn}"
                        title="Full Page View"
                        @click=${() => inspectorStore.getState().openFullPage()}
                      >
                        ${renderIcon('expand', '', 15)}
                      </button>
                    </div>
                  </div>
                </div>

                <!-- File Properties Section -->
                <div class="${styles.card}" id="inspector-properties-card">
                  <div class="${styles.cardHeader}">
                    <span class="${styles.cardTitleGroup}">
                      <span class="${styles.accentIcon}">${renderIcon('info', '', 14)}</span>
                      <span>Properties</span>
                    </span>
                  </div>
                  <div class="${styles.propRow}">
                    <span class="${styles.propLabel}">Format</span>
                    <span id="inspector-real-format" class="${styles.propValueMono}">
                      ${realFormat}
                    </span>
                  </div>
                </div>

                <!-- Galleries Section -->
                <div class="${styles.card}">
                  <div class="${styles.cardHeader}">
                    <span class="${styles.cardTitleGroup}">
                      <span class="${styles.accentIcon}">${renderIcon('layers', '', 14)}</span>
                      <span>Galleries</span>
                    </span>
                    <span id="inspector-galleries-count" class="${styles.countBadge}">
                      ${assignedGalleries.length}
                    </span>
                  </div>

                  <div id="assigned-galleries-list" class="${styles.pillWrap}">
                    ${assignedGalleries.length === 0
                      ? html`<span class="${styles.emptyHint}">No galleries assigned</span>`
                      : assignedGalleries.map((g) => {
                          const safeId = g.toLowerCase().replace(/[^a-z0-9]/g, '-');
                          return html`
                            <span id="assigned-gallery-${safeId}" class="${styles.chip}">
                              <span>${g}</span>
                              <button
                                id="remove-gallery-btn-${safeId}"
                                class="${styles.chipRemoveBtn}"
                                title="Remove from ${g}"
                                @click=${() =>
                                  this.updateGalleries(
                                    img,
                                    assignedGalleries.filter((item) => item !== g)
                                  )}
                              >
                                ${renderIcon('close', '', 12)}
                              </button>
                            </span>
                          `;
                        })}
                  </div>

                  <div class="${styles.inputSection}">
                    <div class="${styles.inputRow}">
                      <div class="${styles.searchWrap}">
                        <span class="${styles.searchIcon}">${renderIcon('search', '', 13)}</span>
                        <input
                          id="gallery-search-input"
                          type="text"
                          class="${styles.input} ${styles.inputWithIcon}"
                          placeholder="Search or add gallery..."
                          .value=${this.gallerySearchQuery}
                          @input=${(e: Event) =>
                            (this.gallerySearchQuery = (e.target as HTMLInputElement).value)}
                          @keydown=${(e: KeyboardEvent) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              this.handleAddSearchedGallery();
                            }
                          }}
                        />
                      </div>
                      ${this.gallerySearchQuery.trim()
                        ? html`
                            <button
                              id="search-add-gallery-btn"
                              class="${styles.addBtn}"
                              title="Add gallery to selected image"
                              @click=${() => this.handleAddSearchedGallery()}
                            >
                              ${renderIcon('plus', '', 13)}
                              <span>Add</span>
                            </button>
                          `
                        : nothing}
                    </div>

                    <div id="available-galleries-list">
                      ${!galleryQuery
                        ? nothing
                        : matchingGalleries.length === 0
                          ? html`
                              <div class="${styles.emptyHint}">
                                No matching gallery. Press Enter or click Add to create.
                              </div>
                            `
                          : html`
                              <div class="${styles.availableList} custom-scrollbar">
                                ${matchingGalleries.map((gal) => {
                                  const isAssigned = assignedGalleries.includes(gal);
                                  const safeId = gal.toLowerCase().replace(/[^a-z0-9]/g, '-');
                                  return html`
                                    <button
                                      id="toggle-gallery-btn-${safeId}"
                                      class="${styles.availableItem} ${isAssigned
                                        ? styles.availableItemAssigned
                                        : ''}"
                                      @click=${() => this.toggleGallery(img, gal)}
                                    >
                                      <span>${gal}</span>
                                      ${renderIcon(isAssigned ? 'check' : 'plus', '', 13)}
                                    </button>
                                  `;
                                })}
                              </div>
                            `}
                    </div>
                  </div>
                </div>

                <!-- Tags Section -->
                <div class="${styles.card}">
                  <div class="${styles.cardHeader}">
                    <span class="${styles.cardTitleGroup}">
                      <span class="${styles.accentIcon}">${renderIcon('tag', '', 14)}</span>
                      <span>Assigned Tags</span>
                    </span>
                    <span id="inspector-tags-count" class="${styles.countBadge}">
                      ${tags.length}
                    </span>
                  </div>

                  <div class="${styles.inputRow}">
                    <input
                      id="tag-input"
                      type="text"
                      class="${styles.input}"
                      placeholder="Add tag..."
                      .value=${this.tagInputQuery}
                      @input=${(e: Event) =>
                        (this.tagInputQuery = (e.target as HTMLInputElement).value)}
                      @keydown=${(e: KeyboardEvent) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void this.handleAddTag();
                        }
                      }}
                    />
                    <button
                      id="add-tag-btn"
                      class="${styles.addBtn}"
                      title="Add tag to selected image"
                      @click=${() => void this.handleAddTag()}
                    >
                      ${renderIcon('plus', '', 13)}
                      <span>Add</span>
                    </button>
                  </div>

                  <div id="inspector-tags" class="${styles.pillWrap}">
                    ${tags.length === 0
                      ? html`<span class="${styles.emptyHint}">No tags assigned</span>`
                      : tags.map((tag) => {
                          const safeTagId = tag.toLowerCase().replace(/[^a-z0-9]/g, '-');
                          return html`
                            <span id="tag-item-${safeTagId}" class="${styles.chip}">
                              <span>#${tag}</span>
                              <button
                                id="remove-tag-btn-${safeTagId}"
                                class="${styles.chipRemoveBtn}"
                                title="Remove tag"
                                @click=${() => void this.handleRemoveTag(tag)}
                              >
                                ${renderIcon('close', '', 12)}
                              </button>
                            </span>
                          `;
                        })}
                  </div>
                </div>
              </div>
            `}

        <lightbox-modal></lightbox-modal>
      </aside>
    `;
  }
}
