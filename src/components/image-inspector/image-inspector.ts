import { LitElement, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { ImageCardItem } from '../image-grid/image-grid';

@customElement('image-inspector')
export class ImageInspector extends LitElement {
  @state() private selectedImage: ImageCardItem | null = null;
  @state() private allImages: ImageCardItem[] = [];
  @state() private isVisible: boolean = false;
  @state() private isFullPageOpen: boolean = false;
  @state() private zoomLevel: number = 1;
  @state() private rotationDeg: number = 0;
  @state() private isFlippedH: boolean = false;
  @state() private isFlippedV: boolean = false;
  @state() private isCoverFit: boolean = false;
  @state() private gallerySearchQuery: string = '';
  @state() private tagInputQuery: string = '';
  @state() private imageGalleriesMap: Record<string, string[]> = {};
  @state() private imageCustomTagsMap: Record<string, string[]> = {};
  @state() private assignedGalleries: string[] = ['Featured Highlights'];
  @state() private availableGalleries: string[] = [
    'Featured Highlights',
    'Cyberpunk Collection',
    'Architectural Gems',
    'Fine Art Portfolio',
  ];

  protected createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('image-selected', this.handleImageSelected as EventListener);
    window.addEventListener('images-updated', this.handleImagesUpdated as EventListener);
    window.addEventListener('toggle-inspector', this.handleToggleInspector as EventListener);
    window.addEventListener('toggle-favorite', this.handleToggleFavorite as EventListener);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('gallery-created', this.handleGalleryCreated as EventListener);
    window.addEventListener('gallery-updated', this.handleGalleryUpdated as EventListener);
    window.addEventListener('gallery-deleted', this.handleGalleryDeleted as EventListener);
    this.loadUserGalleries();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('image-selected', this.handleImageSelected as EventListener);
    window.removeEventListener('images-updated', this.handleImagesUpdated as EventListener);
    window.removeEventListener('toggle-inspector', this.handleToggleInspector as EventListener);
    window.removeEventListener('toggle-favorite', this.handleToggleFavorite as EventListener);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('gallery-created', this.handleGalleryCreated as EventListener);
    window.removeEventListener('gallery-updated', this.handleGalleryUpdated as EventListener);
    window.removeEventListener('gallery-deleted', this.handleGalleryDeleted as EventListener);
  }

  private async loadUserGalleries() {
    try {
      const origin = typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null' && window.location.origin !== 'about:blank' ? window.location.origin : 'http://localhost:3000';
      const res = await fetch(`${origin}/api/galleries`);
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.galleries) && data.galleries.length > 0) {
          const names = data.galleries.map((g: { name: string }) => g.name);
          this.availableGalleries = names;
          this.requestUpdate();
        }
      }
    } catch {
      // Keep default galleries on error
    }
  }

  private handleGalleryCreated = (e: CustomEvent<{ gallery: { name: string } }>) => {
    if (e.detail?.gallery?.name) {
      const name = e.detail.gallery.name;
      if (!this.availableGalleries.includes(name)) {
        this.availableGalleries = [...this.availableGalleries, name];
        this.requestUpdate();
      }
    }
  };

  private handleGalleryUpdated = (e: CustomEvent<{ oldName: string; newName: string }>) => {
    if (e.detail?.oldName && e.detail?.newName) {
      const { oldName, newName } = e.detail;
      this.availableGalleries = this.availableGalleries.map((g) => (g === oldName ? newName : g));
      this.assignedGalleries = this.assignedGalleries.map((g) => (g === oldName ? newName : g));
      if (this.selectedImage && this.selectedImage.galleries) {
        this.selectedImage.galleries = this.selectedImage.galleries.map((g) => (g === oldName ? newName : g));
      }
      this.requestUpdate();
    }
  };

  private handleGalleryDeleted = (e: CustomEvent<{ galleryName: string }>) => {
    if (e.detail?.galleryName) {
      const { galleryName } = e.detail;
      this.availableGalleries = this.availableGalleries.filter((g) => g !== galleryName);
      this.assignedGalleries = this.assignedGalleries.filter((g) => g !== galleryName);
      if (this.selectedImage && this.selectedImage.galleries) {
        this.selectedImage.galleries = this.selectedImage.galleries.filter((g) => g !== galleryName);
      }
      this.requestUpdate();
    }
  };

  private handleImagesUpdated = (e: CustomEvent<{ images: ImageCardItem[] }>) => {
    if (e.detail && Array.isArray(e.detail.images)) {
      this.allImages = e.detail.images;
      this.requestUpdate();
    }
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (!this.isFullPageOpen) return;
    if (e.key === 'Escape') {
      this.closeFullPage();
    } else if (e.key === 'ArrowLeft') {
      this.goToPrevImage();
    } else if (e.key === 'ArrowRight') {
      this.goToNextImage();
    } else if (e.key === 'r' || e.key === 'R') {
      this.rotationDeg = (this.rotationDeg + 90) % 360;
    } else if (e.key === 'f' || e.key === 'F') {
      this.isFlippedH = !this.isFlippedH;
    }
  };

  private openFullPage = () => {
    if (this.selectedImage) {
      this.isFullPageOpen = true;
      this.zoomLevel = 1;
      this.requestUpdate();
    }
  };

  private closeFullPage = () => {
    this.isFullPageOpen = false;
    this.zoomLevel = 1;
    this.requestUpdate();
  };

  private goToPrevImage = () => {
    if (!this.selectedImage || this.allImages.length === 0) return;
    const currentIndex = this.allImages.findIndex((img) => img.id === this.selectedImage?.id);
    const prevIndex = currentIndex > 0 ? currentIndex - 1 : this.allImages.length - 1;
    const newImage = this.allImages[prevIndex];
    if (newImage) {
      this.selectedImage = newImage;
      this.rotationDeg = 0;
      this.isFlippedH = false;
      this.isFlippedV = false;
      window.dispatchEvent(
        new CustomEvent('image-selected', {
          detail: { image: newImage },
          bubbles: true,
          composed: true,
        })
      );
      this.requestUpdate();
    }
  };

  private goToNextImage = () => {
    if (!this.selectedImage || this.allImages.length === 0) return;
    const currentIndex = this.allImages.findIndex((img) => img.id === this.selectedImage?.id);
    const nextIndex = currentIndex >= 0 && currentIndex < this.allImages.length - 1 ? currentIndex + 1 : 0;
    const newImage = this.allImages[nextIndex];
    if (newImage) {
      this.selectedImage = newImage;
      this.rotationDeg = 0;
      this.isFlippedH = false;
      this.isFlippedV = false;
      window.dispatchEvent(
        new CustomEvent('image-selected', {
          detail: { image: newImage },
          bubbles: true,
          composed: true,
        })
      );
      this.requestUpdate();
    }
  };

  private handleImageSelected = (e: CustomEvent<{ image: ImageCardItem }>) => {
    if (e.detail && e.detail.image) {
      const img = e.detail.image;
      this.selectedImage = img;
      if (!this.allImages.some((i) => i.id === img.id)) {
        this.allImages = [...this.allImages, img];
      }
      this.rotationDeg = 0;
      this.isFlippedH = false;
      this.isFlippedV = false;
      this.isCoverFit = false;
      this.isVisible = true;

      // Sync galleries for selected image
      if (img.galleries && Array.isArray(img.galleries)) {
        this.assignedGalleries = [...img.galleries];
      } else if (this.imageGalleriesMap[img.id]) {
        this.assignedGalleries = [...this.imageGalleriesMap[img.id]];
      } else {
        this.assignedGalleries = ['Featured Highlights'];
      }
      this.imageGalleriesMap[img.id] = [...this.assignedGalleries];

      // Ensure assigned galleries are present in availableGalleries
      this.assignedGalleries.forEach((g) => {
        if (!this.availableGalleries.includes(g)) {
          this.availableGalleries = [...this.availableGalleries, g];
        }
      });

      // Sync custom tags
      if (img.tags && Array.isArray(img.tags)) {
        this.imageCustomTagsMap[img.id] = [...img.tags];
      }
      this.fetchImageTags(img.id);
    }
  };

  private getApiOrigin(): string {
    if (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null' && window.location.origin !== 'about:blank') {
      return window.location.origin;
    }
    return 'http://localhost:3000';
  }

  private async fetchImageTags(imageId: string) {
    try {
      const origin = this.getApiOrigin();
      const res = await fetch(`${origin}/api/image-tags/${imageId}`);
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.tags)) {
          this.imageCustomTagsMap = {
            ...this.imageCustomTagsMap,
            [imageId]: data.tags,
          };
          if (this.selectedImage && this.selectedImage.id === imageId) {
            this.selectedImage = {
              ...this.selectedImage,
              tags: data.tags,
            };
          }
          this.requestUpdate();
        }
      }
    } catch {
      // ignore network errors
    }
  }

  private handleTagInputKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      this.handleAddTag();
    }
  };

  private handleAddTag = async () => {
    if (!this.selectedImage) return;
    const rawTag = this.tagInputQuery.trim().replace(/^#/, '');
    if (!rawTag) return;

    const img = this.selectedImage;
    const currentTags = this.getTags(img);
    if (!currentTags.includes(rawTag)) {
      const customTags = [...(this.imageCustomTagsMap[img.id] || []), rawTag];
      this.imageCustomTagsMap = {
        ...this.imageCustomTagsMap,
        [img.id]: customTags,
      };
      this.selectedImage = {
        ...img,
        tags: customTags,
      };
      this.requestUpdate();

      window.dispatchEvent(
        new CustomEvent('image-tags-updated', {
          detail: { imageId: img.id, tags: this.getTags(this.selectedImage) },
          bubbles: true,
          composed: true,
        })
      );

      try {
        const origin = this.getApiOrigin();
        fetch(`${origin}/api/image-tags`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tagName: rawTag,
            image: {
              id: img.id,
              name: img.name,
              folderName: img.folderName,
              src: img.src,
            },
          }),
        }).catch(() => {});
      } catch {
        // Ignore network errors in test environment
      }
    }
    this.tagInputQuery = '';
  };

  private handleRemoveTag = async (tagToRemove: string) => {
    if (!this.selectedImage) return;
    const img = this.selectedImage;
    const customTags = (this.imageCustomTagsMap[img.id] || []).filter(
      (t) => t.toLowerCase() !== tagToRemove.toLowerCase()
    );
    this.imageCustomTagsMap = {
      ...this.imageCustomTagsMap,
      [img.id]: customTags,
    };
    this.selectedImage = {
      ...img,
      tags: customTags,
    };
    this.requestUpdate();

    window.dispatchEvent(
      new CustomEvent('image-tags-updated', {
        detail: { imageId: img.id, tags: this.getTags(this.selectedImage) },
        bubbles: true,
        composed: true,
      })
    );

    try {
      const origin = this.getApiOrigin();
      fetch(`${origin}/api/image-tags`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tagName: tagToRemove,
          imageId: img.id,
        }),
      }).catch(() => {});
    } catch {
      // Ignore
    }
  };

  private handleToggleInspector = () => {
    this.isVisible = !this.isVisible;
  };

  private handleToggleFavorite = (e: CustomEvent<{ imageId: string; isFavorite?: boolean }>) => {
    if (this.selectedImage && e.detail && e.detail.imageId === this.selectedImage.id) {
      this.selectedImage = {
        ...this.selectedImage,
        isFavorite: e.detail.isFavorite ?? !this.selectedImage.isFavorite,
      };
    }
  };

  private toggleFavorite = async (e: Event) => {
    e.stopPropagation();
    if (!this.selectedImage) return;
    const newFav = !this.selectedImage.isFavorite;
    this.selectedImage = { ...this.selectedImage, isFavorite: newFav };

    window.dispatchEvent(
      new CustomEvent('toggle-favorite', {
        detail: { imageId: this.selectedImage.id, isFavorite: newFav, image: this.selectedImage },
        bubbles: true,
        composed: true,
      })
    );

    try {
      const origin = typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null' && window.location.origin !== 'about:blank' ? window.location.origin : 'http://localhost:3000';
      await fetch(`${origin}/api/favorites`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageId: this.selectedImage.id,
          isFavorite: newFav,
          imageName: this.selectedImage.name,
          relativePath: this.selectedImage.src,
          folderId: this.selectedImage.folderId || this.selectedImage.folderName,
        }),
      });
    } catch (_) {}
  };

  private updateGalleriesForSelectedImage(newGalleries: string[]) {
    const previous = this.assignedGalleries;
    this.assignedGalleries = newGalleries;
    if (this.selectedImage) {
      this.imageGalleriesMap[this.selectedImage.id] = newGalleries;
      this.selectedImage = { ...this.selectedImage, galleries: newGalleries };

      const addedGalleries = newGalleries.filter((g) => !previous.includes(g));
      const removedGalleries = previous.filter((g) => !newGalleries.includes(g));

      for (const galName of addedGalleries) {
        this.saveRelationToDatabase(galName, this.selectedImage);
      }
      for (const galName of removedGalleries) {
        this.removeRelationFromDatabase(galName, this.selectedImage.id);
      }

      window.dispatchEvent(
        new CustomEvent('image-galleries-updated', {
          detail: {
            imageId: this.selectedImage.id,
            galleries: newGalleries,
            addedGalleries,
            removedGalleries,
          },
          bubbles: true,
          composed: true,
        })
      );
    }
    this.requestUpdate();
  }

  private async saveRelationToDatabase(galleryName: string, image: ImageCardItem) {
    try {
      const origin = typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null' && window.location.origin !== 'about:blank' ? window.location.origin : 'http://localhost:3000';
      const endpoint = `${origin}/api/gallery-image-relation`;
      await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          galleryName,
          image: {
            id: image.id,
            name: image.name,
            folderName: image.folderName || 'General',
            src: image.src,
          },
        }),
      });
    } catch (err) {
      // Ignore network errors in isolated component unit test environment
    }
  }

  private async removeRelationFromDatabase(galleryName: string, imageId: string) {
    try {
      const origin = typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null' && window.location.origin !== 'about:blank' ? window.location.origin : 'http://localhost:3000';
      const endpoint = `${origin}/api/gallery-image-relation`;
      await fetch(endpoint, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          galleryName,
          imageId,
        }),
      });
    } catch (err) {
      // Ignore network errors
    }
  }

  private toggleGallery(galleryName: string) {
    if (this.assignedGalleries.includes(galleryName)) {
      this.updateGalleriesForSelectedImage(this.assignedGalleries.filter((g) => g !== galleryName));
    } else {
      this.updateGalleriesForSelectedImage([...this.assignedGalleries, galleryName]);
    }
  }

  private removeGalleryFromImage(galleryName: string) {
    this.updateGalleriesForSelectedImage(this.assignedGalleries.filter((g) => g !== galleryName));
  }

  private handleSearchKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      this.handleAddSearchedGallery();
    }
  };

  private handleAddSearchedGallery = () => {
    const query = this.gallerySearchQuery.trim();
    if (!query) return;

    if (!this.availableGalleries.includes(query)) {
      this.availableGalleries = [...this.availableGalleries, query];
    }

    if (!this.assignedGalleries.includes(query)) {
      this.updateGalleriesForSelectedImage([...this.assignedGalleries, query]);
    }

    this.gallerySearchQuery = '';
    this.requestUpdate();
  };

  private getAspectRatio(dim?: string): string {
    if (!dim) return '16:9 Landscape';
    if (dim.toLowerCase().includes('vector') || dim.toLowerCase().includes('svg')) {
      return 'Vector Scalable';
    }
    const parts = dim.split('×').map((p) => parseInt(p.trim(), 10));
    if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
      const w = parts[0];
      const h = parts[1];
      if (w === h) return '1:1 Square';
      if (w > h) return '16:9 Landscape';
      return '4:3 Portrait';
    }
    return '16:9 Landscape';
  }

  private getFileSize(img: ImageCardItem): string {
    if (img.size) return img.size;
    const fmt = (img.format || '').toUpperCase();
    if (fmt === 'SVG') return '18.4 KB';
    if (fmt === 'PNG') return '1.4 MB';
    if (fmt === 'JPG' || fmt === 'JPEG') return '842 KB';
    return '320 KB';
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

    const customTags = img.tags || this.imageCustomTagsMap[img.id] || [];
    customTags.forEach((t) => {
      if (t && !tags.includes(t)) {
        tags.push(t);
      }
    });

    return Array.from(new Set(tags.filter(Boolean)));
  }

  private openLightbox() {
    this.openFullPage();
  }

  render() {
    if (!this.isVisible) {
      return html`<aside id="inspector-panel" class="hidden"></aside>`;
    }

    const img = this.selectedImage;

    return html`
      <aside
        id="inspector-panel"
        class="w-80 border-l border-slate-800 bg-slate-900/95 flex flex-col shrink-0 h-full overflow-y-auto custom-scrollbar"
      >
        <!-- Panel Header -->
        <div
          class="p-3 border-b border-slate-800 flex items-center justify-between sticky top-0 bg-slate-900/95 z-10 backdrop-blur-md"
        >
          <div class="flex items-center gap-2">
            <svg class="w-4 h-4 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            <span class="text-xs font-semibold text-slate-200 uppercase tracking-wider"
              >Image Inspection</span
            >
          </div>
          <button
            id="close-inspector-btn"
            @click=${() => (this.isVisible = false)}
            class="p-1 rounded text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            title="Close Inspector"
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        ${!img
          ? html`
              <div
                class="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-500 my-auto space-y-3"
              >
                <svg
                  class="w-12 h-12 text-slate-700"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="1.5"
                    d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
                <p class="text-sm font-medium text-slate-400">No Image Selected</p>
                <p class="text-xs text-slate-500">
                  Select an image from the gallery to view its properties and metadata.
                </p>
              </div>
            `
          : html`
              <div class="p-4 space-y-5">
                <!-- Large Preview Image Card -->
                <div class="space-y-2">
                  <div
                    @click=${() => this.openFullPage()}
                    class="aspect-video bg-slate-950 rounded-2xl overflow-hidden border border-slate-800/80 relative group cursor-pointer shadow-lg transition-all hover:border-slate-700"
                    title="Click to view full page"
                  >
                    <img
                      id="inspector-image-preview"
                      src="${img.src}"
                      alt="${img.name}"
                      class="w-full h-full ${this.isCoverFit ? 'object-cover' : 'object-contain'} transition-all duration-300"
                      style="transform: rotate(${this.rotationDeg}deg)"
                    />

                    <!-- Bottom gradient for text contrast -->
                    <div class="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-slate-950/80 via-slate-950/40 to-transparent pointer-events-none"></div>

                    <!-- Bottom Left Title & Subtitle Overlay (matches screenshot) -->
                    <div class="absolute bottom-3 left-3.5 right-28 text-left pointer-events-none z-10">
                      <h4 class="text-sm font-bold text-white drop-shadow-md truncate tracking-tight">
                        ${img.name}
                      </h4>
                      <p class="text-[10px] text-emerald-300/90 font-mono drop-shadow truncate opacity-90 mt-0.5">
                        ${img.dimensions || '1920 × 1080'} • ${img.folderName || 'Collection'}
                      </p>
                    </div>

                    <!-- Top Right Action Toolbar (matches screenshot) -->
                    <div class="absolute top-3 right-3 flex items-center gap-1.5 z-20" @click=${(e: Event) => e.stopPropagation()}>
                      <!-- Rotate Button -->
                      <button
                        id="rotate-btn"
                        @click=${() => (this.rotationDeg = (this.rotationDeg + 90) % 360)}
                        class="w-8.5 h-8.5 rounded-xl bg-slate-950/85 hover:bg-slate-900 text-slate-200 border border-slate-700/60 flex items-center justify-center transition-all cursor-pointer shadow-md backdrop-blur-md active:scale-95"
                        title="Rotate Image 90°"
                      >
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            stroke-width="2"
                            d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                          />
                        </svg>
                      </button>

                      <!-- Fit / Frame Toggle Button -->
                      <button
                        id="fit-toggle-btn"
                        @click=${() => (this.isCoverFit = !this.isCoverFit)}
                        class="w-8.5 h-8.5 rounded-xl bg-slate-950/85 hover:bg-slate-900 text-slate-200 border border-slate-700/60 flex items-center justify-center transition-all cursor-pointer shadow-md backdrop-blur-md active:scale-95"
                        title="Toggle Image Fit Mode"
                      >
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 6H4v12h2" />
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M18 6h2v12h-2" />
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" stroke-dasharray="2 2" d="M12 6v12" />
                        </svg>
                      </button>

                      <!-- Full Page View Button (vibrant purple squircle) -->
                      <button
                        id="full-page-btn"
                        @click=${() => this.openFullPage()}
                        class="w-8.5 h-8.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center transition-all cursor-pointer shadow-lg shadow-indigo-600/40 active:scale-95"
                        title="Full Page View"
                      >
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            stroke-width="2.2"
                            d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"
                          />
                        </svg>
                      </button>
                    </div>
                  </div>

                  <!-- Full Page Action Button -->
                  <button
                    id="inspector-full-page-btn"
                    @click=${() => this.openFullPage()}
                    class="w-full py-2 px-3 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 font-medium text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    title="Display image in full window"
                  >
                    <svg class="w-4 h-4 text-indigo-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"
                      />
                    </svg>
                    <span>Full Page View</span>
                  </button>

                  <div class="flex items-center justify-between pt-1">
                    <span id="inspector-image-name" class="text-xs font-semibold text-slate-100 truncate"
                      >${img.name}</span
                    >
                    <button
                      id="inspector-favorite-btn"
                      @click=${this.toggleFavorite}
                      class="p-1 rounded ${img.isFavorite
                        ? 'text-amber-400 hover:bg-slate-800'
                        : 'text-slate-500 hover:text-amber-400 hover:bg-slate-800'}"
                      title="${img.isFavorite ? 'Starred' : 'Star image'}"
                    >
                      <svg
                        class="w-4 h-4 ${img.isFavorite ? 'fill-amber-400' : 'fill-none'}"
                        fill="${img.isFavorite ? 'currentColor' : 'none'}"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"
                        />
                      </svg>
                    </button>
                  </div>
                </div>

                <!-- Galleries Section -->
                <div class="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80 space-y-2.5">
                  <div class="font-semibold text-xs text-slate-200 flex items-center justify-between border-b border-slate-800 pb-1.5">
                    <span class="flex items-center gap-1.5">
                      <svg class="w-3.5 h-3.5 text-indigo-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width="2"
                          d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
                        />
                      </svg>
                      <span>Galleries</span>
                    </span>
                    <span
                      id="inspector-galleries-count"
                      class="px-1.5 py-0.2 text-[10px] rounded-full bg-indigo-500/20 text-indigo-400 font-mono"
                      >${this.assignedGalleries.length}</span
                    >
                  </div>

                  <!-- Currently associated galleries -->
                  <div id="assigned-galleries-list" class="flex flex-wrap gap-1.5 items-center min-h-[28px]">
                    ${this.assignedGalleries.length === 0
                      ? html`<span class="text-xs text-slate-500 italic">No galleries assigned</span>`
                      : this.assignedGalleries.map((g) => {
                          const safeId = g.toLowerCase().replace(/[^a-z0-9]/g, '-');
                          return html`
                            <span
                              id="assigned-gallery-${safeId}"
                              class="bg-indigo-500/20 text-indigo-300 px-2 py-0.5 rounded-md text-xs font-medium border border-indigo-500/30 flex items-center gap-1.5 shadow-sm"
                            >
                              <span>${g}</span>
                              <button
                                id="remove-gallery-btn-${safeId}"
                                @click=${() => this.removeGalleryFromImage(g)}
                                class="text-indigo-400 hover:text-rose-400 transition-colors cursor-pointer p-0.5"
                                title="Remove from ${g}"
                              >
                                <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
                                </svg>
                              </button>
                            </span>
                          `;
                        })}
                  </div>

                  <!-- Gallery search & add input bar -->
                  <div class="pt-2 border-t border-slate-800/80 space-y-1.5">
                    <div class="flex items-center gap-1.5">
                      <div class="relative flex-1">
                        <svg
                          class="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            stroke-width="2"
                            d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                          />
                        </svg>
                        <input
                          id="gallery-search-input"
                          type="text"
                          placeholder="Search or add gallery..."
                          .value=${this.gallerySearchQuery}
                          @input=${(e: Event) => (this.gallerySearchQuery = (e.target as HTMLInputElement).value)}
                          @keydown=${this.handleSearchKeyDown}
                          class="w-full bg-slate-900 border border-slate-800 rounded-lg pl-8 pr-2.5 py-1 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
                        />
                      </div>
                      ${this.gallerySearchQuery.trim()
                        ? html`
                            <button
                              id="search-add-gallery-btn"
                              @click=${this.handleAddSearchedGallery}
                              class="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors flex items-center gap-1 shrink-0 cursor-pointer shadow-sm"
                              title="Add gallery to selected image"
                            >
                              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
                              </svg>
                              <span>Add</span>
                            </button>
                          `
                        : nothing}
                    </div>

                    <!-- Search matching user galleries list (Only displayed when search input is non-empty) -->
                    <div id="available-galleries-list" class="space-y-1">
                      ${(() => {
                        const query = this.gallerySearchQuery.trim().toLowerCase();
                        if (!query) return nothing;

                        const filtered = this.availableGalleries.filter((g) => g.toLowerCase().includes(query));

                        if (filtered.length === 0) {
                          return html`
                            <div class="px-2 py-1.5 text-xs text-slate-500 italic text-center">
                              No matching gallery. Press Enter or click Add to create.
                            </div>
                          `;
                        }

                        return html`
                          <div class="max-h-32 overflow-y-auto custom-scrollbar space-y-1">
                            ${filtered.map((gal) => {
                              const isAssigned = this.assignedGalleries.includes(gal);
                              const safeId = gal.toLowerCase().replace(/[^a-z0-9]/g, '-');
                              return html`
                                <button
                                  id="toggle-gallery-btn-${safeId}"
                                  @click=${() => this.toggleGallery(gal)}
                                  class="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs ${isAssigned
                                    ? 'bg-indigo-950/50 border border-indigo-500/60 text-indigo-200 font-medium'
                                    : 'bg-slate-900/80 border border-slate-800 text-slate-400 hover:bg-slate-800 hover:text-slate-200'} cursor-pointer transition-colors"
                                >
                                  <span class="truncate">${gal}</span>
                                  ${isAssigned
                                    ? html`<svg
                                        class="w-3.5 h-3.5 text-indigo-400 shrink-0"
                                        fill="none"
                                        stroke="currentColor"
                                        viewBox="0 0 24 24"
                                      >
                                        <path
                                          stroke-linecap="round"
                                          stroke-linejoin="round"
                                          stroke-width="2"
                                          d="M5 13l4 4L19 7"
                                        />
                                      </svg>`
                                    : html`<svg
                                        class="w-3.5 h-3.5 text-slate-500 shrink-0"
                                        fill="none"
                                        stroke="currentColor"
                                        viewBox="0 0 24 24"
                                      >
                                        <path
                                          stroke-linecap="round"
                                          stroke-linejoin="round"
                                          stroke-width="2"
                                          d="M12 4v16m8-8H4"
                                        />
                                      </svg>`}
                                </button>
                              `;
                            })}
                          </div>
                        `;
                      })()}
                    </div>
                  </div>
                </div>

                <!-- Tags Section -->
                <div class="bg-slate-950/60 p-3 rounded-xl border border-slate-800/80 space-y-2.5">
                  <div class="font-semibold text-slate-200 flex items-center justify-between border-b border-slate-800 pb-1.5">
                    <span class="flex items-center gap-1.5 text-xs">
                      <svg class="w-3.5 h-3.5 text-indigo-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 7h.01M7 3h5a1 1 0 01.707.293l7 7a1 1 0 010 1.414l-5 5a1 1 0 01-1.414 0l-7-7A1 1 0 017 9V3z" />
                      </svg>
                      <span>Assigned Tags</span>
                      <span
                        id="inspector-tags-count"
                        class="ml-1 px-1.5 py-0.2 text-[10px] rounded-full bg-indigo-500/20 text-indigo-400 font-mono"
                        >${this.getTags(img).length}</span
                      >
                    </span>
                  </div>

                  <!-- Tag Input Controls -->
                  <div class="flex items-center gap-1.5">
                    <div class="relative flex-1">
                      <input
                        type="text"
                        id="tag-input"
                        .value=${this.tagInputQuery}
                        @input=${(e: Event) => (this.tagInputQuery = (e.target as HTMLInputElement).value)}
                        @keydown=${this.handleTagInputKeydown}
                        placeholder="Add tag..."
                        class="w-full pl-2.5 pr-2 py-1 text-xs rounded-lg bg-slate-900 border border-slate-800 text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                    <button
                      id="add-tag-btn"
                      @click=${this.handleAddTag}
                      class="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors flex items-center gap-1 shrink-0 cursor-pointer shadow-sm"
                      title="Add tag to selected image"
                    >
                      <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
                      </svg>
                      <span>Add</span>
                    </button>
                  </div>

                  <!-- Tags List -->
                  <div id="inspector-tags" class="flex flex-wrap gap-1.5 pt-0.5">
                    ${this.getTags(img).length === 0
                      ? html`<span class="text-xs text-slate-500 italic">No tags assigned</span>`
                      : this.getTags(img).map((tag) => {
                          const safeTagId = tag.toLowerCase().replace(/[^a-z0-9]/g, '-');
                          return html`
                            <span
                              id="tag-item-${safeTagId}"
                              class="px-2 py-1 text-xs rounded-md bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 flex items-center gap-1 group/tag"
                            >
                              <span>#${tag}</span>
                              <button
                                id="remove-tag-btn-${safeTagId}"
                                @click=${() => this.handleRemoveTag(tag)}
                                class="hover:text-rose-400 text-indigo-400/70 p-0.5 rounded transition-colors"
                                title="Remove tag"
                              >
                                <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
                                </svg>
                              </button>
                            </span>
                          `;
                        })}
                  </div>
                </div>
              </div>
            `}

        ${this.isFullPageOpen && img
          ? html`
              <div
                id="full-page-modal"
                class="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex flex-col justify-between p-4 sm:p-6 animate-fadeIn"
              >
                <!-- Top Header Bar -->
                <div
                  class="w-full max-w-7xl mx-auto flex items-center justify-between py-2.5 px-4 bg-slate-900/90 rounded-xl border border-slate-800 shadow-2xl z-10 gap-2"
                >
                  <div class="flex items-center gap-3 min-w-0">
                    <div class="p-2 bg-indigo-500/20 rounded-lg text-indigo-400 shrink-0">
                      <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          stroke-width="2"
                          d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4"
                        />
                      </svg>
                    </div>
                    <div class="truncate">
                      <h3 id="full-page-image-name" class="text-sm font-semibold text-slate-100 truncate">
                        ${img.name}
                      </h3>
                      <p class="text-xs text-slate-400 font-mono">
                        ${img.dimensions || '1920 × 1080'} &bull; ${img.format || 'SVG'} &bull;
                        ${this.getFileSize(img)}
                      </p>
                    </div>
                  </div>

                  <div class="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                    <!-- Image Navigation Controls -->
                    <div class="flex items-center gap-1 bg-slate-800/80 p-1 rounded-lg border border-slate-700/60">
                      <button
                        id="prev-image-btn"
                        @click=${() => this.goToPrevImage()}
                        class="p-1.5 rounded hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer flex items-center gap-1 text-xs"
                        title="Previous Image (Left Arrow)"
                      >
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7" />
                        </svg>
                        <span class="hidden md:inline">Prev</span>
                      </button>

                      ${this.allImages.length > 0
                        ? html`<span class="text-[11px] font-mono text-slate-400 px-1.5 select-none">
                            ${this.allImages.findIndex((i) => i.id === img.id) + 1} / ${this.allImages.length}
                          </span>`
                        : nothing}

                      <button
                        id="next-image-btn"
                        @click=${() => this.goToNextImage()}
                        class="p-1.5 rounded hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer flex items-center gap-1 text-xs"
                        title="Next Image (Right Arrow)"
                      >
                        <span class="hidden md:inline">Next</span>
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" />
                        </svg>
                      </button>
                    </div>

                    <!-- Rotate & Flip Controls -->
                    <div class="flex items-center gap-1 bg-slate-800/80 p-1 rounded-lg border border-slate-700/60">
                      <button
                        id="full-rotate-btn"
                        @click=${() => (this.rotationDeg = (this.rotationDeg + 90) % 360)}
                        class="p-1.5 rounded hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
                        title="Rotate 90° Clockwise (R)"
                      >
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            stroke-width="2"
                            d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                          />
                        </svg>
                      </button>

                      <button
                        id="full-flip-h-btn"
                        @click=${() => (this.isFlippedH = !this.isFlippedH)}
                        class="p-1.5 rounded ${this.isFlippedH ? 'bg-indigo-600 text-white' : 'hover:bg-slate-700 text-slate-300 hover:text-white'} transition-colors cursor-pointer"
                        title="Flip Horizontal (F)"
                      >
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7l-5 5 5 5V7zM16 7l5 5-5 5V7zM12 4v16" />
                        </svg>
                      </button>

                      <button
                        id="full-flip-v-btn"
                        @click=${() => (this.isFlippedV = !this.isFlippedV)}
                        class="p-1.5 rounded ${this.isFlippedV ? 'bg-indigo-600 text-white' : 'hover:bg-slate-700 text-slate-300 hover:text-white'} transition-colors cursor-pointer"
                        title="Flip Vertical"
                      >
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 8l5-5 5 5H7zM7 16l5 5 5-5H7zM4 12h16" />
                        </svg>
                      </button>
                    </div>

                    <!-- Zoom Controls -->
                    <div class="hidden sm:flex items-center gap-1 bg-slate-800/80 p-1 rounded-lg border border-slate-700/60">
                      <button
                        id="zoom-out-btn"
                        @click=${() => (this.zoomLevel = Math.max(0.5, this.zoomLevel - 0.25))}
                        class="p-1.5 rounded hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
                        title="Zoom Out"
                      >
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20 12H4" />
                        </svg>
                      </button>
                      <span id="zoom-level-label" class="text-xs font-mono text-slate-300 w-12 text-center select-none"
                        >${Math.round(this.zoomLevel * 100)}%</span
                      >
                      <button
                        id="zoom-in-btn"
                        @click=${() => (this.zoomLevel = Math.min(3, this.zoomLevel + 0.25))}
                        class="p-1.5 rounded hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
                        title="Zoom In"
                      >
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
                        </svg>
                      </button>
                      <button
                        id="reset-zoom-btn"
                        @click=${() => {
                          this.zoomLevel = 1;
                          this.rotationDeg = 0;
                          this.isFlippedH = false;
                          this.isFlippedV = false;
                        }}
                        class="px-2 py-1 text-[11px] rounded bg-slate-700 hover:bg-slate-600 text-slate-200 font-medium transition-colors cursor-pointer ml-1"
                        title="Reset Transforms"
                      >
                        Reset
                      </button>
                    </div>

                    <!-- Close Button -->
                    <button
                      id="close-full-page-btn"
                      @click=${() => this.closeFullPage()}
                      class="px-3 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shadow-sm"
                      title="Exit Full Window"
                    >
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
                      </svg>
                      <span>Close</span>
                    </button>
                  </div>
                </div>

                <!-- Main Full Window Image Stage -->
                <div
                  class="flex-1 w-full flex items-center justify-center overflow-auto my-3 relative p-2 sm:p-4 select-none"
                  @click=${(e: Event) => {
                    if (e.target === e.currentTarget) this.closeFullPage();
                  }}
                >
                  <!-- Floating Stage Prev Button -->
                  <button
                    id="stage-prev-btn"
                    @click=${(e: Event) => {
                      e.stopPropagation();
                      this.goToPrevImage();
                    }}
                    class="absolute left-4 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-slate-900/80 hover:bg-indigo-600 text-slate-200 hover:text-white border border-slate-700/60 flex items-center justify-center transition-all cursor-pointer shadow-xl backdrop-blur-md active:scale-90"
                    title="Previous Image (Left Arrow)"
                  >
                    <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 19l-7-7 7-7" />
                    </svg>
                  </button>

                  <img
                    id="full-page-image"
                    src="${img.src}"
                    alt="${img.name}"
                    class="max-w-full max-h-[88vh] object-contain shadow-2xl rounded-lg transition-transform duration-200"
                    style="transform: scale(${this.zoomLevel}) rotate(${this.rotationDeg}deg) scaleX(${this.isFlippedH ? -1 : 1}) scaleY(${this.isFlippedV ? -1 : 1})"
                  />

                  <!-- Floating Stage Next Button -->
                  <button
                    id="stage-next-btn"
                    @click=${(e: Event) => {
                      e.stopPropagation();
                      this.goToNextImage();
                    }}
                    class="absolute right-4 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-slate-900/80 hover:bg-indigo-600 text-slate-200 hover:text-white border border-slate-700/60 flex items-center justify-center transition-all cursor-pointer shadow-xl backdrop-blur-md active:scale-90"
                    title="Next Image (Right Arrow)"
                  >
                    <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                </div>
              </div>
            `
          : nothing}
      </aside>
    `;
  }
}
