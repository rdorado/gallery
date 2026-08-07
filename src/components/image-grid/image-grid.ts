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
  isFavorite?: boolean;
  isInspected?: boolean;
}

export const INITIAL_IMAGE_DATASET: ImageCardItem[] = [
  {
    id: 'img-1',
    name: 'neon_cyber_city.svg',
    folderName: 'Abstract',
    subfolderName: '3D Renders',
    src: '/images/Abstract/3D Renders/neon_cyber_city.svg',
    dimensions: '1920×1080',
    format: 'SVG',
    isFavorite: true,
  },
  {
    id: 'img-2',
    name: 'prismatic_waves.svg',
    folderName: 'Abstract',
    subfolderName: 'Wallpapers',
    src: '/images/Abstract/Wallpapers/prismatic_waves.svg',
    dimensions: '2560×1440',
    format: 'SVG',
    isFavorite: false,
  },
  {
    id: 'img-3',
    name: 'canyon_mist.svg',
    folderName: 'Animals',
    subfolderName: 'Wildlife',
    src: '/images/Animals/Wildlife/canyon_mist.svg',
    dimensions: '3840×2160',
    format: 'SVG',
    isFavorite: true,
    isInspected: true,
  },
  {
    id: 'img-4',
    name: 'golden_dunes.svg',
    folderName: 'Animals',
    subfolderName: 'Pets',
    src: '/images/Animals/Pets/golden_dunes.svg',
    dimensions: '1920×1080',
    format: 'SVG',
    isFavorite: false,
  },
  {
    id: 'img-5',
    name: 'emerald_valley.svg',
    folderName: 'Architecture',
    subfolderName: 'Exteriors',
    src: '/images/Architecture/Exteriors/emerald_valley.svg',
    dimensions: '2048×1536',
    format: 'SVG',
    isFavorite: false,
  },
  {
    id: 'img-6',
    name: 'redwood_forest.svg',
    folderName: 'Architecture',
    subfolderName: 'Interiors',
    src: '/images/Architecture/Interiors/redwood_forest.svg',
    dimensions: '1920×1080',
    format: 'SVG',
    isFavorite: false,
  },
  {
    id: 'img-7',
    name: 'alpine_sunset.svg',
    folderName: 'Landscapes',
    subfolderName: 'Mountains',
    src: '/images/Landscapes/Mountains/alpine_sunset.svg',
    dimensions: '3840×2160',
    format: 'SVG',
    isFavorite: true,
  },
  {
    id: 'img-8',
    name: 'deep_space_nebula.svg',
    folderName: 'Landscapes',
    subfolderName: 'Oceans',
    src: '/images/Landscapes/Oceans/deep_space_nebula.svg',
    dimensions: '1920×1080',
    format: 'SVG',
    isFavorite: false,
  },
  {
    id: 'img-9',
    name: 'glacier_lake.svg',
    folderName: 'Minimalist',
    subfolderName: 'Monochrome',
    src: '/images/Minimalist/Monochrome/glacier_lake.svg',
    dimensions: '2560×1440',
    format: 'SVG',
    isFavorite: false,
  },
  {
    id: 'img-10',
    name: 'monochrome_architectural_grid.svg',
    folderName: 'Minimalist',
    subfolderName: 'Geometry',
    src: '/images/Minimalist/Geometry/monochrome_architectural_grid.svg',
    dimensions: '1920×1080',
    format: 'SVG',
    isFavorite: true,
  },
  {
    id: 'img-11',
    name: 'bioluminescent_cove.svg',
    folderName: 'Portraits',
    subfolderName: 'Studio',
    src: '/images/Portraits/Studio/bioluminescent_cove.svg',
    dimensions: '3840×2160',
    format: 'SVG',
    isFavorite: false,
  },
  {
    id: 'img-12',
    name: 'sakura_blossom.svg',
    folderName: 'Portraits',
    subfolderName: 'Outdoor',
    src: '/images/Portraits/Outdoor/sakura_blossom.svg',
    dimensions: '1920×1080',
    format: 'SVG',
    isFavorite: false,
  },
];

