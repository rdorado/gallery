import { LitElement } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import templateHtml from './top-navigation.html';

@customElement('top-navigation')
export class TopNavigation extends LitElement {
  @state()
  private currentLayout: 'grid' | 'masonry' | 'list' = 'grid';

  @state()
  private existingTags: string[] = [];

  @state()
  private activeTags: string[] = [];

  protected createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('image-tags-updated', this.handleImageTagsUpdated as EventListener);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('image-tags-updated', this.handleImageTagsUpdated as EventListener);
  }

  firstUpdated() {
    this.setupSearch();
    this.setupLayoutButtons();
    this.setupFilterToggle();
    this.setupTagSearch();
    this.fetchExistingTags();
  }

  private handleImageTagsUpdated = () => {
    this.fetchExistingTags();
  };

  private async fetchExistingTags() {
    const tagSet = new Set<string>();
    try {
      const res = await fetch('/api/image-tags');
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.relations)) {
          data.relations.forEach((r: any) => {
            if (r.tag_name && r.tag_name.trim()) {
              tagSet.add(r.tag_name.trim().toLowerCase());
            }
          });
        }
      }
    } catch (e) {
      // ignore
    }

    try {
      const res = await fetch('/api/images');
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.images)) {
          data.images.forEach((img: any) => {
            if (Array.isArray(img.tags)) {
              img.tags.forEach((t: string) => {
                if (t && t.trim()) tagSet.add(t.trim().toLowerCase());
              });
            }
          });
        }
      }
    } catch (e) {
      // ignore
    }

    this.existingTags = Array.from(tagSet).sort((a, b) => a.localeCompare(b));
    this.renderQuickTags();
  }

  private setupTagSearch() {
    const tagInput = this.querySelector('#tag-search-input') as HTMLInputElement | null;
    const clearBtn = this.querySelector('#clear-tag-btn') as HTMLElement | null;
    const dropdown = this.querySelector('#tag-dropdown') as HTMLElement | null;

    const dispatchTagEvent = () => {
      const tagString = this.activeTags.length > 0 ? this.activeTags.join(',') : (tagInput ? tagInput.value.trim().toLowerCase() : '');
      window.dispatchEvent(
        new CustomEvent('tag-filter-changed', {
          detail: { tag: tagString, tags: [...this.activeTags] },
          bubbles: true,
          composed: true,
        })
      );
    };

    const updateUIState = () => {
      if (clearBtn) {
        if (this.activeTags.length > 0 || (tagInput && tagInput.value.trim() !== '')) {
          clearBtn.classList.remove('hidden');
        } else {
          clearBtn.classList.add('hidden');
        }
      }
      this.renderQuickTags();
    };

    const renderDropdown = (query: string) => {
      if (!dropdown) return;
      const q = query.toLowerCase().trim().replace(/^#/, '');
      const filtered = this.existingTags.filter((t) => t.includes(q));

      if (filtered.length === 0) {
        dropdown.innerHTML = `<div class="px-3 py-2 text-xs text-slate-400 italic">${
          query ? `No existing tags match "${query}"` : 'No existing tags found'
        }</div>`;
      } else {
        dropdown.innerHTML = filtered
          .map((tag) => {
            const isActive = this.activeTags.includes(tag);
            return `
              <button
                class="tag-dropdown-item w-full text-left px-3 py-1.5 text-xs text-slate-200 hover:bg-indigo-600 hover:text-white flex items-center justify-between transition-colors cursor-pointer"
                data-tag="${tag}"
              >
                <span>#${tag}</span>
                ${isActive ? '<span class="text-[10px] bg-indigo-900/80 text-indigo-200 px-1.5 py-0.5 rounded border border-indigo-700 font-medium">Added</span>' : ''}
              </button>
            `;
          })
          .join('');

        dropdown.querySelectorAll('.tag-dropdown-item').forEach((item) => {
          item.addEventListener('click', (e) => {
            e.stopPropagation();
            const tag = item.getAttribute('data-tag');
            if (tag) {
              this.addTagToFilter(tag);
              if (tagInput) tagInput.value = '';
              dropdown.classList.add('hidden');
            }
          });
        });
      }

      dropdown.classList.remove('hidden');
    };

    if (tagInput) {
      tagInput.addEventListener('focus', () => {
        renderDropdown(tagInput.value);
      });

      tagInput.addEventListener('input', () => {
        const val = tagInput.value.trim().toLowerCase().replace(/^#/, '');
        renderDropdown(val);
        updateUIState();
        dispatchTagEvent();
      });

      tagInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const val = tagInput.value.trim().toLowerCase().replace(/^#/, '');
          if (val) {
            this.addTagToFilter(val);
            tagInput.value = '';
            if (dropdown) dropdown.classList.add('hidden');
          }
        } else if (e.key === 'Escape') {
          if (dropdown) dropdown.classList.add('hidden');
        }
      });
    }

    // Close dropdown on outside click
    document.addEventListener('click', (e) => {
      const target = e.target as Node;
      if (tagInput && !tagInput.contains(target) && dropdown && !dropdown.contains(target)) {
        dropdown.classList.add('hidden');
      }
    });

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        this.activeTags = [];
        if (tagInput) tagInput.value = '';
        if (dropdown) dropdown.classList.add('hidden');
        updateUIState();
        dispatchTagEvent();
      });
    }

    this.renderQuickTags();
  }

  public addTagToFilter(tag: string) {
    const norm = tag.toLowerCase().trim().replace(/^#/, '');
    if (!norm) return;
    if (!this.activeTags.includes(norm)) {
      this.activeTags = [...this.activeTags, norm];
    }
    const tagInput = this.querySelector('#tag-search-input') as HTMLInputElement | null;
    const clearBtn = this.querySelector('#clear-tag-btn') as HTMLElement | null;
    if (tagInput) tagInput.value = '';
    if (clearBtn) clearBtn.classList.remove('hidden');

    this.renderQuickTags();

    window.dispatchEvent(
      new CustomEvent('tag-filter-changed', {
        detail: { tag: this.activeTags.join(','), tags: [...this.activeTags] },
        bubbles: true,
        composed: true,
      })
    );
  }

  public removeTagFromFilter(tag: string) {
    const norm = tag.toLowerCase().trim().replace(/^#/, '');
    this.activeTags = this.activeTags.filter((t) => t !== norm);

    const tagInput = this.querySelector('#tag-search-input') as HTMLInputElement | null;
    const clearBtn = this.querySelector('#clear-tag-btn') as HTMLElement | null;
    if (this.activeTags.length === 0 && clearBtn && (!tagInput || tagInput.value === '')) {
      clearBtn.classList.add('hidden');
    }

    this.renderQuickTags();

    const tagString = this.activeTags.length > 0 ? this.activeTags.join(',') : (tagInput ? tagInput.value.trim().toLowerCase() : '');
    window.dispatchEvent(
      new CustomEvent('tag-filter-changed', {
        detail: { tag: tagString, tags: [...this.activeTags] },
        bubbles: true,
        composed: true,
      })
    );
  }

  private renderQuickTags() {
    const container = this.querySelector('#quick-tags-container');
    if (!container) return;

    let html = '';

    // Render active tag pills first
    this.activeTags.forEach((tag) => {
      html += `
        <button
          class="active-tag-pill-btn px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-600 text-white border border-indigo-500 shadow-xs flex items-center gap-1 cursor-pointer whitespace-nowrap"
          data-tag="${tag}"
          title="Click to remove tag filter"
        >
          <span>#${tag}</span>
          <svg class="w-3 h-3 hover:text-indigo-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      `;
    });

    // Render remaining existing tags
    const inactiveTags = this.existingTags.filter((t) => !this.activeTags.includes(t));
    inactiveTags.forEach((tag) => {
      html += `
        <button
          class="tag-pill-btn px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-800 text-slate-300 hover:bg-slate-700 border border-slate-700/60 transition-colors cursor-pointer whitespace-nowrap"
          data-tag="${tag}"
          title="Click to filter by #${tag}"
        >
          +#${tag}
        </button>
      `;
    });

    container.innerHTML = html;

    // Attach click listeners to active tag pills
    container.querySelectorAll('.active-tag-pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tag = btn.getAttribute('data-tag');
        if (tag) this.removeTagFromFilter(tag);
      });
    });

    // Attach click listeners to inactive tag pills
    container.querySelectorAll('.tag-pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tag = btn.getAttribute('data-tag');
        if (tag) this.addTagToFilter(tag);
      });
    });
  }

  private setupFilterToggle() {
    const btnRefine = this.querySelector('#btn-refine-filters');
    const panel = this.querySelector('#refine-filters-panel');

    if (btnRefine && panel) {
      btnRefine.addEventListener('click', () => {
        panel.classList.toggle('hidden');
        const isExpanded = !panel.classList.contains('hidden');
        if (isExpanded) {
          btnRefine.classList.remove('bg-slate-800', 'border-slate-700', 'text-slate-300', 'hover:bg-slate-700');
          btnRefine.classList.add('bg-indigo-600/20', 'border-indigo-500', 'text-indigo-300');
        } else {
          btnRefine.classList.remove('bg-indigo-600/20', 'border-indigo-500', 'text-indigo-300');
          btnRefine.classList.add('bg-slate-800', 'border-slate-700', 'text-slate-300', 'hover:bg-slate-700');
        }
      });
    }
  }

  private setupSearch() {
    const searchInput = this.querySelector('#search-input') as HTMLInputElement | null;
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        const query = (e.target as HTMLInputElement).value;
        window.dispatchEvent(
          new CustomEvent('search-query-changed', {
            detail: { query },
            bubbles: true,
            composed: true,
          })
        );

        // Fallback direct DOM filter for existing elements
        const cards = document.querySelectorAll('.group');
        const lowerQ = query.toLowerCase();
        cards.forEach((card) => {
          const text = card.textContent?.toLowerCase() || '';
          if (text.includes(lowerQ)) {
            (card as HTMLElement).style.display = '';
          } else {
            (card as HTMLElement).style.display = 'none';
          }
        });
      });
    }
  }

  private setupLayoutButtons() {
    const btnGrid = this.querySelector('#btn-layout-grid');
    const btnMasonry = this.querySelector('#btn-layout-masonry');
    const btnList = this.querySelector('#btn-layout-list');

    btnGrid?.addEventListener('click', () => this.setLayout('grid'));
    btnMasonry?.addEventListener('click', () => this.setLayout('masonry'));
    btnList?.addEventListener('click', () => this.setLayout('list'));
  }

  private setLayout(mode: 'grid' | 'masonry' | 'list') {
    this.currentLayout = mode;
    this.updateButtonStyles();
    window.dispatchEvent(
      new CustomEvent('layout-mode-changed', {
        detail: { mode },
        bubbles: true,
        composed: true,
      })
    );
  }

  private updateButtonStyles() {
    const btnGrid = this.querySelector('#btn-layout-grid');
    const btnMasonry = this.querySelector('#btn-layout-masonry');
    const btnList = this.querySelector('#btn-layout-list');

    const activeClasses = ['bg-indigo-600', 'text-white', 'shadow-sm'];
    const inactiveClasses = ['text-slate-400', 'hover:text-slate-200'];

    const setClasses = (el: Element | null, isActive: boolean) => {
      if (!el) return;
      if (isActive) {
        el.classList.remove(...inactiveClasses);
        el.classList.add(...activeClasses);
      } else {
        el.classList.remove(...activeClasses);
        el.classList.add(...inactiveClasses);
      }
    };

    setClasses(btnGrid, this.currentLayout === 'grid');
    setClasses(btnMasonry, this.currentLayout === 'masonry');
    setClasses(btnList, this.currentLayout === 'list');
  }

  render() {
    return unsafeHTML(templateHtml);
  }
}

