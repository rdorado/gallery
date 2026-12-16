import { LitElement, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import type { ViewMode } from '../../../shared/types/domain.js';
import { renderIcon } from '../../components/Icon/Icon.js';
import { galleryStore } from '../../stores/galleryStore.js';
import { libraryStore } from '../../stores/libraryStore.js';
import { StoreController } from '../../stores/storeController.js';
import { uiStore } from '../../stores/uiStore.js';
import styles from './TopNavigation.module.css';

const FORMAT_OPTIONS = ['ALL', 'SVG', 'PNG', 'JPG', 'WEBP'] as const;

@customElement('top-navigation')
export class TopNavigation extends LitElement {
  @state() private tagSearchInput = '';
  @state() private isDropdownOpen = false;
  @state() private existingTagsOverride: string[] | null = null;

  private uiState = new StoreController(this, uiStore, (s) => ({
    layoutMode: s.layoutMode,
    searchQuery: s.searchQuery,
    formatFilter: s.formatFilter,
    tagFilters: s.tagFilters,
    filterPanelOpen: s.filterPanelOpen,
  }));

  private galleryState = new StoreController(this, galleryStore, (s) => ({
    tagRelations: s.tagRelations,
    imageTagsMap: s.imageTagsMap,
  }));

  private libraryState = new StoreController(this, libraryStore, (s) => ({
    allImages: s.allImages,
  }));

  protected createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('image-tags-updated', this.handleImageTagsUpdated);
    window.addEventListener('keydown', this.handleGlobalShortcut);
    document.addEventListener('click', this.handleDocumentClick);
    void galleryStore.getState().loadAllTags();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('image-tags-updated', this.handleImageTagsUpdated);
    window.removeEventListener('keydown', this.handleGlobalShortcut);
    document.removeEventListener('click', this.handleDocumentClick);
  }

  private handleImageTagsUpdated = () => {
    void galleryStore.getState().loadAllTags();
  };

  private handleGlobalShortcut = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      const input = this.querySelector('#search-input') as HTMLInputElement | null;
      input?.focus();
      input?.select();
    }
  };

  private handleDocumentClick = (e: MouseEvent) => {
    const tagInput = this.querySelector('#tag-search-input');
    const dropdown = this.querySelector('#tag-dropdown');
    const target = e.target as Node | null;
    if (
      target &&
      tagInput &&
      !tagInput.contains(target) &&
      dropdown &&
      !dropdown.contains(target)
    ) {
      this.isDropdownOpen = false;
    }
  };

  private getExistingTags(): string[] {
    if (this.existingTagsOverride) {
      return this.existingTagsOverride;
    }
    void this.galleryState.value;
    void this.libraryState.value;
    return galleryStore.getState().getExistingTags();
  }

  /**
   * Preserved test helper alias for programmatically updating tag suggestions.
   */
  public set existingTags(tags: string[]) {
    this.existingTagsOverride = tags.map((t) => t.trim().toLowerCase()).filter(Boolean);
    this.requestUpdate();
  }

  public get existingTags(): string[] {
    return this.getExistingTags();
  }

  private emitTagFilterChanged(tags: string[], fallbackInput = '') {
    const tagString = tags.length > 0 ? tags.join(',') : fallbackInput;
    window.dispatchEvent(
      new CustomEvent('tag-filter-changed', {
        detail: { tag: tagString, tags: [...tags] },
        bubbles: true,
        composed: true,
      })
    );
  }

  public addTagToFilter(tag: string) {
    uiStore.getState().addTagFilter(tag);
    this.tagSearchInput = '';
    this.isDropdownOpen = false;
    this.emitTagFilterChanged(uiStore.getState().tagFilters);
  }

  public removeTagFromFilter(tag: string) {
    uiStore.getState().removeTagFilter(tag);
    this.emitTagFilterChanged(uiStore.getState().tagFilters, this.tagSearchInput.trim().toLowerCase());
  }

  private handleClearTags() {
    this.tagSearchInput = '';
    this.isDropdownOpen = false;
    uiStore.getState().clearTagFilters();
    this.emitTagFilterChanged([], '');
  }

  private handleSearchInput(e: Event) {
    const query = (e.target as HTMLInputElement).value;
    uiStore.getState().setSearchQuery(query);
    window.dispatchEvent(
      new CustomEvent('search-query-changed', {
        detail: { query },
        bubbles: true,
        composed: true,
      })
    );
  }

  private handleLayoutSelect(mode: ViewMode) {
    uiStore.getState().setLayoutMode(mode);
    window.dispatchEvent(
      new CustomEvent('layout-mode-changed', {
        detail: { mode },
        bubbles: true,
        composed: true,
      })
    );
  }

  private handleTagInputChange(e: Event) {
    const raw = (e.target as HTMLInputElement).value;
    const normalized = raw.trim().toLowerCase().replace(/^#/, '');
    this.tagSearchInput = raw;
    this.isDropdownOpen = true;
    uiStore.getState().setTagInputFilter(normalized);
    this.emitTagFilterChanged(uiStore.getState().tagFilters, normalized);
  }

  private handleTagInputKeyDown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      const val = this.tagSearchInput.trim().toLowerCase().replace(/^#/, '');
      if (val) {
        this.addTagToFilter(val);
      }
    } else if (e.key === 'Escape') {
      this.isDropdownOpen = false;
    }
  }

  render() {
    const { layoutMode, searchQuery, formatFilter, tagFilters, filterPanelOpen } =
      this.uiState.value;

    const allExistingTags = this.getExistingTags();
    const normalizedQuery = this.tagSearchInput.toLowerCase().trim().replace(/^#/, '');
    const filteredDropdownTags = allExistingTags.filter((t) => t.includes(normalizedQuery));
    const hasTagInputOrActive = tagFilters.length > 0 || this.tagSearchInput.trim().length > 0;
    const inactiveQuickTags = allExistingTags.filter((t) => !tagFilters.includes(t));

    return html`
      <div class="${styles.navRoot}">
        <div class="${styles.toolbar}">
          <div class="${styles.leftSpacer}"></div>

          <div class="${styles.searchWrap}">
            <span class="${styles.searchIcon}">${renderIcon('search', '', 14)}</span>
            <input
              id="search-input"
              type="text"
              class="${styles.searchInput}"
              placeholder="Search images by filename, folder, tags..."
              .value=${searchQuery}
              @input=${this.handleSearchInput}
            />
            <span class="${styles.shortcutBadge}">Ctrl+F</span>
          </div>

          <div class="${styles.rightControls}">
            <div class="${styles.layoutGroup}">
              <button
                id="btn-layout-grid"
                class="${styles.layoutBtn}"
                data-active="${layoutMode === 'grid'}"
                title="Standard Grid View"
                @click=${() => this.handleLayoutSelect('grid')}
              >
                ${renderIcon('grid', '', 14)}
              </button>
              <button
                id="btn-layout-masonry"
                class="${styles.layoutBtn}"
                data-active="${layoutMode === 'masonry'}"
                title="Masonry Layout"
                @click=${() => this.handleLayoutSelect('masonry')}
              >
                ${renderIcon('masonry', '', 14)}
              </button>
              <button
                id="btn-layout-list"
                class="${styles.layoutBtn}"
                data-active="${layoutMode === 'list'}"
                title="Detailed List View"
                @click=${() => this.handleLayoutSelect('list')}
              >
                ${renderIcon('list', '', 14)}
              </button>
            </div>

            <div class="${styles.divider}"></div>

            <button
              id="btn-refine-filters"
              class="${styles.filtersToggleBtn}"
              data-open="${filterPanelOpen}"
              aria-expanded="${filterPanelOpen}"
              @click=${() => uiStore.getState().toggleFilterPanel()}
            >
              ${renderIcon('sliders', '', 14)}
              <span>Filters</span>
            </button>
          </div>
        </div>

        <div
          id="refine-filters-panel"
          class="${styles.filtersPanel}"
          data-open="${filterPanelOpen}"
        >
          <div class="${styles.filterGroup}">
            <span class="${styles.filterLabel}">Format:</span>
            <div class="${styles.formatList}">
              ${FORMAT_OPTIONS.map(
                (fmt) => html`
                  <button
                    class="${styles.formatChip}"
                    data-format="${fmt}"
                    data-active="${formatFilter === fmt}"
                    @click=${() => uiStore.getState().setFormatFilter(fmt)}
                  >
                    ${fmt}
                  </button>
                `
              )}
            </div>
          </div>

          <div class="${styles.filterGroup}">
            <span class="${styles.filterLabel}">Tags:</span>
            <div class="${styles.tagInputWrap}">
              <input
                id="tag-search-input"
                type="text"
                class="${styles.tagInput}"
                placeholder="Search tags..."
                autocomplete="off"
                .value=${this.tagSearchInput}
                @focus=${() => {
                  this.isDropdownOpen = true;
                }}
                @input=${this.handleTagInputChange}
                @keydown=${this.handleTagInputKeyDown}
              />
              <span class="${styles.tagIcon}">${renderIcon('tag', '', 12)}</span>
              <button
                id="clear-tag-btn"
                class="${styles.clearTagBtn} ${hasTagInputOrActive ? '' : 'is-hidden'}"
                title="Clear tag filter"
                @click=${this.handleClearTags}
              >
                ${renderIcon('close', '', 12)}
              </button>

              <div
                id="tag-dropdown"
                class="${styles.tagDropdown} custom-scrollbar ${this.isDropdownOpen
                  ? ''
                  : 'is-hidden'}"
              >
                ${filteredDropdownTags.length === 0
                  ? html`
                      <div class="${styles.tagDropdownEmpty}">
                        ${this.tagSearchInput.trim()
                          ? `No existing tags match "${this.tagSearchInput.trim()}"`
                          : 'No existing tags found'}
                      </div>
                    `
                  : filteredDropdownTags.map((tag) => {
                      const isActive = tagFilters.includes(tag);
                      return html`
                        <button
                          class="tag-dropdown-item ${styles.tagDropdownItem}"
                          data-tag="${tag}"
                          @click=${(e: Event) => {
                            e.stopPropagation();
                            this.addTagToFilter(tag);
                          }}
                        >
                          <span>#${tag}</span>
                          ${isActive
                            ? html`<span class="${styles.tagAddedBadge}">Added</span>`
                            : nothing}
                        </button>
                      `;
                    })}
              </div>
            </div>

            <div id="quick-tags-container" class="${styles.quickTagsContainer} custom-scrollbar">
              ${tagFilters.map(
                (tag) => html`
                  <button
                    class="active-tag-pill-btn ${styles.activeTagPill}"
                    data-tag="${tag}"
                    title="Click to remove tag filter"
                    @click=${() => this.removeTagFromFilter(tag)}
                  >
                    <span>#${tag}</span>
                    ${renderIcon('close', '', 11)}
                  </button>
                `
              )}
              ${inactiveQuickTags.map(
                (tag) => html`
                  <button
                    class="tag-pill-btn ${styles.inactiveTagPill}"
                    data-tag="${tag}"
                    title="Click to filter by #${tag}"
                    @click=${() => this.addTagToFilter(tag)}
                  >
                    +#${tag}
                  </button>
                `
              )}
            </div>
          </div>
        </div>
      </div>
    `;
  }
}