@customElement('image-grid')
export class ImageGrid extends LitElement {
  @state() private currentTitle = 'All Images';
  @state() private selectedFolderId: string | null = null;
  @state() private selectedFolderName: string | null = null;
  @state() private selectedSubfolderName: string | null = null;
  @state() private activeView = 'all';
  @state() private selectedImageId: string | null = 'img-1';
  @state() private sortOption: 'name-asc' | 'name-desc' | 'dimensions' | 'format' = 'name-asc';
  @state() private allImages: ImageCardItem[] = [...INITIAL_IMAGE_DATASET];

  protected createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('folder-selected', this.handleFolderSelected as EventListener);
    this.fetchImagesFromDiskApi();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('folder-selected', this.handleFolderSelected as EventListener);
  }

  private getApiUrl(pathStr: string): string {
    if (typeof window !== 'undefined' && window.location && window.location.origin) {
      return `${window.location.origin}${pathStr}`;
    }
    return `http://localhost:3000${pathStr}`;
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
          const favoriteMap = new Map(this.allImages.map((i) => [i.name, i.isFavorite]));
          const fetchedWithFavorites: ImageCardItem[] = data.images.map((img: ImageCardItem) => ({
            ...img,
            isFavorite: favoriteMap.get(img.name) ?? img.isFavorite ?? false,
          }));

          const existingMap = new Map<string, ImageCardItem>();
          for (const img of this.allImages) {
            existingMap.set(img.name, img);
          }
          for (const img of fetchedWithFavorites) {
            existingMap.set(img.name, img);
          }
          this.allImages = Array.from(existingMap.values());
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

    if (this.activeView === 'all') {
      this.currentTitle = 'All Images';
      this.fetchImagesFromDiskApi();
    } else if (this.activeView === 'favorites') {
      this.currentTitle = 'Starred Favorites';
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

  private ensureImagesForSelectedFolder() {
    // No picture creation. Images are read directly from disk via the API.
  }

  private getDisplayedImages(): ImageCardItem[] {
    let result: ImageCardItem[] = [];

    if (this.activeView === 'favorites') {
      result = this.allImages.filter((img) => img.isFavorite);
    } else if (this.activeView === 'all') {
      result = [...this.allImages];
    } else if (this.selectedFolderName) {
      const normFolder = this.selectedFolderName.toLowerCase().trim();
      const normSubfolder = this.selectedSubfolderName ? this.selectedSubfolderName.toLowerCase().trim() : null;

      result = this.allImages.filter((img) => {
        const isFolderMatch = img.folderName.toLowerCase().trim() === normFolder || img.folderId === this.selectedFolderId;
        if (!isFolderMatch) return false;
        if (normSubfolder) {
          return img.subfolderName?.toLowerCase().trim() === normSubfolder;
        }
        return true;
      });
    } else {
      result = [...this.allImages];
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
    this.allImages = this.allImages.map((img) =>
      img.id === imageId ? { ...img, isFavorite: !img.isFavorite } : img
    );
  }

  private selectCard(imageId: string) {
    this.selectedImageId = imageId;
  }

  render() {
    const displayed = this.getDisplayedImages();

    return html`
      <main class="flex-1 flex flex-col min-w-0 bg-slate-950 overflow-hidden h-full">
        <!-- Sub-header / Sort Info -->
        <div class="px-4 py-2 bg-slate-900/60 border-b border-slate-800 flex items-center justify-between text-xs text-slate-400">
          <div class="flex items-center gap-2">
            <span id="current-folder-title" class="font-medium text-slate-200">${this.currentTitle}</span>
            <span class="text-slate-500">•</span>
            <span id="current-item-count">Showing ${displayed.length} of ${displayed.length} items</span>
          </div>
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

        <!-- Scrollable Image Cards Grid -->
        <div class="flex-1 overflow-y-auto custom-scrollbar p-4">
          ${displayed.length === 0
            ? html`
                <div class="flex flex-col items-center justify-center h-64 text-slate-500 text-sm space-y-2">
                  <svg class="w-12 h-12 text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                  </svg>
                  <p class="font-medium text-slate-400">No images found in this folder</p>
                  <p class="text-xs text-slate-500">Add files or select another folder from the explorer.</p>
                </div>
              `
            : html`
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
                            class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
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
              `}
        </div>
      </main>
    `;
  }
}
