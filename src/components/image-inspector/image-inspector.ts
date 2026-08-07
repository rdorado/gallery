import { LitElement } from 'lit';
import { customElement } from 'lit/decorators.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import templateHtml from './image-inspector.html';

@customElement('image-inspector')
export class ImageInspector extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  render() {
    return unsafeHTML(templateHtml);
  }
}
