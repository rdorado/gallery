import { LitElement } from 'lit';
import { customElement } from 'lit/decorators.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import templateHtml from './image-grid.html';

@customElement('image-grid')
export class ImageGrid extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  firstUpdated() {
    const cards = this.querySelectorAll('.group.relative.bg-slate-900');
    cards.forEach((card) => {
      card.addEventListener('click', () => {
        cards.forEach((c) => {
          c.classList.remove('border-indigo-500');
          c.classList.add('border-slate-800');
        });
        card.classList.remove('border-slate-800');
        card.classList.add('border-indigo-500');
      });
    });
  }

  render() {
    return unsafeHTML(templateHtml);
  }
}
