import { LitElement, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import type { ImageCardItem } from '../../../shared/types/domain.js';
import { renderIcon } from '../../components/Icon/Icon.js';
import '../../components/FileOpsDialog/FileOpsDialog.js';
import type { ActiveFileOpsDialog } from '../../components/FileOpsDialog/FileOpsDialog.js';
import { platformBridge, resolveImageSrc } from '../../services/bridge.js';
import { inspectorStore } from '../../stores/inspectorStore.js';
import { libraryStore } from '../../stores/libraryStore.js';
import { selectionStore } from '../../stores/selectionStore.js';
import { StoreController } from '../../stores/storeController.js';
import styles from './ImageInspector.module.css';

@customElement('lightbox-modal')
export class LightboxModal extends LitElement {
  @state() private isPanning = false;
  @state() private isImageOversized = false;
  @state() private dialogState: ActiveFileOpsDialog = null;

  private panStartX = 0;
  private panStartY = 0;
  private initialPanX = 0;
  private initialPanY = 0;
  private dragMoved = false;
  private pendingSaveSource: ImageCardItem | null = null;
  private pendingDeleteTarget: ImageCardItem | null = null;

  private inspectorState = new StoreController(this, inspectorStore, (s) => ({
    selectedImage: s.selectedImage,
    isFullPageOpen: s.isFullPageOpen,
    zoomLevel: s.zoomLevel,
    panX: s.panX,
    panY: s.panY,
    isActualSize: s.isActualSize,
    rotationDeg: s.rotationDeg,
    isFlippedH: s.isFlippedH,
    isFlippedV: s.isFlippedV,
  }));

  private libraryState = new StoreController(this, libraryStore, (s) => ({
    allImages: s.allImages,
  }));

  protected createRenderRoot() {
    return this;
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.stopPanning();
  }

  private getFileSizeLabel(img: ImageCardItem): string {
    if (img.size) return img.size;
    const fmt = (img.format || '').toUpperCase();
    if (fmt === 'SVG') return '18.4 KB';
    if (fmt === 'PNG') return '1.4 MB';
    if (fmt === 'JPG' || fmt === 'JPEG') return '842 KB';
    return '320 KB';
  }

  private updateOversizedState() {
    const imgEl = this.querySelector('#full-page-image') as HTMLImageElement | null;
    const stageEl = this.querySelector('#full-page-stage') as HTMLElement | null;
    if (!imgEl || !stageEl) {
      this.isImageOversized = false;
      return;
    }
    const naturalOverflow =
      (imgEl.naturalWidth > 0 && imgEl.naturalWidth > stageEl.clientWidth) ||
      (imgEl.naturalHeight > 0 && imgEl.naturalHeight > stageEl.clientHeight);
    const renderedRect = imgEl.getBoundingClientRect();
    const stageRect = stageEl.getBoundingClientRect();
    const renderedOverflow =
      (renderedRect.width > 0 && stageRect.width > 0 && renderedRect.width > stageRect.width) ||
      (renderedRect.height > 0 && stageRect.height > 0 && renderedRect.height > stageRect.height);

    this.isImageOversized = naturalOverflow || renderedOverflow;
  }

  private canPanImage(): boolean {
    const { zoomLevel, isActualSize } = this.inspectorState.value;
    return zoomLevel > 1 || isActualSize || this.isImageOversized;
  }

  private handlePanStart = (e: MouseEvent) => {
    if (e.button !== 0) return;
    this.updateOversizedState();
    if (!this.canPanImage()) return;

    e.preventDefault();
    e.stopPropagation();
    this.isPanning = true;
    this.dragMoved = false;
    this.panStartX = e.clientX;
    this.panStartY = e.clientY;
    this.initialPanX = this.inspectorState.value.panX;
    this.initialPanY = this.inspectorState.value.panY;

    window.addEventListener('mousemove', this.handlePanMove);
    window.addEventListener('mouseup', this.handlePanEnd);
  };

  private handlePanMove = (e: MouseEvent) => {
    if (!this.isPanning) return;
    const dx = e.clientX - this.panStartX;
    const dy = e.clientY - this.panStartY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      this.dragMoved = true;
    }
    inspectorStore.getState().setPan(this.initialPanX + dx, this.initialPanY + dy);
  };

  private handlePanEnd = () => {
    this.stopPanning();
  };

  private stopPanning() {
    if (this.isPanning) {
      this.isPanning = false;
    }
    window.removeEventListener('mousemove', this.handlePanMove);
    window.removeEventListener('mouseup', this.handlePanEnd);
  }

  private handleStageWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (e.deltaY < 0) {
      inspectorStore.getState().zoomIn();
    } else if (e.deltaY > 0) {
      inspectorStore.getState().zoomOut();
    }
  };

  private async handleToggleFavorite(img: ImageCardItem, e: Event) {
    e.stopPropagation();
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

  private openDeleteDialog(img: ImageCardItem) {
    this.pendingDeleteTarget = img;
    this.dialogState = {
      mode: 'delete',
      names: [img.name],
    };
  }

  private async executeDelete(allowPermanent: boolean) {
    const target = this.pendingDeleteTarget;
    if (!target) {
      this.dialogState = null;
      return;
    }

    this.dialogState = {
      mode: 'delete',
      names: [target.name],
      trashUnavailable: allowPermanent,
      isBusy: true,
    };

    try {
      const beforeList = [...libraryStore.getState().allImages];
      const deletedIdx = beforeList.findIndex((i) => i.id === target.id);

      const res = await platformBridge.deleteImages({
        items: [
          {
            id: target.id,
            name: target.name,
            absolutePath: target.absolutePath,
            relativePath: target.relativePath || target.src,
            folderId: target.folderId,
            folderName: target.folderName,
          },
        ],
        allowPermanent,
      });

      if (!allowPermanent && res.trashUnavailableCount > 0) {
        const msg = res.failed.find((f) => f.trashUnavailable)?.errorMessage;
        this.dialogState = {
          mode: 'delete',
          names: [target.name],
          trashUnavailable: true,
          errorMessage: msg,
        };
        return;
      }

      this.dialogState = null;
      this.pendingDeleteTarget = null;

      if (res.succeeded.length > 0) {
        selectionStore.getState().removeIds([target.id]);
        libraryStore.getState().applySyncEvent({ type: 'file-deleted', imageId: target.id });
        if (Array.isArray(res.folders)) {
          libraryStore.getState().setFolders(res.folders);
        }

        const remaining = libraryStore.getState().allImages;
        if (remaining.length === 0) {
          inspectorStore.getState().resetInspector();
        } else {
          const nextIdx = Math.min(Math.max(0, deletedIdx), remaining.length - 1);
          inspectorStore.getState().selectImage(remaining[nextIdx], false);
        }

        libraryStore
          .getState()
          .showNotification(
            allowPermanent
              ? `Permanently deleted "${target.name}".`
              : `Moved "${target.name}" to Trash.`
          );
      } else {
        const errMsg = res.failed[0]?.errorMessage || 'Unknown error';
        libraryStore.getState().showNotification(`Could not delete "${target.name}": ${errMsg}`);
      }
    } catch (err) {
      this.dialogState = null;
      this.pendingDeleteTarget = null;
      libraryStore
        .getState()
        .showNotification(`Delete failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private getParentDir(filePath?: string): string {
    if (!filePath) return '';
    const idx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
    return idx > 0 ? filePath.slice(0, idx) : '';
  }

  private async openSaveAsDialog(img: ImageCardItem) {
    this.pendingSaveSource = img;
    const [formats, detected] = await Promise.all([
      platformBridge.getSupportedSaveFormats(),
      platformBridge.detectImageFormat({
        id: img.id,
        absolutePath: img.absolutePath,
        relativePath: img.relativePath || img.src,
      }),
    ]);

    this.dialogState = {
      mode: 'save-as',
      sourceName: img.name,
      sourceFormat: detected.format,
      sourceHasAlpha: detected.hasAlpha,
      sourceIsAnimated: detected.isAnimated,
      defaultDir: this.getParentDir(img.absolutePath),
      formats,
    };
  }

  private async executeSaveAs(detail: {
    destinationDir: string;
    fileName: string;
    outputFormat: 'original' | 'jpeg' | 'png' | 'webp' | 'tiff' | 'gif' | 'avif';
    quality: number;
    confirmOverwrite: boolean;
  }) {
    const img = this.pendingSaveSource;
    if (!img || this.dialogState?.mode !== 'save-as') return;

    this.dialogState = {
      ...this.dialogState,
      isBusy: true,
      errorMessage: undefined,
    };

    try {
      const res = await platformBridge.saveImageAs({
        sourceImage: {
          id: img.id,
          name: img.name,
          absolutePath: img.absolutePath,
          relativePath: img.relativePath || img.src,
          folderId: img.folderId,
          folderName: img.folderName,
        },
        destinationDir: detail.destinationDir,
        fileName: detail.fileName,
        outputFormat: detail.outputFormat,
        quality: detail.quality,
        confirmOverwrite: detail.confirmOverwrite,
      });

      if (res.requiresOverwriteConfirmation) {
        this.dialogState = {
          ...this.dialogState,
          isBusy: false,
          requiresOverwriteConfirmation: true,
          isOriginalFile: res.isOriginalFile,
          existingPath: res.destinationPath,
          warnings: res.warnings,
        };
        return;
      }

      if (!res.success) {
        this.dialogState = {
          ...this.dialogState,
          isBusy: false,
          errorMessage: res.errorMessage || 'Failed to save image.',
          warnings: res.warnings,
        };
        return;
      }

      if (Array.isArray(res.folders)) {
        libraryStore.getState().setFolders(res.folders);
      }
      if (res.indexedImage) {
        libraryStore.getState().applySyncEvent({
          type: 'file-added',
          folderId: res.indexedImage.folderId,
          image: res.indexedImage,
        });
      }

      this.dialogState = null;
      this.pendingSaveSource = null;
      libraryStore
        .getState()
        .showNotification(`Saved image to ${res.destinationPath || detail.destinationDir}`);
    } catch (err) {
      if (this.dialogState?.mode === 'save-as') {
        this.dialogState = {
          ...this.dialogState,
          isBusy: false,
          errorMessage: err instanceof Error ? err.message : String(err),
        };
      }
    }
  }

  private handleBrowseSaveDir = async (
    e: CustomEvent<{ mode: string; currentPath?: string }>
  ) => {
    if (e.detail.mode !== 'save-as' || this.dialogState?.mode !== 'save-as') return;
    const picked = await platformBridge.pickDestinationFolder({
      title: 'Select Save Destination',
      defaultPath: e.detail.currentPath || undefined,
    });
    if (picked && this.dialogState?.mode === 'save-as') {
      this.dialogState = {
        ...this.dialogState,
        defaultDir: picked,
      };
    }
  };

  render() {
    const state = this.inspectorState.value;
    const img = state.selectedImage;
    if (!state.isFullPageOpen || !img) return nothing;

    const allImages = this.libraryState.value.allImages;
    const currentIndex = allImages.findIndex((i) => i.id === img.id);
    const pannable = this.canPanImage();

    return html`
      <div id="full-page-modal" class="${styles.lightboxBackdrop}">
        <div class="${styles.lightboxBar}">
          <div class="${styles.lightboxMeta}">
            <div class="${styles.lightboxBadge}">${renderIcon('expand', '', 18)}</div>
            <div>
              <h3 id="full-page-image-name" class="${styles.lightboxTitle}">${img.name}</h3>
              <p class="${styles.lightboxSub}">
                ${img.dimensions || '1920 × 1080'} &bull; ${img.format || 'SVG'} &bull;
                ${this.getFileSizeLabel(img)}
              </p>
            </div>
          </div>

          <div class="${styles.lightboxActions}">
            <div class="${styles.controlGroup}">
              <button
                id="prev-image-btn"
                class="${styles.toolBtn}"
                title="Previous Image (Left Arrow)"
                @click=${() => inspectorStore.getState().navigateImage('prev')}
              >
                ${renderIcon('chevron-left', '', 15)}
                <span>Prev</span>
              </button>
              ${allImages.length > 0
                ? html`<span class="${styles.zoomLabel}">
                    ${currentIndex + 1} / ${allImages.length}
                  </span>`
                : nothing}
              <button
                id="next-image-btn"
                class="${styles.toolBtn}"
                title="Next Image (Right Arrow)"
                @click=${() => inspectorStore.getState().navigateImage('next')}
              >
                <span>Next</span>
                ${renderIcon('chevron-right', '', 15)}
              </button>
            </div>

            <div class="${styles.controlGroup}">
              <button
                id="full-rotate-btn"
                class="${styles.toolBtn}"
                title="Rotate 90° Clockwise (R)"
                @click=${() => inspectorStore.getState().rotate90()}
              >
                ${renderIcon('rotate-cw', '', 15)}
              </button>
              <button
                id="full-flip-h-btn"
                class="${styles.toolBtn} ${state.isFlippedH ? styles.toolBtnActive : ''}"
                title="Flip Horizontal (F)"
                @click=${() => inspectorStore.getState().toggleFlipH()}
              >
                ${renderIcon('flip-h', '', 15)}
              </button>
              <button
                id="full-flip-v-btn"
                class="${styles.toolBtn} ${state.isFlippedV ? styles.toolBtnActive : ''}"
                title="Flip Vertical"
                @click=${() => inspectorStore.getState().toggleFlipV()}
              >
                ${renderIcon('flip-v', '', 15)}
              </button>
            </div>

            <div class="${styles.controlGroup}">
              <button
                id="zoom-out-btn"
                class="${styles.toolBtn}"
                title="Zoom Out"
                @click=${() => inspectorStore.getState().zoomOut()}
              >
                ${renderIcon('minus', '', 15)}
              </button>
              <span id="zoom-level-label" class="${styles.zoomLabel}">
                ${Math.round(state.zoomLevel * 100)}%
              </span>
              <button
                id="zoom-in-btn"
                class="${styles.toolBtn}"
                title="Zoom In"
                @click=${() => inspectorStore.getState().zoomIn()}
              >
                ${renderIcon('plus', '', 15)}
              </button>
              <button
                id="full-actual-size-btn"
                class="${styles.toolBtn} ${state.isActualSize ? styles.toolBtnActive : ''}"
                title="${state.isActualSize ? 'Fit to Screen' : 'Actual Size (1:1) & Pan'}"
                @click=${() => inspectorStore.getState().toggleActualSize()}
              >
                <span>1:1</span>
              </button>
              <button
                id="reset-zoom-btn"
                class="${styles.resetBtn}"
                title="Reset Transforms"
                @click=${() => inspectorStore.getState().resetTransforms()}
              >
                Reset
              </button>
            </div>

            <div class="${styles.controlGroup}">
              <button
                id="full-favorite-btn"
                class="${styles.toolBtn} ${img.isFavorite ? styles.toolBtnFavActive : ''}"
                title="${img.isFavorite ? 'Remove Favorite' : 'Add Favorite'}"
                @click=${(e: Event) => void this.handleToggleFavorite(img, e)}
              >
                ${renderIcon('star', '', 15)}
              </button>
              <button
                id="full-save-as-btn"
                class="${styles.toolBtn}"
                title="Save As..."
                @click=${() => void this.openSaveAsDialog(img)}
              >
                ${renderIcon('save', '', 15)}
                <span>Save As</span>
              </button>
              <button
                id="full-delete-btn"
                class="${styles.toolBtn} ${styles.toolBtnDanger}"
                title="Delete Image"
                @click=${() => this.openDeleteDialog(img)}
              >
                ${renderIcon('trash', '', 15)}
              </button>
            </div>

            <button
              id="close-full-page-btn"
              class="${styles.closeModalBtn}"
              title="Exit Full Window"
              @click=${() => inspectorStore.getState().closeFullPage()}
            >
              ${renderIcon('close', '', 15)}
              <span>Close</span>
            </button>
          </div>
        </div>

        <div
          id="full-page-stage"
          class="${styles.stage}"
          @wheel=${this.handleStageWheel}
          @click=${(e: Event) => {
            if (this.dragMoved) {
              this.dragMoved = false;
              return;
            }
            if (e.target === e.currentTarget) {
              inspectorStore.getState().closeFullPage();
            }
          }}
        >
          <button
            id="stage-prev-btn"
            class="${styles.stageNavBtn} ${styles.stagePrev}"
            title="Previous Image (Left Arrow)"
            @click=${(e: Event) => {
              e.stopPropagation();
              inspectorStore.getState().navigateImage('prev');
            }}
          >
            ${renderIcon('chevron-left', '', 22)}
          </button>

          <img
            id="full-page-image"
            src="${resolveImageSrc(img.src)}"
            alt="${img.name}"
            draggable="false"
            class="${styles.fullImage} ${state.isActualSize
              ? styles.fullImageActualSize
              : ''} ${pannable ? styles.fullImagePannable : ''} ${this.isPanning
              ? styles.fullImageDragging
              : ''}"
            style="transform: translate3d(${state.panX}px, ${state.panY}px, 0) scale(${state.zoomLevel}) rotate(${state.rotationDeg}deg) scaleX(${state.isFlippedH
              ? -1
              : 1}) scaleY(${state.isFlippedV ? -1 : 1})"
            @load=${() => this.updateOversizedState()}
            @mousedown=${this.handlePanStart}
            @dblclick=${(e: Event) => {
              e.stopPropagation();
              inspectorStore.getState().toggleActualSize();
            }}
          />

          <button
            id="stage-next-btn"
            class="${styles.stageNavBtn} ${styles.stageNext}"
            title="Next Image (Right Arrow)"
            @click=${(e: Event) => {
              e.stopPropagation();
              inspectorStore.getState().navigateImage('next');
            }}
          >
            ${renderIcon('chevron-right', '', 22)}
          </button>
        </div>

        <file-ops-dialog
          .dialogState=${this.dialogState}
          @dialog-cancel=${() => {
            this.dialogState = null;
            this.pendingDeleteTarget = null;
            this.pendingSaveSource = null;
          }}
          @delete-confirm=${(e: CustomEvent<{ allowPermanent: boolean }>) => {
            void this.executeDelete(Boolean(e.detail?.allowPermanent));
          }}
          @browse-destination=${this.handleBrowseSaveDir}
          @save-as-submit=${(
            e: CustomEvent<{
              destinationDir: string;
              fileName: string;
              outputFormat: 'original' | 'jpeg' | 'png' | 'webp' | 'tiff' | 'gif' | 'avif';
              quality: number;
              confirmOverwrite: boolean;
            }>
          ) => {
            void this.executeSaveAs(e.detail);
          }}
        ></file-ops-dialog>
      </div>
    `;
  }
}
