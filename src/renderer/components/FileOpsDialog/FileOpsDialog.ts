import { LitElement, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import type {
  CopyConflictInfo,
  SaveFormatCapability,
} from '../../../shared/types/domain.js';
import { renderIcon } from '../Icon/Icon.js';
import styles from './FileOpsDialog.module.css';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface DeleteDialogState {
  mode: 'delete';
  names: string[];
  trashUnavailable?: boolean;
  errorMessage?: string;
  isBusy?: boolean;
}

export interface CopyConflictDialogState {
  mode: 'copy-conflict';
  conflict: CopyConflictInfo;
  remainingCount: number;
  destinationDir: string;
}

export interface CopyDestinationDialogState {
  mode: 'copy-destination';
  itemCount: number;
  destinationDir: string;
}

export interface SaveAsDialogState {
  mode: 'save-as';
  sourceName: string;
  sourceFormat?: string;
  sourceHasAlpha?: boolean;
  sourceIsAnimated?: boolean;
  defaultDir: string;
  formats: SaveFormatCapability[];
  requiresOverwriteConfirmation?: boolean;
  isOriginalFile?: boolean;
  existingPath?: string;
  errorMessage?: string;
  warnings?: string[];
  isBusy?: boolean;
}

export type ActiveFileOpsDialog =
  | DeleteDialogState
  | CopyConflictDialogState
  | CopyDestinationDialogState
  | SaveAsDialogState
  | null;

@customElement('file-ops-dialog')
export class FileOpsDialog extends LitElement {
  @property({ attribute: false }) dialogState: ActiveFileOpsDialog = null;

  @state() private applyToAll = false;
  @state() private destPathInput = '';
  @state() private saveFileName = '';
  @state() private saveFormat: SaveFormatCapability['id'] = 'original';
  @state() private saveQuality = 90;
  @state()  private lastDialogSignature = '';
  private lastDefaultDir = '';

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

  willUpdate() {
    const s = this.dialogState;
    if (!s) {
      this.lastDialogSignature = '';
      this.lastDefaultDir = '';
      return;
    }
    const sig =
      s.mode === 'save-as'
        ? `save-as:${s.sourceName}:${s.requiresOverwriteConfirmation ? 'ow' : 'new'}`
        : s.mode === 'copy-destination'
          ? `copy-dest:${s.itemCount}`
          : s.mode === 'copy-conflict'
            ? `conflict:${s.conflict.id}:${s.conflict.destinationPath}`
            : `delete:${s.names.length}:${s.trashUnavailable ? 'perm' : 'trash'}`;

    if (sig !== this.lastDialogSignature) {
      this.lastDialogSignature = sig;
      if (s.mode === 'copy-conflict') {
        this.applyToAll = false;
      } else if (s.mode === 'copy-destination') {
        this.destPathInput = s.destinationDir;
        this.lastDefaultDir = s.destinationDir;
      } else if (s.mode === 'save-as' && !s.requiresOverwriteConfirmation) {
        this.destPathInput = s.defaultDir;
        this.lastDefaultDir = s.defaultDir;
        this.saveFileName = s.sourceName;
        this.saveFormat = 'original';
        this.saveQuality = 90;
      }
      return;
    }

    if (s.mode === 'copy-destination' && s.destinationDir !== this.lastDefaultDir) {
      this.lastDefaultDir = s.destinationDir;
      this.destPathInput = s.destinationDir;
    } else if (s.mode === 'save-as' && s.defaultDir !== this.lastDefaultDir) {
      this.lastDefaultDir = s.defaultDir;
      this.destPathInput = s.defaultDir;
    }
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (!this.dialogState) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.emitCancel();
    }
  };

  private emitCancel() {
    this.dispatchEvent(new CustomEvent('dialog-cancel', { bubbles: true, composed: true }));
  }

  private computeSaveWarnings(s: SaveAsDialogState): string[] {
    const warnings = [...(s.warnings || [])];
    const cap = s.formats.find((f) => f.id === this.saveFormat);
    if (cap && this.saveFormat !== 'original') {
      if (cap.lossy && !warnings.some((w) => w.toLowerCase().includes('lossy'))) {
        warnings.push(`${cap.label} uses lossy compression; quality ${this.saveQuality}% may reduce detail.`);
      }
      if (
        s.sourceHasAlpha &&
        !cap.supportsAlpha &&
        !warnings.some((w) => w.toLowerCase().includes('transparency'))
      ) {
        warnings.push(`${cap.label} does not support transparency; alpha will be flattened to white.`);
      }
      if (
        s.sourceIsAnimated &&
        !cap.supportsAnimation &&
        !warnings.some((w) => w.toLowerCase().includes('animation'))
      ) {
        warnings.push(`${cap.label} does not support animation; only the first frame will be exported.`);
      }
    }
    return warnings;
  }

  render() {
    const s = this.dialogState;
    if (!s) return nothing;

    if (s.mode === 'delete') {
      return this.renderDeleteDialog(s);
    }
    if (s.mode === 'copy-destination') {
      return this.renderCopyDestinationDialog(s);
    }
    if (s.mode === 'copy-conflict') {
      return this.renderCopyConflictDialog(s);
    }
    return this.renderSaveAsDialog(s);
  }

  private renderDeleteDialog(s: DeleteDialogState) {
    const count = s.names.length;
    const isPerm = Boolean(s.trashUnavailable);
    return html`
      <div
        class="${styles.backdrop}"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fileops-delete-title"
        @click=${(e: Event) => {
          if (e.target === e.currentTarget && !s.isBusy) this.emitCancel();
        }}
      >
        <div class="${styles.dialog}" id="delete-confirm-dialog">
          <div class="${styles.header}">
            <h3 id="fileops-delete-title" class="${styles.titleGroup}">
              ${renderIcon('trash', '', 16)}
              <span>${isPerm ? 'System Trash Unavailable' : `Delete ${count} ${count === 1 ? 'Image' : 'Images'}?`}</span>
            </h3>
            <button
              type="button"
              class="${styles.closeBtn}"
              title="Cancel"
              ?disabled=${s.isBusy}
              @click=${() => this.emitCancel()}
            >
              ${renderIcon('close', '', 15)}
            </button>
          </div>
          <div class="${styles.body}">
            ${isPerm
              ? html`
                  <div class="${styles.dangerBox}">
                    ${s.errorMessage ||
                    'The system Trash is not available on this drive or environment. Files were NOT deleted.'}
                  </div>
                  <p class="${styles.message}">
                    Do you want to permanently delete ${count} ${count === 1 ? 'file' : 'files'}? This cannot be undone.
                  </p>
                `
              : html`
                  <p class="${styles.message}">
                    Selected ${count === 1 ? 'image' : 'images'} will be moved to the system Trash when available.
                  </p>
                `}
            <ul class="${styles.fileList}">
              ${s.names.slice(0, 20).map((name) => html`<li>${name}</li>`)}
              ${count > 20 ? html`<li>...and ${count - 20} more</li>` : nothing}
            </ul>
          </div>
          <div class="${styles.footer}">
            <button
              type="button"
              id="fileops-delete-cancel-btn"
              class="${styles.btn}"
              ?disabled=${s.isBusy}
              @click=${() => this.emitCancel()}
            >
              Cancel
            </button>
            <button
              type="button"
              id="fileops-delete-confirm-btn"
              class="${styles.btn} ${styles.btnDanger}"
              ?disabled=${s.isBusy}
              @click=${() =>
                this.dispatchEvent(
                  new CustomEvent('delete-confirm', {
                    detail: { allowPermanent: isPerm },
                    bubbles: true,
                    composed: true,
                  })
                )}
            >
              ${renderIcon('trash', '', 14)}
              <span>${s.isBusy ? 'Deleting...' : isPerm ? 'Permanently Delete' : 'Move to Trash'}</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }

  private renderCopyDestinationDialog(s: CopyDestinationDialogState) {
    return html`
      <div
        class="${styles.backdrop}"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fileops-copy-dest-title"
        @click=${(e: Event) => {
          if (e.target === e.currentTarget) this.emitCancel();
        }}
      >
        <div class="${styles.dialog}" id="copy-destination-dialog">
          <div class="${styles.header}">
            <h3 id="fileops-copy-dest-title" class="${styles.titleGroup}">
              ${renderIcon('copy', '', 16)}
              <span>Copy ${s.itemCount} ${s.itemCount === 1 ? 'Image' : 'Images'}</span>
            </h3>
            <button type="button" class="${styles.closeBtn}" @click=${() => this.emitCancel()}>
              ${renderIcon('close', '', 15)}
            </button>
          </div>
          <div class="${styles.body}">
            <div class="${styles.field}">
              <label class="${styles.label}" for="copy-dest-input">Destination Folder</label>
              <div class="${styles.inputRow}">
                <input
                  id="copy-dest-input"
                  type="text"
                  class="${styles.input}"
                  .value=${this.destPathInput}
                  placeholder="/path/to/destination"
                  @input=${(e: Event) => {
                    this.destPathInput = (e.target as HTMLInputElement).value;
                  }}
                />
                <button
                  type="button"
                  id="copy-browse-btn"
                  class="${styles.btn}"
                  @click=${() =>
                    this.dispatchEvent(
                      new CustomEvent('browse-destination', {
                        detail: { mode: 'copy-destination', currentPath: this.destPathInput },
                        bubbles: true,
                        composed: true,
                      })
                    )}
                >
                  Browse
                </button>
              </div>
            </div>
          </div>
          <div class="${styles.footer}">
            <button type="button" class="${styles.btn}" @click=${() => this.emitCancel()}>
              Cancel
            </button>
            <button
              type="button"
              id="copy-confirm-dest-btn"
              class="${styles.btn} ${styles.btnPrimary}"
              ?disabled=${!this.destPathInput.trim()}
              @click=${() =>
                this.dispatchEvent(
                  new CustomEvent('copy-destination-confirm', {
                    detail: { destinationDir: this.destPathInput.trim() },
                    bubbles: true,
                    composed: true,
                  })
                )}
            >
              ${renderIcon('copy', '', 14)}
              <span>Copy Here</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }

  private renderCopyConflictDialog(s: CopyConflictDialogState) {
    const emitChoice = (action: 'skip' | 'replace' | 'keep-both' | 'cancel') => {
      this.dispatchEvent(
        new CustomEvent('copy-conflict-choice', {
          detail: {
            conflictId: s.conflict.id,
            action,
            applyToAll: this.applyToAll,
          },
          bubbles: true,
          composed: true,
        })
      );
    };

    return html`
      <div
        class="${styles.backdrop}"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fileops-conflict-title"
      >
        <div class="${styles.dialog}" id="copy-conflict-dialog">
          <div class="${styles.header}">
            <h3 id="fileops-conflict-title" class="${styles.titleGroup}">
              ${renderIcon('info', '', 16)}
              <span>File Already Exists</span>
            </h3>
            <button type="button" class="${styles.closeBtn}" @click=${() => emitChoice('cancel')}>
              ${renderIcon('close', '', 15)}
            </button>
          </div>
          <div class="${styles.body}">
            <p class="${styles.message}">
              A file named <strong class="${styles.mono}">${s.conflict.name}</strong> already exists in the destination folder.
            </p>
            <div class="${styles.metaGrid}">
              <span class="${styles.metaKey}">Source size</span>
              <span class="${styles.metaVal}">${formatBytes(s.conflict.sourceSizeBytes)}</span>
              <span class="${styles.metaKey}">Existing size</span>
              <span class="${styles.metaVal}">${formatBytes(s.conflict.destinationSizeBytes)}</span>
              <span class="${styles.metaKey}">Destination</span>
              <span class="${styles.metaVal}">${s.destinationDir}</span>
            </div>
            ${s.remainingCount > 1
              ? html`
                  <label class="${styles.checkboxRow}">
                    <input
                      id="conflict-apply-all-checkbox"
                      type="checkbox"
                      .checked=${this.applyToAll}
                      @change=${(e: Event) => {
                        this.applyToAll = (e.target as HTMLInputElement).checked;
                      }}
                    />
                    <span>Apply to all remaining conflicts (${s.remainingCount})</span>
                  </label>
                `
              : nothing}
          </div>
          <div class="${styles.footer}">
            <button type="button" id="conflict-cancel-btn" class="${styles.btn}" @click=${() => emitChoice('cancel')}>
              Cancel
            </button>
            <button type="button" id="conflict-skip-btn" class="${styles.btn}" @click=${() => emitChoice('skip')}>
              Skip
            </button>
            <button type="button" id="conflict-keep-both-btn" class="${styles.btn}" @click=${() => emitChoice('keep-both')}>
              Keep Both
            </button>
            <button type="button" id="conflict-replace-btn" class="${styles.btn} ${styles.btnDanger}" @click=${() => emitChoice('replace')}>
              Replace
            </button>
          </div>
        </div>
      </div>
    `;
  }

  private renderSaveAsDialog(s: SaveAsDialogState) {
    const selectedCap = s.formats.find((f) => f.id === this.saveFormat);
    const warnings = this.computeSaveWarnings(s);

    return html`
      <div
        class="${styles.backdrop}"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fileops-saveas-title"
        @click=${(e: Event) => {
          if (e.target === e.currentTarget && !s.isBusy) this.emitCancel();
        }}
      >
        <div class="${styles.dialog}" id="save-as-dialog">
          <div class="${styles.header}">
            <h3 id="fileops-saveas-title" class="${styles.titleGroup}">
              ${renderIcon('save', '', 16)}
              <span>${s.requiresOverwriteConfirmation ? 'Confirm Overwrite' : 'Save Image As'}</span>
            </h3>
            <button
              type="button"
              class="${styles.closeBtn}"
              ?disabled=${s.isBusy}
              @click=${() => this.emitCancel()}
            >
              ${renderIcon('close', '', 15)}
            </button>
          </div>
          <div class="${styles.body}">
            ${s.errorMessage
              ? html`<div class="${styles.dangerBox}">${s.errorMessage}</div>`
              : nothing}

            ${s.requiresOverwriteConfirmation
              ? html`
                  <div class="${styles.warningBox}">
                    ${s.isOriginalFile
                      ? html`<span><strong>Warning:</strong> This will overwrite the original image file.</span>`
                      : html`<span>A file already exists at this destination.</span>`}
                    <span class="${styles.mono}">${s.existingPath}</span>
                  </div>
                `
              : html`
                  <div class="${styles.field}">
                    <label class="${styles.label}" for="saveas-dir-input">Destination Folder</label>
                    <div class="${styles.inputRow}">
                      <input
                        id="saveas-dir-input"
                        type="text"
                        class="${styles.input}"
                        .value=${this.destPathInput}
                        @input=${(e: Event) => {
                          this.destPathInput = (e.target as HTMLInputElement).value;
                        }}
                      />
                      <button
                        type="button"
                        id="saveas-browse-btn"
                        class="${styles.btn}"
                        @click=${() =>
                          this.dispatchEvent(
                            new CustomEvent('browse-destination', {
                              detail: { mode: 'save-as', currentPath: this.destPathInput },
                              bubbles: true,
                              composed: true,
                            })
                          )}
                      >
                        Browse
                      </button>
                    </div>
                  </div>

                  <div class="${styles.field}">
                    <label class="${styles.label}" for="saveas-name-input">File Name</label>
                    <input
                      id="saveas-name-input"
                      type="text"
                      class="${styles.input}"
                      .value=${this.saveFileName}
                      @input=${(e: Event) => {
                        this.saveFileName = (e.target as HTMLInputElement).value;
                      }}
                    />
                  </div>

                  <div class="${styles.field}">
                    <label class="${styles.label}" for="saveas-format-select">Format</label>
                    <select
                      id="saveas-format-select"
                      class="${styles.select}"
                      .value=${this.saveFormat}
                      @change=${(e: Event) => {
                        this.saveFormat = (e.target as HTMLSelectElement)
                          .value as SaveFormatCapability['id'];
                      }}
                    >
                      ${s.formats
                        .filter((f) => f.available)
                        .map((fmt) => html`<option value="${fmt.id}">${fmt.label}</option>`)}
                    </select>
                  </div>

                  ${selectedCap?.lossy
                    ? html`
                        <div class="${styles.field}">
                          <label class="${styles.label}" for="saveas-quality-range">
                            Quality (${this.saveQuality}%)
                          </label>
                          <div class="${styles.rangeRow}">
                            <input
                              id="saveas-quality-range"
                              type="range"
                              min="1"
                              max="100"
                              class="${styles.range}"
                              .value=${String(this.saveQuality)}
                              @input=${(e: Event) => {
                                this.saveQuality = Number((e.target as HTMLInputElement).value);
                              }}
                            />
                            <span class="${styles.mono}">${this.saveQuality}%</span>
                          </div>
                        </div>
                      `
                    : nothing}
                `}

            ${warnings.length > 0
              ? html`
                  <div class="${styles.warningBox}" id="saveas-warnings">
                    ${warnings.map((w) => html`<div>${w}</div>`)}
                  </div>
                `
              : nothing}
          </div>
          <div class="${styles.footer}">
            <button
              type="button"
              id="saveas-cancel-btn"
              class="${styles.btn}"
              ?disabled=${s.isBusy}
              @click=${() => this.emitCancel()}
            >
              Cancel
            </button>
            <button
              type="button"
              id="saveas-submit-btn"
              class="${styles.btn} ${s.requiresOverwriteConfirmation ? styles.btnDanger : styles.btnPrimary}"
              ?disabled=${s.isBusy || (!s.requiresOverwriteConfirmation && (!this.destPathInput.trim() || !this.saveFileName.trim()))}
              @click=${() =>
                this.dispatchEvent(
                  new CustomEvent('save-as-submit', {
                    detail: {
                      destinationDir: this.destPathInput.trim(),
                      fileName: this.saveFileName.trim(),
                      outputFormat: this.saveFormat,
                      quality: this.saveQuality,
                      confirmOverwrite: Boolean(s.requiresOverwriteConfirmation),
                    },
                    bubbles: true,
                    composed: true,
                  })
                )}
            >
              ${renderIcon('save', '', 14)}
              <span>${s.isBusy ? 'Saving...' : s.requiresOverwriteConfirmation ? 'Overwrite File' : 'Save'}</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }
}
