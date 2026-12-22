import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../src/renderer/features/gallery/ImageGrid.js';
import type { ImageGrid } from '../src/renderer/features/gallery/ImageGrid.js';
import {
  GRID_GAP_PX,
  LIST_ROW_STEP_PX,
  computeGridRowMetrics,
  computeGridWindow,
  computeListWindow,
  findDuplicateIds,
  getEffectiveGridColumns,
  measureInnerContentBox,
  validateVirtualWindowInvariants,
} from '../src/renderer/features/gallery/gridVirtualizer.js';
import { platformBridge } from '../src/renderer/services/bridge.js';
import { selectFilteredImages } from '../src/renderer/services/imageSelector.js';
import { thumbnailMemoryCache } from '../src/renderer/services/thumbnailMemoryCache.js';
import { galleryStore } from '../src/renderer/stores/galleryStore.js';
import { inspectorStore } from '../src/renderer/stores/inspectorStore.js';
import { libraryStore } from '../src/renderer/stores/libraryStore.js';
import { uiStore } from '../src/renderer/stores/uiStore.js';
import type { ImageCardItem, PaginatedImagesResult } from '../src/shared/types/domain.js';

function makeImages(
  count: number,
  folderId = 'f-virt',
  folderName = 'VirtSet',
  status: ImageCardItem['thumbnailStatus'] = 'Ready'
): ImageCardItem[] {
  return Array.from({ length: count }, (_, i) => {
    const id = `${folderId}-img-${String(i).padStart(5, '0')}`;
    const key = `${folderId}-key-${String(i).padStart(5, '0')}`;
    return {
      id,
      name: `photo_${String(i).padStart(5, '0')}.jpg`,
      folderId,
      folderName,
      src: `/images/${folderName}/photo_${String(i).padStart(5, '0')}.jpg`,
      dimensions: i % 3 === 0 ? '3840×2160' : i % 3 === 1 ? '1920×1080' : '800×600',
      width: i % 3 === 0 ? 3840 : i % 3 === 1 ? 1920 : 800,
      height: i % 3 === 0 ? 2160 : i % 3 === 1 ? 1080 : 600,
      format: 'JPG',
      sizeBytes: 10000 + i,
      mtimeMs: 1700000000000 + i * 100,
      thumbnailStatus: status,
      thumbnailKey: status === 'Ready' ? key : undefined,
      thumbnailUrl: status === 'Ready' ? `/api/thumbnails/${key}` : undefined,
    };
  });
}

function getRenderedIds(grid: ImageGrid): string[] {
  return Array.from(grid.querySelectorAll('[data-image-card]')).map(
    (el) => el.getAttribute('data-image-id') || ''
  );
}

function getSpacerHeights(grid: ImageGrid): { top: number; bottom: number } {
  const spacers = Array.from(grid.querySelectorAll('[aria-hidden="true"]')) as HTMLElement[];
  const parsePx = (el?: HTMLElement) => {
    const match = (el?.getAttribute('style') || '').match(/height:\s*([0-9.]+)px/);
    return match ? Number(match[1]) : 0;
  };
  return {
    top: parsePx(spacers[0]),
    bottom: parsePx(spacers[spacers.length - 1]),
  };
}

function setGridViewport(
  grid: ImageGrid,
  opts: {
    width: number;
    height: number;
    scrollTop: number;
    direction?: 'up' | 'down' | 'idle';
  }
) {
  const internal = grid as unknown as {
    containerWidth: number;
    viewportHeight: number;
    viewportScrollTop: number;
    scrollDirection: 'up' | 'down' | 'idle';
    lastScrollTop: number;
  };
  internal.containerWidth = opts.width;
  internal.viewportHeight = opts.height;
  internal.viewportScrollTop = opts.scrollTop;
  internal.lastScrollTop = opts.scrollTop;
  if (opts.direction) {
    internal.scrollDirection = opts.direction;
  }
  grid.requestUpdate();
}

