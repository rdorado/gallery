import { LitElement, html } from 'lit';
import { customElement, state } from 'lit/decorators.js';

export interface ImageCardItem {
  id: string;
  name: string;
  folderId?: string;
  folderName: string;
  subfolderName?: string;
  src: string;
  dimensions: string;
  format: string;
  size?: string;
  modified?: string;
  isFavorite?: boolean;
  isInspected?: boolean;
  galleries?: string[];
  tags?: string[];
}

export const INITIAL_IMAGE_DATASET: ImageCardItem[] = [];

@customElement('image-grid')
export class ImageGrid extends LitElement {
  @state() private currentTitle = 'All Images';
  @state() private selectedFolderId: string | null = null;
  @state() private selectedFolderName: string | null = null;
  @state() private selectedSubfolderName: string | null = null;
  @state() private selectedGalleryId: string | null = null;
  @state() private selectedGalleryName: string | null = null;
  @state() private galleryRelations: any[] = [];
  @state() private activeView = 'all';
  @state() private selectedImageId: string | null = null;
  @state() private sortOption: 'name-asc' | 'name-desc' | 'dimensions' | 'format' = 'name-asc';
  @state() private layoutMode: 'grid' | 'masonry' | 'list' = 'grid';
  @state() private searchQuery: string = '';
  @state() private tagFilter: string = '';
  @state() private tagRelations: { image_id: string; tag_name: string }[] = [];
  @state() private allImages: ImageCardItem[] = [...INITIAL_IMAGE_DATASET];

