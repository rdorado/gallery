import React, { useState } from "react";
import {
  CheckSquare,
  Square,
  Play,
  X,
  Layers,
  Library,
  Trash2,
  ChevronDown
} from "lucide-react";
import { Gallery } from "../types";

interface BatchToolBarProps {
  selectedCount: number;
  selectedImageIds?: string[];
  totalCount: number;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onBatchFavorite?: () => void;
  onBatchSlideshow: () => void;
  onExportFileList?: () => void;
  galleries?: Gallery[];
  selectedGalleryId?: string | null;
  onAddImagesToGallery?: (galleryId: string, imageIds: string[]) => void;
  onRemoveImagesFromGallery?: (galleryId: string, imageIds: string[]) => void;
}

export const BatchToolBar: React.FC<BatchToolBarProps> = ({
  selectedCount,
  selectedImageIds = [],
  totalCount,
  onSelectAll,
  onDeselectAll,
  onBatchSlideshow,
  galleries = [],
  selectedGalleryId = null,
  onAddImagesToGallery,
  onRemoveImagesFromGallery,
}) => {
  const [isGalleryDropdownOpen, setIsGalleryDropdownOpen] = useState(false);

  if (selectedCount === 0) return null;

  const currentGallery = selectedGalleryId
    ? galleries.find((g) => g.id === selectedGalleryId)
    : null;

  return (
    <div className="fixed bottom-10 left-1/2 -translate-x-1/2 bg-slate-900/95 dark:bg-slate-950/95 border border-slate-800 text-white px-4 py-2.5 rounded-2xl shadow-2xl backdrop-blur-md z-40 flex items-center gap-4 text-xs select-none animate-in fade-in slide-in-from-bottom-4">
      <div className="flex items-center gap-2 pr-2 border-r border-slate-800">
        <Layers className="w-4 h-4 text-indigo-400" />
        <span className="font-semibold text-slate-200 font-mono">
          {selectedCount} selected
        </span>
      </div>

      <div className="flex items-center gap-2">
        {selectedCount < totalCount ? (
          <button
            onClick={onSelectAll}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
          >
            <CheckSquare className="w-3.5 h-3.5 text-indigo-400" />
            <span>Select All</span>
          </button>
        ) : (
          <button
            onClick={onDeselectAll}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
          >
            <Square className="w-3.5 h-3.5 text-slate-400" />
            <span>Deselect</span>
          </button>
        )}

        {/* Add to Gallery Popover Dropdown */}
        {galleries.length > 0 && onAddImagesToGallery && (
          <div className="relative">
            <button
              onClick={() => setIsGalleryDropdownOpen(!isGalleryDropdownOpen)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition-colors"
            >
              <Library className="w-3.5 h-3.5" />
              <span>Add to Gallery</span>
              <ChevronDown className="w-3 h-3 opacity-80" />
            </button>

            {isGalleryDropdownOpen && (
              <div className="absolute bottom-full mb-2 left-0 w-48 bg-slate-900 border border-slate-700 rounded-xl shadow-xl p-1.5 z-50 text-xs">
                <div className="text-[10px] uppercase font-bold text-slate-400 px-2 py-1 border-b border-slate-800">
                  Select Gallery
                </div>
                <div className="max-h-40 overflow-y-auto space-y-0.5 mt-1">
                  {galleries.map((gal) => (
                    <button
                      key={gal.id}
                      onClick={() => {
                        onAddImagesToGallery(gal.id, selectedImageIds);
                        setIsGalleryDropdownOpen(false);
                      }}
                      className="w-full text-left px-2 py-1 rounded hover:bg-indigo-600/80 hover:text-white text-slate-300 flex items-center justify-between transition-colors"
                    >
                      <span className="truncate">{gal.name}</span>
                      <span className="text-[10px] font-mono text-slate-400">
                        ({gal.imageIds.length})
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Remove from current gallery button if inside a gallery view */}
        {currentGallery && onRemoveImagesFromGallery && (
          <button
            onClick={() =>
              onRemoveImagesFromGallery(currentGallery.id, selectedImageIds)
            }
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 transition-colors"
            title={`Remove selected photos from "${currentGallery.name}"`}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Remove from Gallery</span>
          </button>
        )}

        <button
          onClick={onBatchSlideshow}
          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium transition-colors"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          <span>Play Selected</span>
        </button>
      </div>

      <button
        onClick={onDeselectAll}
        className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-slate-800 transition-colors ml-1"
        title="Clear Selection"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
