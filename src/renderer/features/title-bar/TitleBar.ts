import { LitElement, html } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { renderIcon } from '../../components/Icon/Icon.js';
import { isElectronRuntime, platformBridge } from '../../services/bridge.js';
import { StoreController } from '../../stores/storeController.js';
import { uiStore } from '../../stores/uiStore.js';
import styles from './TitleBar.module.css';

@customElement('title-bar')
export class TitleBar extends LitElement {
  @state() private isMaximized = false;
  private unsubscribeWindowState?: () => void;

  private uiState = new StoreController(this, uiStore, (s) => ({
    theme: s.theme,
    searchQuery: s.searchQuery,
  }));

  protected createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    void this.syncInitialWindowState();
    window.addEventListener('keydown', this.handleGlobalShortcut);
    this.unsubscribeWindowState = platformBridge.onWindowStateChanged((maximized) => {
      this.isMaximized = maximized;
      uiStore.getState().setWindowMaximized(maximized);
    });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('keydown', this.handleGlobalShortcut);
    this.unsubscribeWindowState?.();
  }

  private handleGlobalShortcut = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      const input = this.querySelector('#search-input') as HTMLInputElement | null;
      input?.focus();
      input?.select();
    }
  };

  private async syncInitialWindowState() {
    const status = await platformBridge.getWindowStatus();
    this.isMaximized = Boolean(status.isMaximized);
    uiStore.getState().setWindowMaximized(this.isMaximized);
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

  private showWebToast(message: string) {
    if (isElectronRuntime()) return;
    let toast = document.getElementById('web-window-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'web-window-toast';
      toast.className = 'web-window-toast';
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.setAttribute('data-visible', 'true');
    setTimeout(() => {
      toast?.setAttribute('data-visible', 'false');
    }, 2000);
  }

  private async handleMinimize() {
    try {
      await platformBridge.minimizeWindow();
    } catch {
      // Ignore fallback errors in isolated tests
    }
    this.showWebToast('Window Minimized');
  }

  private async handleMaximize() {
    const nextFallback = !this.isMaximized;
    try {
      if (window.electronAPI) {
        const result = await window.electronAPI.maximize();
        this.isMaximized = typeof result === 'boolean' ? result : nextFallback;
      } else {
        this.isMaximized = await platformBridge.maximizeWindow();
      }
    } catch {
      this.isMaximized = nextFallback;
    }
    uiStore.getState().setWindowMaximized(this.isMaximized);
  }

  private async handleClose() {
    try {
      await platformBridge.closeWindow();
    } catch {
      // Ignore fallback errors in isolated tests
    }
    this.showWebToast('Application Closed');
  }

  private handleToggleTheme() {
    uiStore.getState().toggleTheme();
  }

  render() {
    const { searchQuery } = this.uiState.value;
    const maxTitle = this.isMaximized ? 'Restore Window' : 'Maximize Window';

    return html`
      <div class="${styles.titlebar}">
        <div class="${styles.leftSpacer}"></div>

        <div class="${styles.centerSearch}">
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
        </div>

        <div class="${styles.rightGroup}">
          <div class="${styles.controls}">
            <button
              id="settings-btn"
              class="${styles.controlBtn}"
              title="Settings"
              @click=${() => uiStore.getState().toggleSettings()}
            >
              ${renderIcon('settings', '', 14)}
            </button>
            <button
              id="theme-toggle-btn"
              class="${styles.controlBtn}"
              title="Toggle Theme"
              @click=${this.handleToggleTheme}
            >
              ${renderIcon('sun', '', 14)}
            </button>
            <button
              id="minimize-btn"
              class="${styles.controlBtn}"
              title="Minimize Window"
              @click=${this.handleMinimize}
            >
              ${renderIcon('minus', '', 14)}
            </button>
            <button
              id="maximize-btn"
              class="${styles.controlBtn}"
              title="${maxTitle}"
              @click=${this.handleMaximize}
            >
              ${this.isMaximized
                ? html`<svg
                    id="maximize-icon"
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path d="M8 8h10v10H8zM6 16H4V4h12v2"></path>
                  </svg>`
                : html`<svg
                    id="maximize-icon"
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <rect width="18" height="18" x="3" y="3" rx="2"></rect>
                  </svg>`}
            </button>
            <button
              id="close-btn"
              class="${styles.controlBtn} ${styles.closeBtn}"
              title="Close Application"
              @click=${this.handleClose}
            >
              ${renderIcon('close', '', 15)}
            </button>
          </div>
        </div>
      </div>
    `;
  }
}
