import { createStore } from 'zustand/vanilla';
import type { SortOption, ThemeMode, ViewMode } from '../../shared/types/domain.js';
import type { PluginManifest, ProcessingGraph, VectorNode } from '../../shared/types/state.js';
import { getInitialTheme, toggleDocumentTheme } from '../services/themeService.js';

export interface GridOverlaySettings {
  size: boolean;
  name: boolean;
  folder: boolean;
  tags: boolean;
}

const DEFAULT_SIDEBAR_WIDTH = 256;
const DEFAULT_INSPECTOR_WIDTH = 320;
const SIDEBAR_WIDTH_KEY = 'gallery-sidebar-width';
const INSPECTOR_WIDTH_KEY = 'gallery-inspector-width';
const GRID_OVERLAY_KEY = 'gallery-grid-overlay-settings';

function readStoredNumber(key: string, fallback: number, min: number, max: number): number {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const num = Number(raw);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(min, Math.min(max, Math.round(num)));
  } catch {
    return fallback;
  }
}

function writeStoredNumber(key: string, value: number): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, String(value));
    }
  } catch {
    // Ignore storage access restrictions
  }
}

function createDefaultGridOverlaySettings(): GridOverlaySettings {
  return {
    size: false,
    name: false,
    folder: false,
    tags: false,
  };
}

function readStoredGridOverlaySettings(): GridOverlaySettings {
  const defaults = createDefaultGridOverlaySettings();
  try {
    if (typeof localStorage === 'undefined') return defaults;
    const raw = localStorage.getItem(GRID_OVERLAY_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GridOverlaySettings>;
    return {
      size: Boolean(parsed.size),
      name: Boolean(parsed.name),
      folder: Boolean(parsed.folder),
      tags: Boolean(parsed.tags),
    };
  } catch {
    return defaults;
  }
}

function writeStoredGridOverlaySettings(settings: GridOverlaySettings): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(GRID_OVERLAY_KEY, JSON.stringify(settings));
    }
  } catch {
    // Ignore storage access restrictions
  }
}

export interface UiState {
  layoutMode: ViewMode;
  sortOption: SortOption;
  searchQuery: string;
  tagFilters: string[];
  tagInputFilter: string;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  inspectorWidth: number;
  gridColumns: number;
  theme: ThemeMode;
  windowMaximized: boolean;
  isSettingsOpen: boolean;
  gridOverlaySettings: GridOverlaySettings;
  // Extensible architectural slots for multi-year desktop roadmap
  vectorTree: VectorNode[];
  processingGraphs: ProcessingGraph[];
  plugins: PluginManifest[];

  setLayoutMode: (mode: ViewMode) => void;
  setSortOption: (sort: SortOption) => void;
  setSearchQuery: (query: string) => void;
  setTagInputFilter: (query: string) => void;
  addTagFilter: (tag: string) => void;
  removeTagFilter: (tag: string) => void;
  clearTagFilters: () => void;
  toggleSidebar: () => void;
  setSidebarWidth: (width: number) => void;
  setInspectorWidth: (width: number) => void;
  setGridColumns: (cols: number) => void;
  toggleTheme: () => void;
  setWindowMaximized: (maximized: boolean) => void;
  toggleSettings: (open?: boolean) => void;
  setGridOverlaySetting: (key: keyof GridOverlaySettings, enabled: boolean) => void;
  resetUi: () => void;
}

const createInitialUiData = (fromStorage = true) => ({
  layoutMode: 'grid' as ViewMode,
  sortOption: 'name-asc' as SortOption,
  searchQuery: '',
  tagFilters: [] as string[],
  tagInputFilter: '',
  sidebarCollapsed: false,
  sidebarWidth: fromStorage
    ? readStoredNumber(SIDEBAR_WIDTH_KEY, DEFAULT_SIDEBAR_WIDTH, 180, 480)
    : DEFAULT_SIDEBAR_WIDTH,
  inspectorWidth: fromStorage
    ? readStoredNumber(INSPECTOR_WIDTH_KEY, DEFAULT_INSPECTOR_WIDTH, 240, 560)
    : DEFAULT_INSPECTOR_WIDTH,
  gridColumns: 4,
  theme: getInitialTheme(),
  windowMaximized: false,
  isSettingsOpen: false,
  gridOverlaySettings: fromStorage
    ? readStoredGridOverlaySettings()
    : createDefaultGridOverlaySettings(),
  vectorTree: [] as VectorNode[],
  processingGraphs: [] as ProcessingGraph[],
  plugins: [] as PluginManifest[],
});

export const uiStore = createStore<UiState>((set) => ({
  ...createInitialUiData(true),

  setLayoutMode: (layoutMode) => set({ layoutMode }),
  setSortOption: (sortOption) => set({ sortOption }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setTagInputFilter: (tagInputFilter) =>
    set({ tagInputFilter: tagInputFilter.toLowerCase().trim().replace(/^#/, '') }),

  addTagFilter: (tag) =>
    set((state) => {
      const normalized = tag.toLowerCase().trim().replace(/^#/, '');
      if (!normalized || state.tagFilters.includes(normalized)) {
        return { tagInputFilter: '' };
      }
      return {
        tagFilters: [...state.tagFilters, normalized],
        tagInputFilter: '',
      };
    }),

  removeTagFilter: (tag) =>
    set((state) => {
      const normalized = tag.toLowerCase().trim().replace(/^#/, '');
      return {
        tagFilters: state.tagFilters.filter((t) => t !== normalized),
      };
    }),

  clearTagFilters: () => set({ tagFilters: [], tagInputFilter: '' }),
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  setSidebarWidth: (width) => {
    const clamped = Math.max(180, Math.min(480, Math.round(width)));
    writeStoredNumber(SIDEBAR_WIDTH_KEY, clamped);
    set({ sidebarWidth: clamped });
  },
  setInspectorWidth: (width) => {
    const clamped = Math.max(240, Math.min(560, Math.round(width)));
    writeStoredNumber(INSPECTOR_WIDTH_KEY, clamped);
    set({ inspectorWidth: clamped });
  },
  setGridColumns: (gridColumns) =>
    set({ gridColumns: Math.max(2, Math.min(6, Math.round(gridColumns))) }),
  toggleTheme: () => {
    const next = toggleDocumentTheme();
    set({ theme: next });
  },
  setWindowMaximized: (windowMaximized) => set({ windowMaximized }),
  toggleSettings: (open) =>
    set((state) => ({ isSettingsOpen: open ?? !state.isSettingsOpen })),
  setGridOverlaySetting: (key, enabled) =>
    set((state) => {
      const next: GridOverlaySettings = {
        ...state.gridOverlaySettings,
        [key]: enabled,
      };
      writeStoredGridOverlaySettings(next);
      return { gridOverlaySettings: next };
    }),
  resetUi: () => set(createInitialUiData(false)),
}));
