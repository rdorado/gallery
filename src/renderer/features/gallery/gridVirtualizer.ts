export const GRID_GAP_PX = 16;
export const GRID_CARD_BORDER_PX = 1;
export const LIST_GAP_PX = 6;
export const LIST_ROW_HEIGHT_PX = 58;
export const LIST_ROW_STEP_PX = LIST_ROW_HEIGHT_PX + LIST_GAP_PX;
export const INITIAL_FALLBACK_WINDOW = 48;
export const PRELOAD_EXTRA_ITEMS = 24;

export type ScrollDirection = 'up' | 'down' | 'idle';

export interface VirtualWindow {
  startIndex: number;
  endIndex: number;
  startRow: number;
  endRow: number;
  totalRows: number;
  colCount: number;
  rowHeightPx: number;
  cardHeightPx: number;
  gapPx: number;
  totalContentHeight: number;
  maxScrollTop: number;
  clampedScrollTop: number;
  topSpacerPx: number;
  bottomSpacerPx: number;
  preloadStartIndex: number;
  preloadEndIndex: number;
}

export interface GridWindowInput {
  totalItems: number;
  configuredCols: number;
  /** Inner content width of the scroll container (excluding horizontal padding). */
  contentWidth: number;
  /** Inner content height of the scroll container (excluding vertical padding). */
  viewportHeight: number;
  scrollTop: number;
  scrollDirection: ScrollDirection;
  fallbackWindow?: number;
}

export interface ListWindowInput {
  totalItems: number;
  /** Inner content height of the scroll container (excluding vertical padding). */
  viewportHeight: number;
  scrollTop: number;
  scrollDirection: ScrollDirection;
  fallbackWindow?: number;
}

export interface WindowInvariantResult {
  valid: boolean;
  errors: string[];
}

/**
 * Single source of truth for effective grid/masonry column count based on
 * the scroll container's inner content width (never window viewport media queries).
 */
export function getEffectiveGridColumns(configuredCols: number, contentWidth: number): number {
  const clampedConfigured = Math.max(2, Math.min(6, Math.round(configuredCols) || 4));
  if (contentWidth > 0 && contentWidth < 688) return 2;
  if (contentWidth > 0 && contentWidth < 992) return Math.min(clampedConfigured, 3);
  return clampedConfigured;
}

/**
 * Computes exact integer card and row heights matching `.card` (box-sizing: border-box,
 * 1px border on all sides, 16:9 inner stage) so CSS row layout matches virtualizer math
 * with zero accumulated vertical drift across thousands of rows.
 */
export function computeGridRowMetrics(
  contentWidth: number,
  colCount: number
): { cardWidthPx: number; cardHeightPx: number; rowHeightPx: number } {
  const safeWidth = Math.max(280, contentWidth > 0 ? contentWidth : 928);
  const usableWidth = Math.max(240, safeWidth - (colCount - 1) * GRID_GAP_PX);
  const cardWidthPx = usableWidth / colCount;
  const innerStageWidth = Math.max(40, cardWidthPx - GRID_CARD_BORDER_PX * 2);
  const innerStageHeight = (innerStageWidth * 9) / 16;
  const cardHeightPx = Math.max(94, Math.round(innerStageHeight + GRID_CARD_BORDER_PX * 2));
  const rowHeightPx = cardHeightPx + GRID_GAP_PX;
  return { cardWidthPx, cardHeightPx, rowHeightPx };
}

/**
 * Computes a mathematically consistent virtual window for the grid layout.
 * Constant-height invariant for any rendered slice (when virtualized):
 *   topSpacerPx + ((endRow - startRow) * rowHeightPx - gapPx) + bottomSpacerPx === totalContentHeight
 */
