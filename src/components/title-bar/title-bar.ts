import { LitElement } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import templateHtml from './title-bar.html';

@customElement('title-bar')
export class TitleBar extends LitElement {
  @state()
  private isDark = true;

  protected createRenderRoot() {
    return this;
  }

  firstUpdated() {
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

  render() {
    return unsafeHTML(templateHtml);
  }
}
