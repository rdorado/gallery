import { LitElement, html, nothing } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { renderIcon } from '../Icon/Icon.js';
import styles from './TreeView.module.css';

export interface TreeViewNode {
  id: string;
  label: string;
  count?: number;
  expanded?: boolean;
  children?: TreeViewNode[];
}

/**
 * Reusable hierarchical TreeView primitive for directories, vector layers,
 * and nested scene graphs.
 */
@customElement('ui-tree-view')
export class UiTreeView extends LitElement {
  @property({ type: Array }) nodes: TreeViewNode[] = [];
  @property({ type: String }) selectedId: string | null = null;

  protected createRenderRoot() {
    return this;
  }

  private handleSelect(node: TreeViewNode) {
    this.dispatchEvent(
      new CustomEvent('tree-select', {
        detail: { node },
        bubbles: true,
        composed: true,
      })
    );
  }

  private handleToggle(node: TreeViewNode, event: Event) {
    event.stopPropagation();
    this.dispatchEvent(
      new CustomEvent('tree-toggle', {
        detail: { node },
        bubbles: true,
        composed: true,
      })
    );
  }

  private renderNodes(items: TreeViewNode[], isBranch = false) {
    if (!items.length) return nothing;
    return html`
      <div class="${isBranch ? styles.treeBranch : styles.treeRoot}">
        ${items.map((node) => {
          const hasChildren = Boolean(node.children && node.children.length > 0);
          const isExpanded = node.expanded !== false;
          const isSelected = this.selectedId === node.id;

          return html`
            <div>
              <div
                class="${styles.treeRow} ${isSelected ? styles.treeRowSelected : ''}"
                @click=${() => this.handleSelect(node)}
              >
                <div class="${styles.treeRowLeft}">
                  ${hasChildren
                    ? html`
                        <button
                          class="${styles.treeChevronBtn} ${isExpanded
                            ? styles.treeChevronExpanded
                            : ''}"
                          @click=${(e: Event) => this.handleToggle(node, e)}
                          title="${isExpanded ? 'Collapse' : 'Expand'}"
                        >
                          ${renderIcon('chevron-right', '', 12)}
                        </button>
                      `
                    : html`<span>${renderIcon('chevron-right', '', 10)}</span>`}
                  <span class="${styles.treeLabel}">${node.label}</span>
                </div>
                ${node.count !== undefined
                  ? html`<span class="${styles.treeBadge}">${node.count}</span>`
                  : nothing}
              </div>
              ${hasChildren && isExpanded ? this.renderNodes(node.children!, true) : nothing}
            </div>
          `;
        })}
      </div>
    `;
  }

  render() {
    return this.renderNodes(this.nodes, false);
  }
}