export function computeGridWindow(input: GridWindowInput): VirtualWindow {
  const totalItems = Math.max(0, Math.floor(input.totalItems));
  const colCount = getEffectiveGridColumns(input.configuredCols, input.contentWidth);
  const fallbackWindow = input.fallbackWindow ?? INITIAL_FALLBACK_WINDOW;
  const { cardHeightPx, rowHeightPx } = computeGridRowMetrics(input.contentWidth, colCount);

  if (totalItems === 0) {
    return {
      startIndex: 0,
      endIndex: 0,
      startRow: 0,
      endRow: 0,
      totalRows: 0,
      colCount,
      rowHeightPx,
      cardHeightPx,
      gapPx: GRID_GAP_PX,
      totalContentHeight: 0,
      maxScrollTop: 0,
      clampedScrollTop: 0,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
      preloadStartIndex: 0,
      preloadEndIndex: 0,
    };
  }

  const totalRows = Math.ceil(totalItems / colCount);
  const totalContentHeight = Math.max(0, totalRows * rowHeightPx - GRID_GAP_PX);
  const viewportHeight = Math.max(0, input.viewportHeight);
  const maxScrollTop = Math.max(0, totalContentHeight - viewportHeight);
  const rawScrollTop = Number.isFinite(input.scrollTop) ? input.scrollTop : 0;
  const clampedScrollTop = Math.max(0, Math.min(rawScrollTop, maxScrollTop));

  if (viewportHeight <= 0 || totalItems <= fallbackWindow) {
    return {
      startIndex: 0,
      endIndex: totalItems,
      startRow: 0,
      endRow: totalRows,
      totalRows,
      colCount,
      rowHeightPx,
      cardHeightPx,
      gapPx: GRID_GAP_PX,
      totalContentHeight,
      maxScrollTop,
      clampedScrollTop,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
      preloadStartIndex: 0,
      preloadEndIndex: totalItems,
    };
  }

  // Bidirectional overscan keeps generous buffers above and below so reversing scroll
  // direction never collapses the trailing buffer and causes blank/missing rows.
  const baseOverscanRows = Math.max(3, Math.min(6, Math.ceil((viewportHeight * 0.9) / rowHeightPx)));
  const directionalBonusRows = 2;

  let topOverscanRows = baseOverscanRows;
  let bottomOverscanRows = baseOverscanRows;
  if (input.scrollDirection === 'up') {
    topOverscanRows = baseOverscanRows + directionalBonusRows;
  } else if (input.scrollDirection === 'down') {
    bottomOverscanRows = baseOverscanRows + directionalBonusRows;
  }

  const firstVisibleRow = Math.floor(clampedScrollTop / rowHeightPx);
  const lastVisibleRow = Math.ceil((clampedScrollTop + viewportHeight) / rowHeightPx);

  const startRow = Math.max(0, Math.min(totalRows - 1, firstVisibleRow - topOverscanRows));
  const endRow = Math.min(totalRows, Math.max(startRow + 1, lastVisibleRow + bottomOverscanRows));

  const preloadUpRows =
    input.scrollDirection === 'up' ? topOverscanRows : Math.max(2, Math.ceil(topOverscanRows / 2));
  const preloadDownRows =
    input.scrollDirection === 'down'
      ? bottomOverscanRows
      : Math.max(2, Math.ceil(bottomOverscanRows / 2));

  const preloadStartRow = Math.max(0, startRow - preloadUpRows);
  const preloadEndRow = Math.min(totalRows, endRow + preloadDownRows);

  const startIndex = startRow * colCount;
  const endIndex = Math.min(totalItems, endRow * colCount);
  const topSpacerPx = startRow * rowHeightPx;
  const bottomSpacerPx = Math.max(0, (totalRows - endRow) * rowHeightPx);

  return {
    startIndex,
    endIndex,
    startRow,
    endRow,
    totalRows,
    colCount,
    rowHeightPx,
    cardHeightPx,
    gapPx: GRID_GAP_PX,
    totalContentHeight,
    maxScrollTop,
    clampedScrollTop,
    topSpacerPx,
    bottomSpacerPx,
    preloadStartIndex: preloadStartRow * colCount,
    preloadEndIndex: Math.min(totalItems, preloadEndRow * colCount),
  };
}

/**
 * Computes a mathematically consistent virtual window for the list layout.
 * Constant-height invariant matches `.listRows` flex column (gap: 6px, row height: 58px).
 */
