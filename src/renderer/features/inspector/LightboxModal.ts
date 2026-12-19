import { LitElement, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import type { ImageCardItem } from '../../../shared/types/domain.js';
import { renderIcon } from '../../components/Icon/Icon.js';
import { resolveImageSrc } from '../../services/bridge.js';
import { inspectorStore } from '../../stores/inspectorStore.js';
import { libraryStore } from '../../stores/libraryStore.js';
import { StoreController } from '../../stores/storeController.js';
import styles from './ImageInspector.module.css';

@customElement('lightbox-modal')
export class LightboxModal extends LitElement {
  @state() private isPanning = false;
  @state() private isImageOversized = false;

  private panStartX = 0;
  private panStartY = 0;
  private initialPanX = 0;
  private initialPanY = 0;
  private dragMoved = false;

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
      </div>
    `;
  }
}
