import { createStore } from 'zustand/vanilla';

export interface SelectionState {
  selectedIds: string[];
  anchorId: string | null;

  selectOnly: (id: string) => void;
  toggle: (id: string) => void;
  selectRange: (targetId: string, orderedIds: string[], additive?: boolean) => void;
  selectAll: (orderedIds: string[]) => void;
  clear: () => void;
  pruneMissing: (validIds: Iterable<string>) => void;
  removeIds: (idsToRemove: Iterable<string>) => void;
  isSelected: (id: string) => boolean;
}

export const selectionStore = createStore<SelectionState>((set, get) => ({
  selectedIds: [],
  anchorId: null,

  selectOnly: (id) => {
    set({
      selectedIds: id ? [id] : [],
      anchorId: id || null,
    });
  },

  toggle: (id) => {
    if (!id) return;
    set((state) => {
      const exists = state.selectedIds.includes(id);
      const nextIds = exists
        ? state.selectedIds.filter((item) => item !== id)
        : [...state.selectedIds, id];
      return {
        selectedIds: nextIds,
        anchorId: id,
      };
    });
  },

  selectRange: (targetId, orderedIds, additive = false) => {
    if (!targetId || orderedIds.length === 0) return;
    const state = get();
    const anchor = state.anchorId && orderedIds.includes(state.anchorId)
      ? state.anchorId
      : state.selectedIds.find((id) => orderedIds.includes(id)) ?? targetId;

    const startIdx = orderedIds.indexOf(anchor);
    const endIdx = orderedIds.indexOf(targetId);

    if (startIdx === -1 || endIdx === -1) {
      set({ selectedIds: [targetId], anchorId: targetId });
      return;
    }

    const from = Math.min(startIdx, endIdx);
    const to = Math.max(startIdx, endIdx);
    const rangeIds = orderedIds.slice(from, to + 1);

    if (additive) {
      const merged = Array.from(new Set([...state.selectedIds, ...rangeIds]));
      set({ selectedIds: merged, anchorId: anchor });
    } else {
      set({ selectedIds: rangeIds, anchorId: anchor });
    }
  },

  selectAll: (orderedIds) => {
    const unique = Array.from(new Set(orderedIds.filter(Boolean)));
    set((state) => ({
      selectedIds: unique,
      anchorId: state.anchorId && unique.includes(state.anchorId)
        ? state.anchorId
        : (unique[0] ?? null),
    }));
  },

  clear: () => {
    set({ selectedIds: [], anchorId: null });
  },

  pruneMissing: (validIds) => {
    const validSet = validIds instanceof Set ? validIds : new Set(validIds);
    set((state) => {
      const nextIds = state.selectedIds.filter((id) => validSet.has(id));
      const nextAnchor = state.anchorId && validSet.has(state.anchorId) ? state.anchorId : (nextIds[0] ?? null);
      if (nextIds.length === state.selectedIds.length && nextAnchor === state.anchorId) {
        return state;
      }
      return { selectedIds: nextIds, anchorId: nextAnchor };
    });
  },

  removeIds: (idsToRemove) => {
    const removeSet = idsToRemove instanceof Set ? idsToRemove : new Set(idsToRemove);
    if (removeSet.size === 0) return;
    set((state) => {
      const nextIds = state.selectedIds.filter((id) => !removeSet.has(id));
      const nextAnchor = state.anchorId && !removeSet.has(state.anchorId)
        ? state.anchorId
        : (nextIds[0] ?? null);
      if (nextIds.length === state.selectedIds.length && nextAnchor === state.anchorId) {
        return state;
      }
      return { selectedIds: nextIds, anchorId: nextAnchor };
    });
  },

  isSelected: (id) => get().selectedIds.includes(id),
}));
