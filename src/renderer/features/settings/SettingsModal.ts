import { LitElement, html, nothing } from 'lit';
import { customElement } from 'lit/decorators.js';
import { renderIcon } from '../../components/Icon/Icon.js';
import { StoreController } from '../../stores/storeController.js';
import { type GridOverlaySettings, uiStore } from '../../stores/uiStore.js';
import styles from './SettingsModal.module.css';

interface OverlayOptionDef {
  key: keyof GridOverlaySettings;
  id: string;
  label: string;
  hint: string;
}

const OVERLAY_OPTIONS: OverlayOptionDef[] = [
  {
    key: 'size',
    id: 'setting-overlay-size',
    label: 'Size',
    hint: 'Display image file size or dimensions on the card overlay.',
  },
  {
    key: 'name',
    id: 'setting-overlay-name',
    label: 'Picture name',
    hint: 'Display filename on top of the grid picture.',
  },
  {
    key: 'folder',
    id: 'setting-overlay-folder',
    label: 'Folder',
    hint: 'Display parent folder name on top of the grid picture.',
  },
  {
    key: 'tags',
    id: 'setting-overlay-tags',
    label: 'Tags',
    hint: 'Display assigned tags on top of the grid picture.',
  },
];

@customElement('settings-modal')
export class SettingsModal extends LitElement {
  private uiState = new StoreController(this, uiStore, (s) => ({
    isSettingsOpen: s.isSettingsOpen,
    gridOverlaySettings: s.gridOverlaySettings,
  }));

  protected createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('keydown', this.handleKeyDown);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('keydown', this.handleKeyDown);
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && uiStore.getState().isSettingsOpen) {
      uiStore.getState().toggleSettings(false);
    }
  };

  render() {
    const { isSettingsOpen, gridOverlaySettings } = this.uiState.value;
    if (!isSettingsOpen) return nothing;

    return html`
      <div
        id="settings-modal"
        class="${styles.backdrop}"
        @click=${(e: Event) => {
          if (e.target === e.currentTarget) {
            uiStore.getState().toggleSettings(false);
          }
        }}
      >
        <div
          class="${styles.dialog}"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-modal-title"
        >
          <div class="${styles.header}">
            <div class="${styles.titleGroup}">
              <span class="${styles.titleIcon}">${renderIcon('settings', '', 16)}</span>
              <h2 id="settings-modal-title" class="${styles.title}">Settings</h2>
            </div>
            <button
              id="close-settings-btn"
              class="${styles.closeBtn}"
              title="Close Settings"
              @click=${() => uiStore.getState().toggleSettings(false)}
            >
              ${renderIcon('close', '', 16)}
            </button>
          </div>

          <div class="${styles.body}">
            <div class="${styles.section}">
              <h3 class="${styles.sectionTitle}">Grid Picture Overlay</h3>
              <p class="${styles.sectionDesc}">
                Choose which picture details appear on top of thumbnails in the gallery grid.
              </p>

              <div class="${styles.optionList}">
                ${OVERLAY_OPTIONS.map(
                  (opt) => html`
                    <label class="${styles.optionRow}" for="${opt.id}">
                      <span class="${styles.optionText}">
                        <span class="${styles.optionLabel}">${opt.label}</span>
                        <span class="${styles.optionHint}">${opt.hint}</span>
                      </span>
                      <input
                        id="${opt.id}"
                        type="checkbox"
                        class="${styles.checkbox}"
                        .checked=${gridOverlaySettings[opt.key]}
                        @change=${(e: Event) => {
                          const checked = (e.target as HTMLInputElement).checked;
                          uiStore.getState().setGridOverlaySetting(opt.key, checked);
                        }}
                      />
                    </label>
                  `
                )}
              </div>
            </div>
          </div>

          <div class="${styles.footer}">
            <button
              id="done-settings-btn"
              class="${styles.doneBtn}"
              @click=${() => uiStore.getState().toggleSettings(false)}
            >
              Done
            </button>
          </div>
        </div>
      </div>
    `;
  }
}