describe('Grid Virtualization, Scrolling, Overscan & Regression Suite (TEST A - L)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    thumbnailMemoryCache.clear();
    uiStore.getState().resetUi();
    libraryStore.getState().resetLibrary();
    galleryStore.getState().resetGalleries();
    inspectorStore.getState().resetInspector();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    thumbnailMemoryCache.clear();
    delete (window as unknown as { __GALLERY_GRID_DEBUG__?: boolean }).__GALLERY_GRID_DEBUG__;
  });

  it('TEST A: small collections (0, 1, 3, 10) render all items accurately with zero spacers and valid invariants', async () => {
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    for (const count of [0, 1, 3, 10]) {
      const items = makeImages(count);
      grid.allImages = items;
      setGridViewport(grid, { width: 1248, height: 720, scrollTop: 0, direction: 'idle' });
      await grid.updateComplete;

      const rendered = getRenderedIds(grid);
      expect(rendered).toEqual(items.map((i) => i.id));
      expect(findDuplicateIds(rendered.map((id) => ({ id })))).toEqual([]);
      expect(grid.querySelector('#current-item-count')?.textContent?.trim()).toBe(
        `Showing ${count} items`
      );

      if (count > 0) {
        const spacers = getSpacerHeights(grid);
        expect(spacers.top).toBe(0);
        expect(spacers.bottom).toBe(0);
      }

      const diag = grid.getGridDiagnostics();
      expect(diag.invariantsValid).toBe(true);
      expect(diag.invariantErrors).toEqual([]);
      expect(diag.duplicateIdCount).toBe(0);
    }
  });

  it('TEST B: partial final row with 5 columns (4, 5, 6, 11, 13 items) never creates fake items or omits tail items', async () => {
    uiStore.getState().setGridColumns(5);
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    for (const [count, expectedRows] of [
      [4, 1],
      [5, 1],
      [6, 2],
      [11, 3],
      [13, 3],
    ] as const) {
      const items = makeImages(count);
      grid.allImages = items;
      setGridViewport(grid, { width: 1248, height: 720, scrollTop: 0 });
      await grid.updateComplete;

      const gridContainer = grid.querySelector('[data-columns]');
      expect(gridContainer?.getAttribute('data-columns')).toBe('5');
      expect(getRenderedIds(grid)).toEqual(items.map((i) => i.id));

      const diag = grid.getGridDiagnostics();
      expect(diag.colCount).toBe(5);
      expect(diag.totalRows).toBe(expectedRows);
      expect(diag.invariantsValid).toBe(true);
    }

    // Large collection with partial final row (103 items / 5 cols = 21 rows, last row has 3 items)
    const largePartial = makeImages(103);
    grid.allImages = largePartial;
    setGridViewport(grid, { width: 1248, height: 720, scrollTop: 99999, direction: 'down' });
    await grid.updateComplete;

    const diag = grid.getGridDiagnostics();
    expect(diag.colCount).toBe(5);
    expect(diag.totalRows).toBe(21);
    expect(diag.endIndex).toBe(103);
    expect(diag.bottomSpacerPx).toBe(0);
    expect(diag.invariantsValid).toBe(true);
    const ids = getRenderedIds(grid);
    expect(ids).toContain(largePartial[102].id);
    expect(ids).toHaveLength(diag.endIndex - diag.startIndex);
  });

  it('TEST C: large collections (100, 500, 1000, 10000) maintain constant total height and valid window invariants across positions', () => {
    for (const totalItems of [100, 500, 1000, 10000]) {
      const base = computeGridWindow({
        totalItems,
        configuredCols: 4,
        contentWidth: 1248,
        viewportHeight: 720,
        scrollTop: 0,
        scrollDirection: 'idle',
      });
      expect(validateVirtualWindowInvariants(base, totalItems)).toEqual({
        valid: true,
        errors: [],
      });

      const fractions = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1];
      for (const f of fractions) {
        for (const scrollDirection of ['up', 'down', 'idle'] as const) {
          const win = computeGridWindow({
            totalItems,
            configuredCols: 4,
            contentWidth: 1248,
            viewportHeight: 720,
            scrollTop: Math.round(base.maxScrollTop * f),
            scrollDirection,
          });
          expect(win.totalContentHeight).toBe(base.totalContentHeight);
          expect(win.totalRows).toBe(Math.ceil(totalItems / 4));
          const check = validateVirtualWindowInvariants(win, totalItems);
          expect(check).toEqual({ valid: true, errors: [] });
        }
      }
    }
  });

  it('TEST D: reverse scrolling from bottom to top restores previously loaded thumbnails with zero placeholders', async () => {
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    const items = makeImages(320);
    grid.allImages = items;
    setGridViewport(grid, { width: 1248, height: 720, scrollTop: 0, direction: 'idle' });
    await grid.updateComplete;

    // Mark top viewport images loaded
    const initialImgs = Array.from(
      grid.querySelectorAll('[data-image-card] img')
    ) as HTMLImageElement[];
    expect(initialImgs.length).toBeGreaterThan(0);
    for (const imgEl of initialImgs) {
      imgEl.dispatchEvent(new Event('load'));
    }

    const baseWin = computeGridWindow({
      totalItems: 320,
      configuredCols: 4,
      contentWidth: 1248,
      viewportHeight: 720,
      scrollTop: 0,
      scrollDirection: 'idle',
    });

    // Step down all the way to the bottom
    for (let y = 0; y <= baseWin.maxScrollTop; y += 600) {
      setGridViewport(grid, { width: 1248, height: 720, scrollTop: y, direction: 'down' });
      await grid.updateComplete;
      expect(grid.getGridDiagnostics().invariantsValid).toBe(true);
    }

    // Confirm last image is present at bottom
    setGridViewport(grid, {
      width: 1248,
      height: 720,
      scrollTop: baseWin.maxScrollTop,
      direction: 'down',
    });
    await grid.updateComplete;
    expect(getRenderedIds(grid)).toContain(items[319].id);

    // Step back up all the way to the top
    for (let y = baseWin.maxScrollTop; y >= 0; y -= 600) {
      setGridViewport(grid, { width: 1248, height: 720, scrollTop: y, direction: 'up' });
      await grid.updateComplete;
      const diag = grid.getGridDiagnostics();
      expect(diag.invariantsValid).toBe(true);
      expect(diag.renderedCount).toBeGreaterThan(0);
    }

    setGridViewport(grid, { width: 1248, height: 720, scrollTop: 0, direction: 'up' });
    await grid.updateComplete;
    expect(getRenderedIds(grid)).toContain(items[0].id);
    expect(grid.querySelectorAll('[data-thumb-status]').length).toBe(0);
    expect(grid.querySelector(`#image-card-${items[0].id} img`)?.getAttribute('decoding')).toBe(
      'sync'
    );
  });

  it('TEST E: rapid scroll direction changes keep trailing overscan intact and never leave blank gaps', async () => {
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    const items = makeImages(600);
    grid.allImages = items;
    const { rowHeightPx } = computeGridRowMetrics(1248, 4);
    const midScroll = rowHeightPx * 60;

    // Oscillate up/down rapidly around middle of collection
    const steps: Array<{ top: number; dir: 'up' | 'down' }> = [
      { top: midScroll, dir: 'down' },
      { top: midScroll - 24, dir: 'up' },
      { top: midScroll + 18, dir: 'down' },
      { top: midScroll - 120, dir: 'up' },
      { top: midScroll + 90, dir: 'down' },
      { top: midScroll - 3, dir: 'up' },
    ];

    const firstVisibleRow = Math.floor(midScroll / rowHeightPx);
    const lastVisibleRow = Math.ceil((midScroll + 720) / rowHeightPx);

    for (const step of steps) {
      setGridViewport(grid, {
        width: 1248,
        height: 720,
        scrollTop: step.top,
        direction: step.dir,
      });
      await grid.updateComplete;

      const diag = grid.getGridDiagnostics();
      expect(diag.invariantsValid).toBe(true);
      // Visible viewport rows must ALWAYS remain rendered with extra rows above and below
      expect(diag.startIndex).toBeLessThanOrEqual((firstVisibleRow - 2) * 4);
      expect(diag.endIndex).toBeGreaterThanOrEqual((lastVisibleRow + 2) * 4);
    }
  });

  it('TEST F: scrolling to bottom and reversing upward never drops bottom items or creates fake rows', async () => {
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    const items = makeImages(251); // 63 rows at 4 cols, last row has 3 items
    grid.allImages = items;

    const winBottom = computeGridWindow({
      totalItems: 251,
      configuredCols: 4,
      contentWidth: 1248,
      viewportHeight: 720,
      scrollTop: 999999,
      scrollDirection: 'down',
    });
    expect(winBottom.totalRows).toBe(63);
    expect(winBottom.endIndex).toBe(251);
    expect(winBottom.bottomSpacerPx).toBe(0);

    // Jump straight to bottom
    setGridViewport(grid, {
      width: 1248,
      height: 720,
      scrollTop: winBottom.maxScrollTop,
      direction: 'down',
    });
    await grid.updateComplete;
    expect(getRenderedIds(grid)).toContain(items[250].id);
    expect(getSpacerHeights(grid).bottom).toBe(0);

    // Scroll slightly upward from bottom — bottom rows remain within bidirectional overscan
    setGridViewport(grid, {
      width: 1248,
      height: 720,
      scrollTop: Math.max(0, winBottom.maxScrollTop - 250),
      direction: 'up',
    });
    await grid.updateComplete;
    expect(getRenderedIds(grid)).toContain(items[250].id);
    expect(grid.getGridDiagnostics().invariantsValid).toBe(true);
  });

  it('TEST G: window and container resizing updates effective columns strictly from contentWidth without padding oscillation', async () => {
    uiStore.getState().setGridColumns(5);
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    const items = makeImages(300);
    grid.allImages = items;

    // Simulate resize across all breakpoints (narrow -> medium -> wide -> narrow)
    for (const [width, expectedCols] of [
      [500, 2],
      [687, 2],
      [688, 3],
      [991, 3],
      [992, 5],
      [1400, 5],
      [620, 2],
    ] as const) {
      expect(getEffectiveGridColumns(5, width)).toBe(expectedCols);
      setGridViewport(grid, { width, height: 720, scrollTop: 1200, direction: 'down' });
      await grid.updateComplete;

      const gridEl = grid.querySelector('[data-columns]');
      expect(gridEl?.getAttribute('data-columns')).toBe(String(expectedCols));
      const diag = grid.getGridDiagnostics();
      expect(diag.colCount).toBe(expectedCols);
      expect(diag.totalRows).toBe(Math.ceil(300 / expectedCols));
      expect(diag.invariantsValid).toBe(true);
      expect(diag.renderedCount).toBeGreaterThan(0);
    }

    // Verify measureInnerContentBox excludes padding symmetrically
    const mockEl = { clientWidth: 1000, clientHeight: 600 } as HTMLElement;
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      paddingLeft: '16px',
      paddingRight: '16px',
      paddingTop: '16px',
      paddingBottom: '16px',
    } as CSSStyleDeclaration);
    expect(measureInnerContentBox(mockEl)).toEqual({ width: 968, height: 568 });
  });

  it('TEST H: async pagination prevents empty-page loops, keeps dimensions sort parity, and adjusts offset on delete', async () => {
    // Empty page claiming hasMore: true must terminate cleanly (no infinite loop)
    vi.spyOn(platformBridge, 'queryImages').mockResolvedValueOnce({
      items: [],
      totalCount: 5,
      totalSizeBytes: 0,
      offset: 0,
      limit: 120,
      hasMore: true,
    });
    const res = await libraryStore.getState().loadImagesPage(
      { activeView: 'all', offset: 0, limit: 120 },
      true
    );
    expect(res?.hasMore).toBe(false);
    expect(libraryStore.getState().hasMore).toBe(false);

    // Dimensions sort matches SQLite pixel-area DESC ordering
    const dimItems = makeImages(6);
    const sorted = selectFilteredImages({
      allImages: dimItems,
      activeView: 'all',
      selectedFolderId: null,
      selectedFolderName: null,
      selectedSubfolderName: null,
      selectedGalleryId: null,
      selectedGalleryName: null,
      galleryRelations: [],
      tagRelations: [],
      searchQuery: '',
      tagFilters: [],
      tagInputFilter: '',
      sortOption: 'dimensions',
    });
    expect(sorted.map((i) => i.width! * i.height!)).toEqual([
      3840 * 2160,
      3840 * 2160,
      1920 * 1080,
      1920 * 1080,
      800 * 600,
      800 * 600,
    ]);

    // Deleting a loaded row via sync event decrements nextOffset so pagination doesn't skip items
    let syncCallback: ((e: { type: 'file-deleted'; imageId: string }) => void) | null = null;
    vi.spyOn(platformBridge, 'onSyncEvent').mockImplementation((cb) => {
      syncCallback = cb as (e: { type: 'file-deleted'; imageId: string }) => void;
      return () => {};
    });

    const page1 = makeImages(10, 'f-page', 'PageSet');
    vi.spyOn(platformBridge, 'queryImages').mockResolvedValueOnce({
      items: page1,
      totalCount: 20,
      totalSizeBytes: 100000,
      offset: 0,
      limit: 120,
      hasMore: true,
    } as PaginatedImagesResult);

    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await new Promise((r) => setTimeout(r, 20));
    await grid.updateComplete;

    expect(grid.getGridDiagnostics().nextOffset).toBe(10);
    syncCallback?.({ type: 'file-deleted', imageId: page1[0].id });
    expect(grid.getGridDiagnostics().nextOffset).toBe(9);
  });

  it('TEST I: virtualization mount/unmount lifecycle keeps stable keyed identities with zero duplicate cards', async () => {
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    const items = makeImages(400);
    grid.allImages = items;
    setGridViewport(grid, { width: 1248, height: 720, scrollTop: 0, direction: 'down' });
    await grid.updateComplete;

    const topSet = new Set(getRenderedIds(grid));
    expect(topSet.has(items[0].id)).toBe(true);
    expect(topSet.has(items[399].id)).toBe(false);

    // Jump to far bottom — top unmounts, bottom mounts
    setGridViewport(grid, { width: 1248, height: 720, scrollTop: 20000, direction: 'down' });
    await grid.updateComplete;
    const bottomIds = getRenderedIds(grid);
    expect(bottomIds).not.toContain(items[0].id);
    expect(bottomIds).toContain(items[399].id);
    expect(findDuplicateIds(bottomIds.map((id) => ({ id })))).toEqual([]);

    // Jump back to top — exact original items remount with identical IDs
    setGridViewport(grid, { width: 1248, height: 720, scrollTop: 0, direction: 'up' });
    await grid.updateComplete;
    const remountedIds = getRenderedIds(grid);
    expect(remountedIds).toContain(items[0].id);
    expect(findDuplicateIds(remountedIds.map((id) => ({ id })))).toEqual([]);
  });

  it('TEST J: folder switching resets scroll position, clears transient thumbnail errors, and replaces displayed items cleanly', async () => {
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    const folderA = makeImages(200, 'f-a', 'Alpha');
    grid.allImages = folderA;
    setGridViewport(grid, { width: 1248, height: 720, scrollTop: 5000, direction: 'down' });
    await grid.updateComplete;

    const internal = grid as unknown as { failedThumbnailIds: Set<string> };
    internal.failedThumbnailIds.add(folderA[0].id);

    const folderB = makeImages(15, 'f-b', 'Beta');
    window.dispatchEvent(
      new CustomEvent('folder-selected', {
        detail: {
          activeView: 'folder',
          folderId: 'f-b',
          folderName: 'Beta',
          images: folderB,
        },
      })
    );
    await grid.updateComplete;

    const diag = grid.getGridDiagnostics();
    expect(diag.scrollTop).toBe(0);
    expect(diag.scrollDirection).toBe('idle');
    expect(internal.failedThumbnailIds.size).toBe(0);
    expect(getRenderedIds(grid).every((id) => id.startsWith('f-b-'))).toBe(true);
    expect(diag.invariantsValid).toBe(true);
  });

  it('TEST K: overscan boundaries preserve generous bidirectional buffer and cap preload candidates', () => {
    const total = 1000;
    const downWin = computeGridWindow({
      totalItems: total,
      configuredCols: 4,
      contentWidth: 1248,
      viewportHeight: 720,
      scrollTop: 9300,
      scrollDirection: 'down',
    });
    const upWin = computeGridWindow({
      totalItems: total,
      configuredCols: 4,
      contentWidth: 1248,
      viewportHeight: 720,
      scrollTop: 9300,
      scrollDirection: 'up',
    });
    expect(upWin.startIndex).toBeLessThan(downWin.startIndex);
    expect(upWin.preloadStartIndex).toBeLessThan(downWin.preloadStartIndex);
    expect(downWin.endIndex).toBeGreaterThan(upWin.endIndex);
    expect(downWin.preloadEndIndex).toBeGreaterThan(upWin.preloadEndIndex);

    // Ensure gapless list spacer math holds identically
    const listWin = computeListWindow({
      totalItems: 500,
      viewportHeight: 640,
      scrollTop: LIST_ROW_STEP_PX * 100,
      scrollDirection: 'up',
    });
    expect(validateVirtualWindowInvariants(listWin, 500)).toEqual({ valid: true, errors: [] });
  });

  it('TEST L: 10,000-item DOM count stays tightly bounded with zero drift between spacer math and total height', async () => {
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    const items = makeImages(10000);
    grid.allImages = items;

    const { rowHeightPx } = computeGridRowMetrics(1248, 4);
    const totalRows = Math.ceil(10000 / 4);
    const expectedTotalHeight = totalRows * rowHeightPx - GRID_GAP_PX;

    for (const scrollTop of [0, 12000, 150000, expectedTotalHeight]) {
      setGridViewport(grid, { width: 1248, height: 720, scrollTop, direction: 'down' });
      await grid.updateComplete;

      const diag = grid.getGridDiagnostics();
      expect(diag.totalRows).toBe(2500);
      expect(diag.totalContentHeight).toBe(expectedTotalHeight);
      expect(diag.renderedCount).toBeGreaterThan(0);
      expect(diag.renderedCount).toBeLessThanOrEqual(80);
      expect(diag.invariantsValid).toBe(true);
    }
  });

  it('UI Scroll Integration: handles scroll events, wheel, PageDown/PageUp, Home/End, resize, and live thumbnail updates', async () => {
    const grid = document.createElement('image-grid') as ImageGrid;
    document.body.appendChild(grid);
    await grid.updateComplete;

    const items = makeImages(400, 'f-ui', 'UiScroll', 'Missing');
    grid.allImages = items;
    setGridViewport(grid, { width: 1248, height: 720, scrollTop: 0, direction: 'idle' });
    await grid.updateComplete;

    const scrollArea = grid.querySelector('#gallery-scroll-area') as HTMLElement;
    expect(scrollArea).not.toBeNull();
    vi.spyOn(scrollArea, 'clientHeight', 'get').mockReturnValue(752); // 720 + 32 padding
    vi.spyOn(scrollArea, 'clientWidth', 'get').mockReturnValue(1280); // 1248 + 32 padding
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      paddingLeft: '16px',
      paddingRight: '16px',
      paddingTop: '16px',
      paddingBottom: '16px',
    } as CSSStyleDeclaration);

    const internal = grid as unknown as { syncScrollMetrics: () => void };
    const maxScroll = grid.getGridDiagnostics().maxScrollTop;

    // Simulate wheel down, PageDown, End, PageUp, Home, rapid reversal
    const sequence = [120, 240, 960, 1680, maxScroll, maxScroll - 720, 480, 0, 1440, 360];
    for (const y of sequence) {
      Object.defineProperty(scrollArea, 'scrollTop', { value: y, configurable: true, writable: true });
      internal.syncScrollMetrics();
      await grid.updateComplete;

      const diag = grid.getGridDiagnostics();
      // Content box stays exact 1248x720 (no 32px oscillation!)
      expect(diag.viewportWidth).toBe(1248);
      expect(diag.viewportHeight).toBe(720);
      expect(diag.invariantsValid).toBe(true);
      expect(diag.renderedCount).toBeGreaterThan(0);
    }

    // Simulate live thumbnail completion during scroll
    libraryStore.getState().applyThumbnailBatchUpdates([
      {
        imageId: items[0].id,
        status: 'Ready',
        thumbnailUrl: `/api/thumbnails/live-0`,
        thumbnailKey: 'live-0',
      },
    ]);
    await grid.updateComplete;
    setGridViewport(grid, { width: 1248, height: 720, scrollTop: 0, direction: 'up' });
    await grid.updateComplete;
    expect(grid.querySelector(`#image-card-${items[0].id} img`)?.getAttribute('src')).toBe(
      '/api/thumbnails/live-0'
    );

    // List layout constant-height integration check
    uiStore.getState().setLayoutMode('list');
    await grid.updateComplete;
    expect(grid.getGridDiagnostics().invariantsValid).toBe(true);
    expect(grid.querySelectorAll('[data-image-card]').length).toBeGreaterThan(0);
  });
});
