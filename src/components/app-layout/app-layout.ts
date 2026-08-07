import { LitElement } from 'lit';
import { customElement } from 'lit/decorators.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import templateHtml from './app-layout.html';

// Import all child web components
import '../title-bar/title-bar';
import '../top-navigation/top-navigation';
import '../app-sidebar/app-sidebar';
import '../image-grid/image-grid';
import '../image-inspector/image-inspector';
import '../app-footer/app-footer';

@customElement('app-layout')
export class AppLayout extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  render() {
    return unsafeHTML(templateHtml);
  }
}
