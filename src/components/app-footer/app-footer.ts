import { LitElement } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import templateHtml from './app-footer.html';
import { AppStatus } from '../../types';

@customElement('app-footer')
export class AppFooter extends LitElement {
  @state()
  private backendStatus = 'Checking backend...';

  @state()
  private isBackendConnected = false;

  protected createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    this.checkBackend();
  }

  private async checkBackend() {
    try {
      const res = await fetch('/api/health');
      const data: AppStatus = await res.json();
      if (data.status === 'ok') {
        this.backendStatus = 'Backend Ready';
        this.isBackendConnected = true;
      } else {
        this.backendStatus = 'Backend Error';
        this.isBackendConnected = false;
      }
    } catch {
      this.backendStatus = 'Backend Offline';
      this.isBackendConnected = false;
    }
    this.updateStatusUI();
  }

  private updateStatusUI() {
    const dot = this.querySelector('#backend-status-dot');
    const text = this.querySelector('#backend-status-text');

    if (text) {
      text.textContent = this.backendStatus;
    }
    if (dot) {
      if (this.isBackendConnected) {
        dot.className = 'w-1.5 h-1.5 rounded-full bg-emerald-500';
      } else {
        dot.className = 'w-1.5 h-1.5 rounded-full bg-rose-500';
      }
    }
  }

  render() {
    return unsafeHTML(templateHtml);
  }
}
