import { LitElement } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import templateHtml from './title-bar.html';

@customElement('title-bar')
export class TitleBar extends LitElement {
  @state()
  private isDark = true;

  @state()
  private isMaximized = false;

  protected createRenderRoot() {
    return this;
  }

  firstUpdated() {
    this.setupThemeToggle();
    this.setupWindowControls();
    this.checkInitialWindowState();
  }

  private setupThemeToggle() {
    const themeBtn = this.querySelector('#theme-toggle-btn');
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        this.isDark = !this.isDark;
        if (this.isDark) {
          document.documentElement.classList.add('dark');
        } else {
          document.documentElement.classList.remove('dark');
        }
      });
    }
  }

  private setupWindowControls() {
    const minBtn = this.querySelector('#minimize-btn');
    const maxBtn = this.querySelector('#maximize-btn');
    const closeBtn = this.querySelector('#close-btn');

    minBtn?.addEventListener('click', () => this.handleMinimize());
    maxBtn?.addEventListener('click', () => this.handleMaximize());
    closeBtn?.addEventListener('click', () => this.handleClose());
  }

  private async checkInitialWindowState() {
    if (window.electronAPI) {
      try {
        this.isMaximized = await window.electronAPI.isMaximized();
        this.updateMaximizeIcon();
      } catch {
        // Ignore
      }
    } else {
      try {
        const res = await fetch('/api/window/status');
        const data = await res.json();
        if (data && typeof data.isMaximized === 'boolean') {
          this.isMaximized = data.isMaximized;
          this.updateMaximizeIcon();
        }
      } catch {
        // Ignore
      }
    }
  }

  private async handleMinimize() {
    if (window.electronAPI) {
      window.electronAPI.minimize();
    } else {
      try {
        await fetch('/api/window/minimize', { method: 'POST' });
      } catch (e) {
        console.warn('Minimize error:', e);
      }
      this.showWebToast('Window Minimized');
    }
  }

  private async handleMaximize() {
    if (window.electronAPI) {
      window.electronAPI.maximize();
      this.isMaximized = !this.isMaximized;
      this.updateMaximizeIcon();
    } else {
      try {
        const res = await fetch('/api/window/maximize', { method: 'POST' });
        const data = await res.json();
        if (data && typeof data.isMaximized === 'boolean') {
          this.isMaximized = data.isMaximized;
        } else {
          // Toggle Web Fullscreen as fallback in browser preview
          if (!document.fullscreenElement) {
            await document.documentElement.requestFullscreen().catch(() => {});
            this.isMaximized = true;
          } else {
            await document.exitFullscreen().catch(() => {});
            this.isMaximized = false;
          }
        }
      } catch {
        this.isMaximized = !this.isMaximized;
      }
      this.updateMaximizeIcon();
    }
  }

  private async handleClose() {
    if (window.electronAPI) {
      window.electronAPI.close();
    } else {
      try {
        await fetch('/api/window/close', { method: 'POST' });
      } catch (e) {
        console.warn('Close error:', e);
      }
      this.showWebToast('Application Closed');
    }
  }

  private updateMaximizeIcon() {
    const icon = this.querySelector('#maximize-icon');
    const maxBtn = this.querySelector('#maximize-btn') as HTMLElement | null;
    if (!icon) return;

    if (this.isMaximized) {
      icon.innerHTML = `<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 8h10v10H8z M6 16H4V4h12v2" />`;
      maxBtn?.setAttribute('title', 'Restore Window');
    } else {
      icon.innerHTML = `<rect width="18" height="18" x="3" y="3" rx="2" stroke-width="2"/>`;
      maxBtn?.setAttribute('title', 'Maximize Window');
    }
  }

  private showWebToast(message: string) {
    let toast = document.getElementById('web-window-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'web-window-toast';
      toast.className = 'fixed bottom-10 right-4 z-50 px-3 py-1.5 bg-indigo-600 text-white text-xs font-medium rounded-lg shadow-lg transition-all duration-300 opacity-0 pointer-events-none';
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.remove('opacity-0');
    toast.classList.add('opacity-100');
    setTimeout(() => {
      toast?.classList.remove('opacity-100');
      toast?.classList.add('opacity-0');
    }, 2000);
  }

  render() {
    return unsafeHTML(templateHtml);
  }
}
