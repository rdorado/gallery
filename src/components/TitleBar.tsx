import React, { useRef } from "react";
import {
  FolderOpen,
  LayoutGrid,
  Grid3X3,
  List,
  Play,
  Search,
  Sun,
  Moon,
  X,
  Minus,
  Square,
  Sparkles,
  SlidersHorizontal
} from "lucide-react";
import { ViewMode } from "../types";

interface TitleBarProps {
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  onOpenLocalFolder: (files: FileList) => void;
  onSelectServerFolder: (folderPath: string) => void;
  currentFolder: string;
  darkMode: boolean;
  setDarkMode: (val: boolean) => void;
  onStartSlideshow: () => void;
  imageCount: number;
  toggleFilterPanel: () => void;
  showFilters: boolean;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  viewMode,
  setViewMode,
  searchQuery,
  setSearchQuery,
  onOpenLocalFolder,
  onSelectServerFolder,
  currentFolder,
  darkMode,
  setDarkMode,
  onStartSlideshow,
  imageCount,
  toggleFilterPanel,
  showFilters,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFolderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onOpenLocalFolder(e.target.files);
    }
  };

  return (
    <header className="flex flex-col border-b border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/90 backdrop-blur-md select-none sticky top-0 z-30 transition-colors">
      {/* VS Code Style Top Title Bar */}
      <div className="flex items-center justify-between pl-3 pr-0 h-9 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-200/90 dark:bg-[#1e1e1e] text-xs text-slate-700 dark:text-slate-300 relative select-none">
        {/* Left: VS Code Icon */}
        <div className="flex items-center gap-2 z-10">
          <div className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
            <Sparkles className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span className="hidden sm:inline-block font-semibold tracking-tight text-[11px] text-slate-700 dark:text-slate-200">
              Image Browser
            </span>
          </div>
        </div>

        {/* Center: App Name on Top */}
        <div className="absolute left-1/2 -translate-x-1/2 flex items-center gap-1.5 pointer-events-none text-xs font-medium text-slate-700 dark:text-slate-200 truncate max-w-[220px] sm:max-w-xs md:max-w-md">
          <span className="truncate font-medium">
            Remix Local Image Browser — {currentFolder || "All Images"}
          </span>
        </div>

        {/* Right: Theme Toggle & Top Right Window Controls */}
        <div className="flex items-center gap-2 h-full z-10">
          {/* Theme Toggle Button */}
          <button
            id="theme-toggle-btn"
            onClick={() => setDarkMode(!darkMode)}
            className="p-1.5 rounded hover:bg-slate-300/70 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
            title="Toggle Light / Dark Theme"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          {/* Top Right Window Controls (VS Code Style) */}
          <div className="flex items-center h-full ml-1 border-l border-slate-300/60 dark:border-slate-800/80">
            <button
              id="titlebar-min-btn"
              title="Minimize Window"
              className="h-full px-3 flex items-center justify-center text-slate-600 dark:text-slate-400 hover:bg-slate-300/80 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              id="titlebar-max-btn"
              title="Maximize Window"
              className="h-full px-3 flex items-center justify-center text-slate-600 dark:text-slate-400 hover:bg-slate-300/80 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 transition-colors"
            >
              <Square className="w-3 h-3" />
            </button>
            <button
              id="titlebar-close-btn"
              title="Close Application"
              className="h-full px-3.5 flex items-center justify-center text-slate-600 dark:text-slate-400 hover:bg-rose-600 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        {/* Left Group: Open Folder Buttons */}
        <div className="flex items-center gap-2">
          {/* Hidden File Input for Local Directory Picker */}
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFolderChange}
            // @ts-ignore - webkitdirectory is standard for folder picker in modern browsers
            webkitdirectory=""
            directory=""
            multiple
            className="hidden"
          />

          <button
            id="open-local-folder-btn"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-2 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-medium shadow-sm transition-all transform active:scale-95"
            title="Choose a folder from your local PC to browse"
          >
            <FolderOpen className="w-4 h-4" />
            <span>Open Local Folder</span>
          </button>
        </div>

        {/* Center Group: Search Bar */}
        <div className="flex-1 max-w-md mx-2 relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            id="image-search-input"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search images by name, tag, EXIF camera..."
            className="w-full pl-8 pr-8 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all placeholder:text-slate-400"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs"
            >
              ×
            </button>
          )}
        </div>

        {/* Right Group: View Modes & Filters */}
        <div className="flex items-center gap-1.5">
          <button
            id="filter-toggle-btn"
            onClick={toggleFilterPanel}
            className={`p-1.5 rounded-lg text-xs flex items-center gap-1 border transition-colors ${
              showFilters
                ? "bg-indigo-50 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700 text-indigo-600 dark:text-indigo-400"
                : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400"
            }`}
            title="Toggle Filter Options"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline font-medium text-[11px]">Filters</span>
          </button>

          {/* View switcher */}
          <div className="flex items-center bg-slate-200/80 dark:bg-slate-800/80 p-0.5 rounded-lg border border-slate-300/50 dark:border-slate-700/50">
            <button
              id="view-grid-btn"
              onClick={() => setViewMode("grid")}
              className={`p-1.5 rounded-md transition-all ${
                viewMode === "grid"
                  ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
              title="Grid View"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              id="view-masonry-btn"
              onClick={() => setViewMode("masonry")}
              className={`p-1.5 rounded-md transition-all ${
                viewMode === "masonry"
                  ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
              title="Masonry View"
            >
              <Grid3X3 className="w-3.5 h-3.5" />
            </button>
            <button
              id="view-list-btn"
              onClick={() => setViewMode("list")}
              className={`p-1.5 rounded-md transition-all ${
                viewMode === "list"
                  ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
              title="Detailed List View"
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            id="start-slideshow-btn"
            onClick={onStartSlideshow}
            disabled={imageCount === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-xs font-medium shadow-sm transition-all"
            title="Start Fullscreen Slideshow"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span className="hidden sm:inline">Slideshow</span>
          </button>
        </div>
      </div>
    </header>
  );
};
