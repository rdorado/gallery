import { createStore } from 'zustand/vanilla';
import type { SortOption, ThemeMode, ViewMode } from '../../shared/types/domain.js';
import type { PluginManifest, ProcessingGraph, VectorNode } from '../../shared/types/state.js';
import { getInitialTheme, toggleDocumentTheme } from '../services/themeService.js';

export interface UiState {
  layoutMode: ViewMode;
  sortOption: SortOption;
  searchQuery: string;
  formatFilter: string;
  tagFilters: string[];
  tagInputFilter: string;
  filterPanelOpen: boolean;
  sidebarCollapsed: boolean;
  gridColumns: number;
  theme: ThemeMode;
  windowMaximized: boolean;
  // Extensible architectural slots for multi-year desktop roadmap
  vectorTree: VectorNode[];
  processingGraphs: ProcessingGraph[];
  plugins: PluginManifest[];

  setLayoutMode: (mode: ViewMode) => void;
  setSortOption: (sort: SortOption) => void;
  setSearchQuery: (query: string) => void;
  setFormatFilter: (format: string) => void;
  setTagInputFilter: (query: string) => void;
  addTagFilter: (tag: string) => void;
  removeTagFilter: (tag: string) => void;
  clearTagFilters: () => void;
  toggleFilterPanel: () => void;
  toggleSidebar: () => void;
  setGridColumns: (cols: number) => void;
  toggleTheme: () => void;
  setWindowMaximized: (maximized: boolean) => void;
  resetUi: () => void;
}

const createInitialUiData = () => ({
  layoutMode: 'grid' as ViewMode,
  sortOption: 'name-asc' as SortOption,
  searchQuery: '',
  formatFilter: 'ALL',
  tagFilters: [] as string[],
  tagInputFilter: '',
  filterPanelOpen: true,
  sidebarCollapsed: false,
  gridColumns: 4,
  theme: getInitialTheme(),
  windowMaximized: false,
  vectorTree: [] as VectorNode[],
  processingGraphs: [] as ProcessingGraph[],
  plugins: [] as PluginManifest[],
});

export const uiStore = createStore<UiState>((set) => ({
  ...createInitialUiData(),

  setLayoutMode: (layoutMode) => set({ layoutMode }),
  setSortOption: (sortOption) => set({ sortOption }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setFormatFilter: (formatFilter) => set({ formatFilter: formatFilter.toUpperCase() }),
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
  toggleFilterPanel: () => set((state) => ({ filterPanelOpen: !state.filterPanelOpen })),
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  setGridColumns: (gridColumns) =>
    set({ gridColumns: Math.max(2, Math.min(6, Math.round(gridColumns))) }),
  toggleTheme: () => {
    const next = toggleDocumentTheme();
    set({ theme: next });
  },
  setWindowMaximized: (windowMaximized) => set({ windowMaximized }),
  resetUi: () => set(createInitialUiData()),
}));
