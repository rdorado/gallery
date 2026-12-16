import { LitElement, html } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { renderIcon } from '../../components/Icon/Icon.js';
import { isElectronRuntime, platformBridge, resolveIconSrc } from '../../services/bridge.js';
import { galleryStore } from '../../stores/galleryStore.js';
import { libraryStore } from '../../stores/libraryStore.js';
import { StoreController } from '../../stores/storeController.js';
import { uiStore } from '../../stores/uiStore.js';
import styles from './TitleBar.module.css';

@customElement('title-bar')
export class TitleBar extends LitElement {
  @state() private isMaximized = false;
  private unsubscribeWindowState?: () => void;

  private uiState = new StoreController(this, uiStore, (s) => ({
    theme: s.theme,
  }));

  private libraryState = new StoreController(this, libraryStore, (s) => ({
    activeView: s.activeView,
    selectedFolderName: s.selectedFolderName,
    selectedSubfolderName: s.selectedSubfolderName,
  }));

  private galleryState = new StoreController(this, galleryStore, (s) => ({
    selectedGalleryName: s.selectedGalleryName,
  }));

  protected createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    void this.syncInitialWindowState();
    this.unsubscribeWindowState = platformBridge.onWindowStateChanged((maximized) => {
      this.isMaximized = maximized;
      uiStore.getState().setWindowMaximized(maximized);
    });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.unsubscribeWindowState?.();
  }

  private async syncInitialWindowState() {
    const status = await platformBridge.getWindowStatus();
    this.isMaximized = Boolean(status.isMaximized);
    uiStore.getState().setWindowMaximized(this.isMaximized);
  }

  private getWindowTitle(): string {
    const { activeView, selectedFolderName, selectedSubfolderName } = this.libraryState.value;
    const { selectedGalleryName } = this.galleryState.value;

    if (activeView === 'favorites') return 'Gallery — Starred Favorites';
    if (activeView === 'gallery' && selectedGalleryName) return `Gallery — ${selectedGalleryName}`;
    if (activeView === 'folder' && selectedFolderName) {
      return selectedSubfolderName
        ? `Gallery — ${selectedFolderName} / ${selectedSubfolderName}`
        : `Gallery — ${selectedFolderName}`;
    }
    return 'Gallery — All Images';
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
    void this.uiState.value;
    const maxTitle = this.isMaximized ? 'Restore Window' : 'Maximize Window';

    return html`
      <div class="${styles.titlebar}">
        <div class="${styles.leftGroup}">
          <div class="${styles.brand}">
            <img
              src="${resolveIconSrc()}"
              alt="Gallery Icon"
              class="${styles.brandIcon}"
              referrerPolicy="no-referrer"
            />
            <span class="${styles.brandName}">Gallery</span>
          </div>
        </div>

        <div class="${styles.centerTitle}">${this.getWindowTitle()}</div>

        <div class="${styles.rightGroup}">
          <div class="${styles.controls}">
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