export function computeListWindow(input: ListWindowInput): VirtualWindow {
  const totalItems = Math.max(0, Math.floor(input.totalItems));
  const fallbackWindow = input.fallbackWindow ?? INITIAL_FALLBACK_WINDOW;

  if (totalItems === 0) {
    return {
      startIndex: 0,
      endIndex: 0,
      startRow: 0,
      endRow: 0,
      totalRows: 0,
      colCount: 1,
      rowHeightPx: LIST_ROW_STEP_PX,
      cardHeightPx: LIST_ROW_HEIGHT_PX,
      gapPx: LIST_GAP_PX,
      totalContentHeight: 0,
      maxScrollTop: 0,
      clampedScrollTop: 0,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
      preloadStartIndex: 0,
      preloadEndIndex: 0,
    };
  }

  const totalContentHeight = Math.max(0, totalItems * LIST_ROW_STEP_PX - LIST_GAP_PX);
  const viewportHeight = Math.max(0, input.viewportHeight);
  const maxScrollTop = Math.max(0, totalContentHeight - viewportHeight);
  const rawScrollTop = Number.isFinite(input.scrollTop) ? input.scrollTop : 0;
  const clampedScrollTop = Math.max(0, Math.min(rawScrollTop, maxScrollTop));

  if (viewportHeight <= 0 || totalItems <= fallbackWindow) {
    return {
      startIndex: 0,
      endIndex: totalItems,
      startRow: 0,
      endRow: totalItems,
      totalRows: totalItems,
      colCount: 1,
      rowHeightPx: LIST_ROW_STEP_PX,
      cardHeightPx: LIST_ROW_HEIGHT_PX,
      gapPx: LIST_GAP_PX,
      totalContentHeight,
      maxScrollTop,
      clampedScrollTop,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
      preloadStartIndex: 0,
      preloadEndIndex: totalItems,
    };
  }

  const baseOverscan = Math.max(6, Math.min(18, Math.ceil((viewportHeight * 1.2) / LIST_ROW_STEP_PX)));
  const directionalBonus = 6;

  let topOverscan = baseOverscan;
  let bottomOverscan = baseOverscan;
  if (input.scrollDirection === 'up') {
    topOverscan = baseOverscan + directionalBonus;
  } else if (input.scrollDirection === 'down') {
    bottomOverscan = baseOverscan + directionalBonus;
  }

  const firstVisible = Math.floor(clampedScrollTop / LIST_ROW_STEP_PX);
  const lastVisible = Math.ceil((clampedScrollTop + viewportHeight) / LIST_ROW_STEP_PX);

  const startIndex = Math.max(0, Math.min(totalItems - 1, firstVisible - topOverscan));
  const endIndex = Math.min(totalItems, Math.max(startIndex + 1, lastVisible + bottomOverscan));

  const preloadUp =
    input.scrollDirection === 'up' ? topOverscan : Math.max(4, Math.ceil(topOverscan / 2));
  const preloadDown =
    input.scrollDirection === 'down' ? bottomOverscan : Math.max(4, Math.ceil(bottomOverscan / 2));

  return {
    startIndex,
    endIndex,
    startRow: startIndex,
    endRow: endIndex,
    totalRows: totalItems,
    colCount: 1,
    rowHeightPx: LIST_ROW_STEP_PX,
    cardHeightPx: LIST_ROW_HEIGHT_PX,
    gapPx: LIST_GAP_PX,
    totalContentHeight,
    maxScrollTop,
    clampedScrollTop,
    topSpacerPx: startIndex * LIST_ROW_STEP_PX,
    bottomSpacerPx: Math.max(0, (totalItems - endIndex) * LIST_ROW_STEP_PX),
    preloadStartIndex: Math.max(0, startIndex - preloadUp),
    preloadEndIndex: Math.min(totalItems, endIndex + preloadDown),
  };
}

/**
 * Verifies mathematical invariants on any computed virtual window.
 */