  protected createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('folder-selected', this.handleFolderSelected as EventListener);
    window.addEventListener('toggle-favorite', this.handleToggleFavorite as EventListener);
    window.addEventListener('image-galleries-updated', this.handleImageGalleriesUpdated as EventListener);
    window.addEventListener('layout-mode-changed', this.handleLayoutModeChanged as EventListener);
    window.addEventListener('search-query-changed', this.handleSearchQueryChanged as EventListener);
    window.addEventListener('tag-filter-changed', this.handleTagFilterChanged as EventListener);
    window.addEventListener('image-tags-updated', this.handleImageTagsUpdated as EventListener);
    this.fetchImagesFromDiskApi();
    this.fetchGalleryRelations();
    this.fetchTagRelations();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('folder-selected', this.handleFolderSelected as EventListener);
    window.removeEventListener('toggle-favorite', this.handleToggleFavorite as EventListener);
    window.removeEventListener('image-galleries-updated', this.handleImageGalleriesUpdated as EventListener);
    window.removeEventListener('layout-mode-changed', this.handleLayoutModeChanged as EventListener);
    window.removeEventListener('search-query-changed', this.handleSearchQueryChanged as EventListener);
    window.removeEventListener('tag-filter-changed', this.handleTagFilterChanged as EventListener);
    window.removeEventListener('image-tags-updated', this.handleImageTagsUpdated as EventListener);
  }

  private handleTagFilterChanged = (e: CustomEvent<{ tag: string }>) => {
    if (e.detail !== undefined) {
      this.tagFilter = (e.detail.tag || '').toLowerCase().trim().replace(/^#/, '');
    }
  };

  private handleImageTagsUpdated = () => {
    this.fetchTagRelations();
  };

  private async fetchTagRelations() {
    try {
      const url = this.getApiUrl('/api/image-tags');
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.relations)) {
          this.tagRelations = data.relations;
          this.requestUpdate();
        }
      }
    } catch (err) {
      // Ignore network errors
    }
  }

  private handleLayoutModeChanged = (e: CustomEvent<{ mode: 'grid' | 'masonry' | 'list' }>) => {
    if (e.detail && e.detail.mode) {
      this.layoutMode = e.detail.mode;
    }
  };

  private handleSearchQueryChanged = (e: CustomEvent<{ query: string }>) => {
    if (e.detail !== undefined) {
      this.searchQuery = e.detail.query || '';
    }
  };

  private handleImageGalleriesUpdated = (e: CustomEvent<{ imageId: string; galleries: string[] }>) => {
    if (!e.detail || !e.detail.imageId) return;
    const { imageId, galleries } = e.detail;
    this.allImages = this.allImages.map((img) =>
      img.id === imageId ? { ...img, galleries } : img
    );
    this.fetchGalleryRelations();
  };

  private async fetchGalleryRelations() {
    try {
      const url = this.getApiUrl('/api/gallery-image-relations');
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.relations)) {
          this.galleryRelations = data.relations;
          this.requestUpdate();
        }
      }
    } catch (err) {
      // Ignore network errors in test or offline environments
    }
  }

  private handleToggleFavorite = (e: CustomEvent<{ imageId: string; isFavorite?: boolean; image?: ImageCardItem }>) => {
    if (!e.detail || !e.detail.imageId) return;
    const { imageId, isFavorite, image } = e.detail;
    this.allImages = this.allImages.map((img) =>
      img.id === imageId ? { ...img, isFavorite: isFavorite ?? !img.isFavorite } : img
    );
    this.notifyImagesUpdated();

    const targetImg = image || this.allImages.find((img) => img.id === imageId);
    if (targetImg) {
      const finalFav = isFavorite ?? targetImg.isFavorite;
      this.persistFavoriteToDb(targetImg, finalFav);
    }
  };

  private async persistFavoriteToDb(img: ImageCardItem, isFav?: boolean) {
    try {
      const url = this.getApiUrl('/api/favorites');
      await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageId: img.id,
          isFavorite: isFav ?? img.isFavorite,
          imageName: img.name,
          relativePath: img.src,
          folderId: img.folderId || img.folderName,
        }),
      });
    } catch (err) {
      // Ignore network errors in test or offline environments
    }
  }

  private getApiUrl(pathStr: string): string {
    if (typeof window !== 'undefined' && window.location && window.location.origin) {
      return `${window.location.origin}${pathStr}`;
    }
    return `http://localhost:3000${pathStr}`;
  }

  private notifyImagesUpdated() {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('images-updated', {
          detail: { images: this.allImages },
        })
      );
    }
  }

  private async fetchImagesFromDiskApi(folderName?: string | null, subfolderName?: string | null) {
    try {
      let url = this.getApiUrl('/api/images');
      const params = new URLSearchParams();
      if (folderName) params.append('folder', folderName);
      if (subfolderName) params.append('subfolder', subfolderName);
      if (params.toString()) url += `?${params.toString()}`;

      const res = await fetch(url);
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (data.success && Array.isArray(data.images)) {
          const fetchedWithFavorites: ImageCardItem[] = data.images.map((img: ImageCardItem) => ({
            ...img,
            isFavorite: Boolean(img.isFavorite),
          }));

          const existingMap = new Map<string, ImageCardItem>();
          for (const img of this.allImages) {
            existingMap.set(img.name, img);
          }
          for (const img of fetchedWithFavorites) {
            existingMap.set(img.name, img);
          }
          this.allImages = Array.from(existingMap.values());
          this.notifyImagesUpdated();
        }
      }
    } catch (err) {
      // Ignore network errors in test or offline environments
    }
  }

  private handleFolderSelected = (e: CustomEvent) => {
    const detail = e.detail || {};
    this.activeView = detail.activeView || 'folder';
    this.selectedFolderId = detail.folderId || null;
    this.selectedFolderName = detail.folderName || null;
    this.selectedSubfolderName = detail.subfolderName || null;
    this.selectedGalleryId = detail.galleryId || null;
    this.selectedGalleryName = detail.galleryName || null;

    if (Array.isArray(detail.images) && detail.images.length > 0) {
      const existingMap = new Map<string, ImageCardItem>();
      for (const img of this.allImages) {
        existingMap.set(img.name, img);
      }
      for (const img of detail.images) {
        existingMap.set(img.name, img);
      }
      this.allImages = Array.from(existingMap.values());
      this.notifyImagesUpdated();
    }

    if (this.activeView === 'all') {
      this.currentTitle = 'All Images';
      this.fetchImagesFromDiskApi();
    } else if (this.activeView === 'favorites') {
      this.currentTitle = 'Starred Favorites';
    } else if (this.activeView === 'gallery' && (this.selectedGalleryName || this.selectedGalleryId)) {
      const gName = this.selectedGalleryName || this.selectedGalleryId;
      this.currentTitle = `Gallery: ${gName}`;
      this.fetchImagesFromDiskApi();
      this.fetchGalleryRelations();
    } else if (this.selectedFolderName) {
      this.currentTitle = this.selectedSubfolderName
        ? `${this.selectedFolderName} / ${this.selectedSubfolderName}`
        : this.selectedFolderName;
      this.fetchImagesFromDiskApi(this.selectedFolderName, this.selectedSubfolderName);
    } else {
      this.currentTitle = 'All Images';
      this.fetchImagesFromDiskApi();
    }
  };

  private triggerUploadImagesToFolder() {
    const input = this.querySelector('#grid-upload-input') as HTMLInputElement;
    if (input) {
      input.click();
    }
  }

  private async handleGridFilesSelected(e: Event) {
    const input = e.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      const filesArr = Array.from(input.files);
      const folder = this.selectedFolderName || 'General';
      const subfolder = this.selectedSubfolderName || '';

      const payloadFiles: any[] = [];
      const clientImages: any[] = [];

      for (const file of filesArr) {
        let dataUrl = '';
        try {
          dataUrl = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve((reader.result as string) || '');
            reader.onerror = () => resolve('');
            reader.readAsDataURL(file);
          });
        } catch (err) {
          // ignore
        }

        if (dataUrl) {
          payloadFiles.push({
            name: file.name,
            data: dataUrl,
            subfolder,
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

        const ext = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();
        const id = `img-${folder}-${subfolder}-${file.name}`.replace(/[^a-zA-Z0-9-]/g, '_');

        clientImages.push({
          id,
          name: file.name,
          folderName: folder,
          subfolderName: subfolder || undefined,
          src: objectUrl || dataUrl || `/images/${folder}/${subfolder ? subfolder + '/' : ''}${file.name}`,
          dimensions: ext === '.svg' ? 'Vector SVG' : '1920×1080',
          format: ext.replace('.', '').toUpperCase(),
          isFavorite: false,
        });
      }

      input.value = '';

      const existingMap = new Map<string, ImageCardItem>();
      for (const img of this.allImages) {
        existingMap.set(img.name, img);
      }
      for (const img of clientImages) {
        existingMap.set(img.name, img);
      }
      this.allImages = Array.from(existingMap.values());
      this.notifyImagesUpdated();
    }
  }

  private ensureImagesForSelectedFolder() {
    // No picture creation. Images are read directly from disk via the API.
  }

  private getDisplayedImages(): ImageCardItem[] {
    let result: ImageCardItem[] = [];

    if (this.activeView === 'favorites') {
      result = this.allImages.filter((img) => img.isFavorite);
    } else if (this.activeView === 'all') {
      result = [...this.allImages];
    } else if (this.activeView === 'gallery' && (this.selectedGalleryName || this.selectedGalleryId)) {
      const normGalName = (this.selectedGalleryName || '').toLowerCase().trim();
      const normGalId = (this.selectedGalleryId || '').toLowerCase().trim();

      const matchingImageIdsFromRelations = new Set(
        this.galleryRelations
          .filter((r) => {
            const rGalName = (r.gallery_name || r.gallery_id || '').toLowerCase().trim();
            return rGalName === normGalName || rGalName === normGalId || r.gallery_id === this.selectedGalleryId;
          })
          .map((r) => r.image_id)
          .filter(Boolean)
      );

      result = this.allImages.filter((img) => {
        const hasInGalleriesArray = img.galleries?.some(
          (g) => g.toLowerCase().trim() === normGalName || g.toLowerCase().trim() === normGalId
        );
        const hasInRelations = matchingImageIdsFromRelations.has(img.id);
        return hasInGalleriesArray || hasInRelations;
      });
    } else if (this.selectedFolderName) {
      const normFolder = this.selectedFolderName.toLowerCase().trim();
      const normSubfolder = this.selectedSubfolderName ? this.selectedSubfolderName.toLowerCase().trim() : null;

      result = this.allImages.filter((img) => {
        const isFolderMatch = img.folderName.toLowerCase().trim() === normFolder || img.folderId === this.selectedFolderId;
        if (!isFolderMatch) return false;
        if (normSubfolder) {
          return img.subfolderName?.toLowerCase().trim() === normSubfolder;
        }
        return !img.subfolderName;
      });
    } else {
      result = [...this.allImages];
    }

    if (this.searchQuery) {
      const q = this.searchQuery.toLowerCase().trim();
      result = result.filter(
        (img) =>
          img.name.toLowerCase().includes(q) ||
          (img.folderName && img.folderName.toLowerCase().includes(q)) ||
          (img.subfolderName && img.subfolderName.toLowerCase().includes(q)) ||
          (img.format && img.format.toLowerCase().includes(q)) ||
          (img.dimensions && img.dimensions.toLowerCase().includes(q))
      );
    }

    if (this.tagFilter) {
      const activeTagList = this.tagFilter
        .split(',')
        .map((t) => t.toLowerCase().trim().replace(/^#/, ''))
        .filter(Boolean);

      if (activeTagList.length > 0) {
        const taggedImageIds = new Set<string>();
        for (const rel of this.tagRelations) {
          if (rel.tag_name) {
            const relTagName = rel.tag_name.toLowerCase().trim();
            if (activeTagList.some((tf) => relTagName.includes(tf))) {
              taggedImageIds.add(rel.image_id);
            }
          }
        }

        result = result.filter((img) => {
          if (taggedImageIds.has(img.id)) return true;
          if (img.tags && img.tags.some((t) => activeTagList.some((tf) => t.toLowerCase().includes(tf)))) return true;
          return activeTagList.some(
            (tf) =>
              img.name.toLowerCase().includes(tf) ||
              (img.folderName && img.folderName.toLowerCase().replace(/\s+/g, '').includes(tf)) ||
              (img.subfolderName && img.subfolderName.toLowerCase().replace(/\s+/g, '').includes(tf)) ||
              (img.format && img.format.toLowerCase() === tf)
          );
        });
      }
    }

    return [...result].sort((a, b) => {
      if (this.sortOption === 'name-asc') {
        return a.name.localeCompare(b.name);
      } else if (this.sortOption === 'name-desc') {
        return b.name.localeCompare(a.name);
      } else if (this.sortOption === 'format') {
        return a.format.localeCompare(b.format);
      } else if (this.sortOption === 'dimensions') {
        return a.dimensions.localeCompare(b.dimensions);
      }
      return 0;
    });
  }

  private toggleFavorite(imageId: string, e: Event) {
    e.stopPropagation();
    const targetImg = this.allImages.find((img) => img.id === imageId);
    if (!targetImg) return;
    const newFav = !targetImg.isFavorite;

    this.allImages = this.allImages.map((img) =>
      img.id === imageId ? { ...img, isFavorite: newFav } : img
    );
    const updatedImage = this.allImages.find((img) => img.id === imageId);
    if (updatedImage) {
      this.persistFavoriteToDb(updatedImage, newFav);
      this.notifyImagesUpdated();
      if (this.selectedImageId === imageId) {
        window.dispatchEvent(
          new CustomEvent('image-selected', {
            detail: { image: updatedImage },
            bubbles: true,
            composed: true,
          })
        );
      }
    }
  }

  private selectCard(imageId: string) {
    this.selectedImageId = imageId;
    const selectedImage = this.allImages.find((img) => img.id === imageId);
    if (selectedImage) {
      window.dispatchEvent(
        new CustomEvent('image-selected', {
          detail: { image: selectedImage },
          bubbles: true,
          composed: true,
        })
      );
    }
  }

  render() {
    const displayed = this.getDisplayedImages();

    return html`
      <main class="flex-1 flex flex-col min-w-0 bg-slate-950 overflow-hidden h-full">
        <input
          id="grid-upload-input"
          type="file"
          multiple
          accept="image/*,.jfif"
          @change=${this.handleGridFilesSelected}
          class="hidden"
          style="display: none;"
        />
        <!-- Sub-header / Sort Info -->
        <div class="px-4 py-2 bg-slate-900/60 border-b border-slate-800 flex items-center justify-between text-xs text-slate-400">
          <div class="flex items-center gap-2">
            <span id="current-folder-title" class="font-medium text-slate-200">${this.currentTitle}</span>
            <span class="text-slate-500">•</span>
            <span id="current-item-count">Showing ${displayed.length} of ${displayed.length} items</span>
          </div>
          <div class="flex items-center gap-3">
            <div class="flex items-center gap-2">
              <span class="text-slate-400">Sort:</span>
              <select
                id="sort-select"
                .value=${this.sortOption}
                @change=${(e: Event) => {
                  this.sortOption = (e.target as HTMLSelectElement).value as any;
                }}
                class="font-medium text-slate-200 bg-slate-800 px-2 py-0.5 rounded border border-slate-700 cursor-pointer focus:outline-none focus:border-indigo-500"
              >
                <option value="name-asc">Name (A-Z)</option>
                <option value="name-desc">Name (Z-A)</option>
                <option value="dimensions">Dimensions</option>
                <option value="format">Format</option>
              </select>
            </div>
          </div>
        </div>

        <!-- Scrollable Image Cards Container -->
        <div class="flex-1 overflow-y-auto custom-scrollbar p-4">
          ${displayed.length === 0
            ? html`
                <div class="flex flex-col items-center justify-center h-64 text-slate-500 text-sm space-y-3">
                  <svg class="w-12 h-12 text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <p class="font-medium text-slate-400">No images found</p>
                  <p class="text-xs text-slate-500">Add files or select another folder from the explorer.</p>
                  <button
                    id="empty-state-upload-btn"
                    @click=${this.triggerUploadImagesToFolder}
                    class="mt-2 px-3 py-1.5 text-xs font-medium rounded-lg bg-indigo-600/80 hover:bg-indigo-600 text-white flex items-center gap-2 transition-colors shadow"
                  >
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4" />
                    </svg>
                    <span>Upload Images Here</span>
                  </button>
                </div>
              `
            : this.layoutMode === 'masonry'
            ? this.renderMasonryLayout(displayed)
            : this.layoutMode === 'list'
            ? this.renderListLayout(displayed)
            : this.renderGridLayout(displayed)}
        </div>
      </main>
    `;
  }

  private renderGridLayout(displayed: ImageCardItem[]) {
    return html`
      <div class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
        ${displayed.map((img) => {
          const isSelected = this.selectedImageId === img.id;
          return html`
            <div
              id="image-card-${img.id}"
              @click=${() => this.selectCard(img.id)}
              class="group relative bg-slate-900 ${isSelected
                ? 'border-2 border-indigo-500 shadow-indigo-500/10 shadow-lg'
                : 'border border-slate-800 hover:border-slate-700'} rounded-xl overflow-hidden shadow transition-all transform hover:-translate-y-0.5 cursor-pointer"
            >
              <div class="aspect-video relative bg-slate-950 overflow-hidden">
                <img
                  src="${img.src}"
                  alt="${img.name}"
                  class="w-full h-full object-contain p-1 group-hover:scale-105 transition-transform duration-300"
                />
                ${isSelected
                  ? html`
                      <div class="absolute top-2 left-2 z-10">
                        <div class="w-5 h-5 rounded-md bg-indigo-600 text-white flex items-center justify-center shadow-md">
                          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7" />
                          </svg>
                        </div>
                      </div>
                    `
                  : ''}
                <div class="absolute top-2 right-2 z-10">
                  <button
                    id="star-btn-${img.id}"
                    @click=${(e: Event) => this.toggleFavorite(img.id, e)}
                    class="p-1 rounded-full bg-slate-900/80 backdrop-blur-sm ${img.isFavorite ? 'text-amber-400' : 'text-slate-500 hover:text-amber-400'} shadow transition-colors"
                    title="${img.isFavorite ? 'Remove Favorite' : 'Mark as Favorite'}"
                  >
                    <svg class="w-3.5 h-3.5 ${img.isFavorite ? 'fill-amber-400' : 'fill-none'}" fill="currentColor" stroke="currentColor" viewBox="0 0 24 24">
                      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                    </svg>
                  </button>
                </div>
                <div class="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-slate-900/80 backdrop-blur-sm text-[10px] font-mono text-slate-300 border border-slate-700/50">
                  ${img.dimensions}
                </div>
              </div>
              <div class="p-2.5">
                <div class="font-medium text-xs text-slate-100 truncate">${img.name}</div>
                <div class="flex items-center justify-between text-[11px] text-slate-400 mt-1">
                  <span>${img.folderName}</span>
                  <span class="font-mono text-[10px] uppercase px-1 rounded bg-slate-800 border border-slate-700 ${img.isInspected ? 'text-amber-400 border-amber-500/30' : 'text-indigo-400'}">${img.format}</span>
                </div>
              </div>
            </div>
          `;
        })}
      </div>
    `;
  }

  private renderMasonryLayout(displayed: ImageCardItem[]) {
    return html`
      <div class="columns-1 sm:columns-2 md:columns-3 lg:columns-4 gap-4 space-y-4">
        ${displayed.map((img) => {
          const isSelected = this.selectedImageId === img.id;
          return html`
            <div
              id="image-card-${img.id}"
              @click=${() => this.selectCard(img.id)}
              class="break-inside-avoid mb-4 group relative bg-slate-900 ${isSelected
                ? 'border-2 border-indigo-500 shadow-indigo-500/10 shadow-lg'
                : 'border border-slate-800 hover:border-slate-700'} rounded-xl overflow-hidden shadow transition-all transform hover:-translate-y-0.5 cursor-pointer"
            >
              <div class="relative bg-slate-950 overflow-hidden">
                <img
                  src="${img.src}"
                  alt="${img.name}"
                  class="w-full h-auto object-cover group-hover:scale-105 transition-transform duration-300 block"
                  loading="lazy"
                />
                ${isSelected
                  ? html`
                      <div class="absolute top-2 left-2 z-10">
                        <div class="w-5 h-5 rounded-md bg-indigo-600 text-white flex items-center justify-center shadow-md">
                          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7" />
                          </svg>
                        </div>
                      </div>
                    `
                  : ''}
                <div class="absolute top-2 right-2 z-10">
                  <button
                    id="star-btn-${img.id}"
                    @click=${(e: Event) => this.toggleFavorite(img.id, e)}
                    class="p-1 rounded-full bg-slate-900/80 backdrop-blur-sm ${img.isFavorite ? 'text-amber-400' : 'text-slate-500 hover:text-amber-400'} shadow transition-colors"
                    title="${img.isFavorite ? 'Remove Favorite' : 'Mark as Favorite'}"
                  >
                    <svg class="w-3.5 h-3.5 ${img.isFavorite ? 'fill-amber-400' : 'fill-none'}" fill="currentColor" stroke="currentColor" viewBox="0 0 24 24">
                      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                    </svg>
                  </button>
                </div>
                <div class="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-slate-900/80 backdrop-blur-sm text-[10px] font-mono text-slate-300 border border-slate-700/50">
                  ${img.dimensions}
                </div>
              </div>
              <div class="p-2.5 flex items-center justify-between">
                <div class="font-medium text-xs text-slate-100 truncate">${img.name}</div>
                <span class="font-mono text-[10px] uppercase px-1 rounded bg-slate-800 border border-slate-700 ${img.isInspected ? 'text-amber-400 border-amber-500/30' : 'text-indigo-400'}">${img.format}</span>
              </div>
            </div>
          `;
        })}
      </div>
    `;
  }

  private renderListLayout(displayed: ImageCardItem[]) {
    return html`
      <div class="flex flex-col gap-1.5">
        <div class="hidden sm:grid grid-cols-12 gap-3 px-3 py-1.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider border-b border-slate-800">
          <div class="col-span-5">Name</div>
          <div class="col-span-2">Folder</div>
          <div class="col-span-2">Dimensions</div>
          <div class="col-span-2">Format</div>
          <div class="col-span-1 text-right">Favorite</div>
        </div>
        ${displayed.map((img) => {
          const isSelected = this.selectedImageId === img.id;
          return html`
            <div
              id="image-card-${img.id}"
              @click=${() => this.selectCard(img.id)}
              class="group grid grid-cols-12 items-center gap-3 px-3 py-2 bg-slate-900/90 ${isSelected
                ? 'border-2 border-indigo-500 bg-indigo-950/20'
                : 'border border-slate-800 hover:border-slate-700 hover:bg-slate-850'} rounded-lg transition-all cursor-pointer text-xs"
            >
              <div class="col-span-12 sm:col-span-5 flex items-center gap-3 truncate">
                <div class="w-10 h-10 rounded-md bg-slate-950 flex-shrink-0 overflow-hidden border border-slate-800 relative">
                  <img src="${img.src}" alt="${img.name}" class="w-full h-full object-cover" />
                </div>
                <div class="truncate">
                  <div class="font-medium text-slate-200 truncate group-hover:text-indigo-300 transition-colors">${img.name}</div>
                  <div class="text-[10px] text-slate-500 sm:hidden">${img.folderName} • ${img.dimensions}</div>
                </div>
              </div>
              <div class="hidden sm:block col-span-2 text-slate-400 truncate">
                <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-slate-800 text-slate-300 border border-slate-700/60">
                  ${img.subfolderName || img.folderName || 'Root'}
                </span>
              </div>
              <div class="hidden sm:block col-span-2 font-mono text-slate-400 text-[11px]">
                ${img.dimensions}
              </div>
              <div class="hidden sm:block col-span-2">
                <span class="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 ${img.isInspected ? 'text-amber-400 border-amber-500/30' : 'text-indigo-400'}">${img.format}</span>
              </div>
              <div class="col-span-12 sm:col-span-1 flex items-center justify-end">
                <button
                  id="star-btn-${img.id}"
                  @click=${(e: Event) => this.toggleFavorite(img.id, e)}
                  class="p-1 rounded-full ${img.isFavorite ? 'text-amber-400' : 'text-slate-500 hover:text-amber-400'} transition-colors"
                  title="${img.isFavorite ? 'Remove Favorite' : 'Mark as Favorite'}"
                >
                  <svg class="w-4 h-4 ${img.isFavorite ? 'fill-amber-400' : 'fill-none'}" fill="currentColor" stroke="currentColor" viewBox="0 0 24 24">
                    <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                  </svg>
                </button>
              </div>
            </div>
          `;
        })}
      </div>
    `;
  }
}

