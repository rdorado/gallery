import { LitElement, html } from 'lit';
import { customElement } from 'lit/decorators.js';
import '../features/title-bar/TitleBar.js';
import '../features/navigation/TopNavigation.js';
import '../features/explorer/AppSidebar.js';
import '../features/gallery/ImageGrid.js';
import '../features/inspector/ImageInspector.js';
import '../features/settings/SettingsModal.js';
import '../features/status-bar/AppFooter.js';
import styles from './AppShell.module.css';

@customElement('app-layout')
export class AppLayout extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  render() {
    return html`
      <div class="${styles.shell}">
        <title-bar></title-bar>
        <top-navigation></top-navigation>
        <div class="${styles.workspace}">
          <app-sidebar></app-sidebar>
          <image-grid class="${styles.mainPane}"></image-grid>
          <image-inspector></image-inspector>
        </div>
        <app-footer></app-footer>
        <settings-modal></settings-modal>
      </div>
    `;
  }
}