export function validateVirtualWindowInvariants(
  win: VirtualWindow,
  totalItems: number
): WindowInvariantResult {
  const errors: string[] = [];

  if (!Number.isFinite(win.topSpacerPx) || !Number.isFinite(win.bottomSpacerPx)) {
    errors.push('Spacer heights must be finite numbers');
  }
  if (!Number.isFinite(win.totalContentHeight) || win.totalContentHeight < 0) {
    errors.push(`Invalid totalContentHeight: ${win.totalContentHeight}`);
  }
  if (win.colCount < 1) {
    errors.push(`Invalid colCount: ${win.colCount}`);
  }
  if (win.startRow < 0 || win.endRow < win.startRow || win.endRow > win.totalRows) {
    errors.push(`Invalid row range [${win.startRow}, ${win.endRow}) for totalRows=${win.totalRows}`);
  }
  if (win.startIndex < 0 || win.endIndex < win.startIndex || win.endIndex > totalItems) {
    errors.push(`Invalid item range [${win.startIndex}, ${win.endIndex}) for totalItems=${totalItems}`);
  }
  if (win.preloadStartIndex < 0 || win.preloadStartIndex > win.startIndex) {
    errors.push(`Invalid preloadStartIndex=${win.preloadStartIndex} > startIndex=${win.startIndex}`);
  }
  if (win.preloadEndIndex < win.endIndex || win.preloadEndIndex > totalItems) {
    errors.push(`Invalid preloadEndIndex=${win.preloadEndIndex} for endIndex=${win.endIndex}, totalItems=${totalItems}`);
  }
  if (win.topSpacerPx < 0 || win.bottomSpacerPx < 0) {
    errors.push(`Negative spacer height: top=${win.topSpacerPx}, bottom=${win.bottomSpacerPx}`);
  }
  if (win.clampedScrollTop < 0 || win.clampedScrollTop > win.maxScrollTop) {
    errors.push(`clampedScrollTop=${win.clampedScrollTop} outside [0, ${win.maxScrollTop}]`);
  }

  if (totalItems === 0) {
    if (win.totalRows !== 0 || win.endIndex !== 0 || win.totalContentHeight !== 0) {
      errors.push('Empty collection must produce zero rows, indices, and height');
    }
  } else {
    const expectedRows = Math.ceil(totalItems / win.colCount);
    if (win.totalRows !== expectedRows) {
      errors.push(`totalRows=${win.totalRows} does not match ceil(${totalItems}/${win.colCount})=${expectedRows}`);
    }
    if (win.endIndex <= win.startIndex) {
      errors.push('Non-empty collection must render at least one item');
    }
    const renderedRows = win.endRow - win.startRow;
    const renderedHeight = Math.max(0, renderedRows * win.rowHeightPx - win.gapPx);
    const reconstructedHeight = win.topSpacerPx + renderedHeight + win.bottomSpacerPx;
    if (Math.abs(reconstructedHeight - win.totalContentHeight) > 1) {
      errors.push(
        `Height drift: top(${win.topSpacerPx}) + rendered(${renderedHeight}) + bottom(${win.bottomSpacerPx}) = ${reconstructedHeight} !== total(${win.totalContentHeight})`
      );
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Counts duplicate IDs in a collection (empty array means all IDs are unique).
 */
export function findDuplicateIds(items: ReadonlyArray<{ id: string }>): string[] {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const item of items) {
    if (seen.has(item.id)) {
      duplicates.push(item.id);
    } else {
      seen.add(item.id);
    }
  }
  return duplicates;
}

/**
 * Reads the inner content-box dimensions of a scroll container, excluding CSS padding.
 * Guarantees ResizeObserver and scroll handlers always operate in the exact same coordinate space.
 */
export function measureInnerContentBox(el: HTMLElement): { width: number; height: number } {
  const style =
    typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
      ? window.getComputedStyle(el)
      : null;

  const padLeft = style ? parseFloat(style.paddingLeft) || 0 : 0;
  const padRight = style ? parseFloat(style.paddingRight) || 0 : 0;
  const padTop = style ? parseFloat(style.paddingTop) || 0 : 0;
  const padBottom = style ? parseFloat(style.paddingBottom) || 0 : 0;

  const rawW = el.clientWidth || 0;
  const rawH = el.clientHeight || 0;

  return {
    width: rawW > 0 ? Math.max(0, Math.round(rawW - padLeft - padRight)) : 0,
    height: rawH > 0 ? Math.max(0, Math.round(rawH - padTop - padBottom)) : 0,
  };
}
