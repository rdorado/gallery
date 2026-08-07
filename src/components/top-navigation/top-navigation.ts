import { LitElement } from 'lit';
import { customElement } from 'lit/decorators.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import templateHtml from './top-navigation.html';

@customElement('top-navigation')
export class TopNavigation extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  firstUpdated() {
    const searchInput = this.querySelector('#search-input') as HTMLInputElement | null;
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        const query = (e.target as HTMLInputElement).value.toLowerCase();
        const cards = document.querySelectorAll('.group.relative.bg-slate-900');
        cards.forEach((card) => {
          const text = card.textContent?.toLowerCase() || '';
          if (text.includes(query)) {
            (card as HTMLElement).style.display = '';
          } else {
            (card as HTMLElement).style.display = 'none';
          }
        });
      });
    }
  }

  render() {
    return unsafeHTML(templateHtml);
  }
}
