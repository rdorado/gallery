import React from "react";
import { Filter, X, Sparkles, Sliders } from "lucide-react";
import { FilterState } from "../types";

interface FilterBarProps {
  filterState: FilterState;
  setFilterState: React.Dispatch<React.SetStateAction<FilterState>>;
  availableExtensions: string[];
  availableAspectRatios: string[];
  onResetFilters: () => void;
  onClose: () => void;
}

export const FilterBar: React.FC<FilterBarProps> = ({
  filterState,
  setFilterState,
  availableExtensions,
  availableAspectRatios,
  onResetFilters,
  onClose,
}) => {
  return (
    <div className="bg-slate-200/80 dark:bg-slate-900/90 border-b border-slate-300/60 dark:border-slate-800/80 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-300 animate-in slide-in-from-top-2">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400">
          <Filter className="w-3.5 h-3.5" />
          <span>Refine Gallery</span>
        </div>

        {/* Format Selector */}
        <div className="flex items-center gap-1.5">
          <span className="text-slate-500">Format:</span>
          <select
            value={filterState.selectedExtension}
            onChange={(e) =>
              setFilterState((prev) => ({ ...prev, selectedExtension: e.target.value }))
            }
            className="bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded px-2 py-1 text-xs"
          >
            <option value="ALL">All Formats</option>
            {availableExtensions.map((ext) => (
              <option key={ext} value={ext}>
                .{ext.toUpperCase()}
              </option>
            ))}
          </select>
        </div>

        {/* Aspect Ratio Filter */}
        <div className="flex items-center gap-1.5">
          <span className="text-slate-500">Aspect Ratio:</span>
          <select
            value={filterState.aspectRatioFilter}
            onChange={(e) =>
              setFilterState((prev) => ({ ...prev, aspectRatioFilter: e.target.value }))
            }
            className="bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded px-2 py-1 text-xs"
          >
            <option value="ALL">All Ratios</option>
            {availableAspectRatios.map((ar) => (
              <option key={ar} value={ar}>
                {ar}
              </option>
            ))}
          </select>
        </div>

        {/* Favorites Filter Toggle */}
        <label className="flex items-center gap-1.5 cursor-pointer bg-white dark:bg-slate-950 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-800">
          <input
            type="checkbox"
            checked={filterState.favoritesOnly}
            onChange={(e) =>
              setFilterState((prev) => ({ ...prev, favoritesOnly: e.target.checked }))
            }
            className="rounded text-indigo-600 focus:ring-indigo-500"
          />
          <span className="text-amber-500 font-medium">★ Favorites Only</span>
        </label>
      </div>

      <div className="flex items-center gap-2">
        <button
          onClick={onResetFilters}
          className="text-indigo-600 dark:text-indigo-400 hover:underline text-[11px] font-medium"
        >
          Reset All Filters
        </button>
        <button
          onClick={onClose}
          className="p-1 rounded hover:bg-slate-300 dark:hover:bg-slate-800 text-slate-500"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
