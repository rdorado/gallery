import { LitElement } from 'lit';
import { customElement } from 'lit/decorators.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';
import templateHtml from './main.html';
import './components/app-layout/app-layout';

@customElement('my-app')
export class MyApp extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  render() {
    return unsafeHTML(templateHtml);
  }
}
