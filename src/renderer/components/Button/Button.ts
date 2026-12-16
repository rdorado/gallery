import { LitElement, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import styles from './Button.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'iconOnly';

@customElement('ui-button')
export class UiButton extends LitElement {
  @property({ type: String }) variant: ButtonVariant = 'secondary';
  @property({ type: String }) size: ButtonSize = 'md';
  @property({ type: Boolean }) disabled = false;
  @property({ type: String }) title = '';

  protected createRenderRoot() {
    return this;
  }

  render() {
    return html`
      <button
        class="${styles.button} ${styles[this.variant]} ${styles[this.size]}"
        ?disabled=${this.disabled}
        title="${this.title}"
      >
        <slot></slot>
      </button>
    `;
  }
}
