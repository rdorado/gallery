import React from "react";
import {
  ArrowUpDown,
  HardDrive,
  Image as ImageIcon,
  Sliders,
  Grid,
  Filter
} from "lucide-react";
import { SortField, SortOrder } from "../types";

interface StatusBarProps {
  totalCount: number;
  filteredCount: number;
  totalSizeFormatted: string;
  gridSize: number;
  setGridSize: (val: number) => void;
  sortField: SortField;
  setSortField: (field: SortField) => void;
  sortOrder: SortOrder;
  setSortOrder: (order: SortOrder) => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  totalCount,
  filteredCount,
  totalSizeFormatted,
  gridSize,
  setGridSize,
  sortField,
  setSortField,
  sortOrder,
  setSortOrder,
}) => {
  return (
    <footer className="px-3 py-1.5 border-t border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/90 text-[11px] text-slate-600 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2 select-none z-20">
      {/* Left Item Stats */}
      <div className="flex items-center gap-3 font-mono">
        <div className="flex items-center gap-1.5">
          <ImageIcon className="w-3 h-3 text-indigo-500" />
          <span>
            {filteredCount === totalCount ? (
              <span>{totalCount} items</span>
            ) : (
              <span>
                {filteredCount} of {totalCount} items
              </span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <HardDrive className="w-3 h-3 text-amber-500" />
          <span>{totalSizeFormatted}</span>
        </div>
      </div>

      {/* Right Controls: Sort & Grid Thumbnail Slider */}
      <div className="flex items-center gap-4">
        {/* Sort Controls */}
        <div className="flex items-center gap-1.5">
          <ArrowUpDown className="w-3 h-3 text-slate-400" />
          <span>Sort:</span>
          <select
            value={sortField}
            onChange={(e) => setSortField(e.target.value as SortField)}
            className="bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded px-1.5 py-0.5 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none"
          >
            <option value="name">Filename</option>
            <option value="size">File Size</option>
            <option value="date">Date Modified</option>
            <option value="dimensions">Dimensions</option>
            <option value="extension">Format</option>
          </select>

          <button
            onClick={() => setSortOrder(sortOrder === "asc" ? "desc" : "asc")}
            className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-800 hover:bg-slate-200 dark:hover:bg-slate-800 font-mono text-[10px]"
            title="Toggle Ascending / Descending"
          >
            {sortOrder.toUpperCase()}
          </button>
        </div>

        {/* Thumbnail Size Slider */}
        <div className="flex items-center gap-1.5">
          <Grid className="w-3 h-3 text-slate-400" />
          <span>Size:</span>
          <input
            type="range"
            min={1}
            max={4}
            step={1}
            value={gridSize}
            onChange={(e) => setGridSize(Number(e.target.value))}
            className="w-16 h-1 bg-slate-300 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
            title="Adjust Thumbnail Size"
          />
        </div>
      </div>
    </footer>
  );
};
