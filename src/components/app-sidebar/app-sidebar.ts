import { LitElement } from 'lit';
import { customElement } from 'lit/decorators.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import templateHtml from './app-sidebar.html';

@customElement('app-sidebar')
export class AppSidebar extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  render() {
    return unsafeHTML(templateHtml);
  }
}
