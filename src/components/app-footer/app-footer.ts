import { LitElement } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import templateHtml from './app-footer.html';
import { AppStatus } from '../../types';

@customElement('app-footer')
export class AppFooter extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  render() {
    return unsafeHTML(templateHtml);
  }
}
