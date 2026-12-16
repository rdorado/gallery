import { LitElement, html, nothing } from 'lit';
import { customElement } from 'lit/decorators.js';
import type { ImageCardItem } from '../../../shared/types/domain.js';
import { renderIcon } from '../../components/Icon/Icon.js';
import { resolveImageSrc } from '../../services/bridge.js';
import { inspectorStore } from '../../stores/inspectorStore.js';
import { libraryStore } from '../../stores/libraryStore.js';
import { StoreController } from '../../stores/storeController.js';
import styles from './ImageInspector.module.css';

@customElement('lightbox-modal')
export class LightboxModal extends LitElement {
  private inspectorState = new StoreController(this, inspectorStore, (s) => ({
    selectedImage: s.selectedImage,
    isFullPageOpen: s.isFullPageOpen,
    zoomLevel: s.zoomLevel,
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

  private getFileSizeLabel(img: ImageCardItem): string {
    if (img.size) return img.size;
    const fmt = (img.format || '').toUpperCase();
    if (fmt === 'SVG') return '18.4 KB';
    if (fmt === 'PNG') return '1.4 MB';
    if (fmt === 'JPG' || fmt === 'JPEG') return '842 KB';
    return '320 KB';
  }

  render() {
    const state = this.inspectorState.value;
    const img = state.selectedImage;
    if (!state.isFullPageOpen || !img) return nothing;

    const allImages = this.libraryState.value.allImages;
    const currentIndex = allImages.findIndex((i) => i.id === img.id);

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
          class="${styles.stage}"
          @click=${(e: Event) => {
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
            class="${styles.fullImage}"
            style="transform: scale(${state.zoomLevel}) rotate(${state.rotationDeg}deg) scaleX(${state.isFlippedH
              ? -1
              : 1}) scaleY(${state.isFlippedV ? -1 : 1})"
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
