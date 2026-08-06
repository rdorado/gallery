import React, { useState } from "react";
import {
  Star,
  Eye,
  Info,
  Download,
  CheckCircle2,
  Maximize2,
  FolderOpen,
  Camera,
  Calendar,
  HardDrive,
  Grid,
  FileImage,
  Tag,
  Library,
  Plus,
  Trash2,
  X,
  Check
} from "lucide-react";
import { ImageItem, ViewMode, Gallery } from "../types";

interface GalleryViewProps {
  images: ImageItem[];
  selectedImages: string[];
  onToggleSelectImage: (id: string, multi: boolean) => void;
  onOpenLightbox: (img: ImageItem) => void;
  onOpenInspector: (img: ImageItem) => void;
  onToggleFavorite: (id: string) => void;
  viewMode: ViewMode;
  gridSize: number; // 1 (small) to 4 (large)
  onDropLocalFolder: (files: FileList) => void;
  galleries?: Gallery[];
  selectedGalleryId?: string | null;
  allImages?: ImageItem[];
  onAddImagesToGallery?: (galleryId: string, imageIds: string[]) => void;
  onRemoveImagesFromGallery?: (galleryId: string, imageIds: string[]) => void;
  onDeleteGallery?: (id: string) => void;
}

export const GalleryView: React.FC<GalleryViewProps> = ({
  images,
  selectedImages,
  onToggleSelectImage,
  onOpenLightbox,
  onOpenInspector,
  onToggleFavorite,
  viewMode,
  gridSize,
  onDropLocalFolder,
  galleries = [],
  selectedGalleryId = null,
  allImages = [],
  onAddImagesToGallery,
  onRemoveImagesFromGallery,
  onDeleteGallery,
}) => {
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // Gallery Photo Picker Modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [modalSelectedIds, setModalSelectedIds] = useState<string[]>([]);

  const activeGallery = selectedGalleryId
    ? galleries.find((g) => g.id === selectedGalleryId)
    : null;

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onDropLocalFolder(e.dataTransfer.files);
    }
  };

  if (images.length === 0) {
    return (
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`flex-1 flex flex-col items-center justify-center p-8 text-center transition-all border-2 border-dashed ${
          isDraggingOver
            ? "border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400"
            : "border-slate-300 dark:border-slate-800 text-slate-400 dark:text-slate-600"
        }`}
      >
        <Library className="w-16 h-16 stroke-1 mb-4 text-indigo-400 animate-bounce" />
        <h3 className="text-base font-semibold text-slate-700 dark:text-slate-300 mb-1">
          {activeGallery ? `Gallery "${activeGallery.name}" is Empty` : "No Images in Selected View"}
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mb-4">
          {activeGallery
            ? "Add photos to this gallery from your library or select images in the main grid."
            : "Drop any local folder here, or click 'Open Local Folder' in the top bar to scan your computer."}
        </p>

        {activeGallery && onAddImagesToGallery && (
          <button
            onClick={() => {
              setModalSelectedIds([]);
              setIsAddModalOpen(true);
            }}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-medium rounded-xl text-xs flex items-center gap-2 shadow-lg transition-all hover:scale-105"
          >
            <Plus className="w-4 h-4" />
            <span>Add Photos to "{activeGallery.name}"</span>
          </button>
        )}

        {/* Modal for adding photos to empty gallery */}
        {isAddModalOpen && activeGallery && onAddImagesToGallery && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
            <div className="bg-slate-900 border border-slate-800 text-slate-100 rounded-2xl w-full max-w-2xl max-h-[80vh] flex flex-col shadow-2xl overflow-hidden">
              <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Library className="w-5 h-5 text-indigo-400" />
                  <h3 className="font-bold text-sm">Add Photos to "{activeGallery.name}"</h3>
                </div>
                <button
                  onClick={() => setIsAddModalOpen(false)}
                  className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 flex-1 overflow-y-auto grid grid-cols-3 sm:grid-cols-4 gap-3">
                {allImages.map((img) => {
                  const isAlreadyIn = activeGallery.imageIds.includes(img.id);
                  const isChecked = modalSelectedIds.includes(img.id) || isAlreadyIn;
                  return (
                    <div
                      key={img.id}
                      onClick={() => {
                        if (isAlreadyIn) return;
                        setModalSelectedIds((prev) =>
                          prev.includes(img.id)
                            ? prev.filter((id) => id !== img.id)
                            : [...prev, img.id]
                        );
                      }}
                      className={`relative aspect-square rounded-xl overflow-hidden border cursor-pointer transition-all ${
                        isChecked
                          ? "ring-2 ring-indigo-500 border-indigo-500 opacity-100"
                          : "border-slate-800 opacity-70 hover:opacity-100"
                      }`}
                    >
                      <img src={img.url} alt={img.name} className="w-full h-full object-cover" />
                      <div className="absolute top-1 right-1">
                        <div
                          className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${
                            isChecked ? "bg-indigo-600 text-white" : "bg-slate-900/80 text-transparent"
                          }`}
                        >
                          ✓
                        </div>
                      </div>
                      <div className="absolute bottom-0 inset-x-0 p-1 bg-gradient-to-t from-slate-950 text-[10px] truncate text-slate-300">
                        {img.name}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="p-3 border-t border-slate-800 flex justify-end gap-2 bg-slate-950">
                <button
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs hover:bg-slate-700"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    onAddImagesToGallery(activeGallery.id, modalSelectedIds);
                    setIsAddModalOpen(false);
                  }}
                  className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-500"
                >
                  Save to Gallery ({modalSelectedIds.length})
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Calculate dynamic grid column class based on gridSize slider
  const getGridColsClass = () => {
    switch (gridSize) {
      case 1:
        return "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-2";
      case 2:
        return "grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5";
      case 3:
        return "grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 gap-5";
      case 4:
        return "grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 gap-6";
      default:
        return "grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4";
    }
  };

  return (
    <main
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`flex-1 overflow-y-auto p-4 custom-scrollbar relative transition-colors ${
        isDraggingOver ? "bg-indigo-500/10 ring-4 ring-indigo-500/50" : ""
      }`}
    >
      {isDraggingOver && (
        <div className="absolute inset-0 bg-indigo-600/20 backdrop-blur-sm z-20 flex flex-col items-center justify-center text-white font-medium gap-2">
          <FolderOpen className="w-12 h-12 text-indigo-300 animate-bounce" />
          <p className="text-lg font-semibold">Drop Folder to Load Images Instantly</p>
        </div>
      )}

      {/* Active Gallery Header Banner */}
      {activeGallery && (
        <div className="mb-4 bg-gradient-to-r from-indigo-900/40 via-purple-900/20 to-slate-900/40 border border-indigo-500/30 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-lg">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-600/20 border border-indigo-500/30 rounded-xl text-indigo-400">
              <Library className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                <span>{activeGallery.name}</span>
                <span className="text-[10px] font-mono font-normal px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  {images.length} {images.length === 1 ? "photo" : "photos"}
                </span>
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">Custom gallery collection</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onAddImagesToGallery && (
              <button
                onClick={() => {
                  setModalSelectedIds([]);
                  setIsAddModalOpen(true);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition-colors shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Photos</span>
              </button>
            )}

            {onDeleteGallery && (
              <button
                onClick={() => onDeleteGallery(activeGallery.id)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                title="Delete this gallery"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Modal for adding photos to non-empty gallery */}
      {isAddModalOpen && activeGallery && onAddImagesToGallery && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 text-slate-100 rounded-2xl w-full max-w-2xl max-h-[80vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Library className="w-5 h-5 text-indigo-400" />
                <h3 className="font-bold text-sm">Add Photos to "{activeGallery.name}"</h3>
              </div>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="p-1 rounded-full text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 flex-1 overflow-y-auto grid grid-cols-3 sm:grid-cols-4 gap-3">
              {allImages.map((img) => {
                const isAlreadyIn = activeGallery.imageIds.includes(img.id);
                const isChecked = modalSelectedIds.includes(img.id) || isAlreadyIn;
                return (
                  <div
                    key={img.id}
                    onClick={() => {
                      if (isAlreadyIn) return;
                      setModalSelectedIds((prev) =>
                        prev.includes(img.id)
                          ? prev.filter((id) => id !== img.id)
                          : [...prev, img.id]
                      );
                    }}
                    className={`relative aspect-square rounded-xl overflow-hidden border cursor-pointer transition-all ${
                      isChecked
                        ? "ring-2 ring-indigo-500 border-indigo-500 opacity-100"
                        : "border-slate-800 opacity-70 hover:opacity-100"
                    }`}
                  >
                    <img src={img.url} alt={img.name} className="w-full h-full object-cover" />
                    <div className="absolute top-1 right-1">
                      <div
                        className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${
                          isChecked ? "bg-indigo-600 text-white" : "bg-slate-900/80 text-transparent"
                        }`}
                      >
                        ✓
                      </div>
                    </div>
                    <div className="absolute bottom-0 inset-x-0 p-1 bg-gradient-to-t from-slate-950 text-[10px] truncate text-slate-300">
                      {img.name}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="p-3 border-t border-slate-800 flex justify-end gap-2 bg-slate-950">
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  onAddImagesToGallery(activeGallery.id, modalSelectedIds);
                  setIsAddModalOpen(false);
                }}
                className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-500"
              >
                Save to Gallery ({modalSelectedIds.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Grid View */}
      {viewMode === "grid" && (
        <div className={`grid ${getGridColsClass()}`}>
          {images.map((img) => {
            const isSelected = selectedImages.includes(img.id);

            return (
              <div
                key={img.id}
                onClick={(e) => onToggleSelectImage(img.id, e.ctrlKey || e.metaKey || e.shiftKey)}
                onDoubleClick={() => onOpenLightbox(img)}
                className={`group relative rounded-xl overflow-hidden border bg-white dark:bg-slate-900 transition-all cursor-pointer select-none flex flex-col h-full ${
                  isSelected
                    ? "ring-2 ring-indigo-500 border-indigo-500 shadow-lg scale-[0.99]"
                    : "border-slate-200 dark:border-slate-800/80 hover:border-indigo-400 dark:hover:border-indigo-500/50 hover:shadow-md"
                }`}
              >
                {/* Image Container with Uniform Aspect Ratio & Centered Vertical Alignment */}
                <div className="relative w-full aspect-4/3 overflow-hidden bg-slate-900/90 dark:bg-slate-950 flex items-center justify-center">
                  {/* Ambient Blurred Backdrop for edge-to-edge richness */}
                  <img
                    src={img.url}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full object-cover object-center blur-2xl opacity-40 scale-125 pointer-events-none"
                  />

                  <img
                    src={img.url}
                    alt={img.name}
                    loading="lazy"
                    className="relative z-0 max-w-full max-h-full w-auto h-auto object-contain object-center m-auto transition-transform duration-300 group-hover:scale-105"
                    onError={(e) => {
                      // Fallback SVG representation
                      (e.target as HTMLElement).style.display = "none";
                    }}
                  />

                  {/* Multi-select check mark */}
                  <div className="absolute top-2 left-2 z-10">
                    <div
                      className={`w-5 h-5 rounded-md flex items-center justify-center transition-all ${
                        isSelected
                          ? "bg-indigo-600 text-white shadow"
                          : "bg-black/40 text-transparent group-hover:text-white/60 hover:bg-black/60"
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    </div>
                  </div>

                  {/* Top Right Action Overlay */}
                  <div className="absolute top-2 right-2 z-10 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(img.id);
                      }}
                      className={`p-1.5 rounded-lg backdrop-blur-md transition-colors ${
                        img.favorite
                          ? "bg-amber-500 text-white"
                          : "bg-black/50 text-white hover:bg-black/70"
                      }`}
                      title="Toggle Favorite"
                    >
                      <Star className={`w-3 h-3 ${img.favorite ? "fill-current" : ""}`} />
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenInspector(img);
                      }}
                      className="p-1.5 rounded-lg bg-black/50 text-white hover:bg-black/70 backdrop-blur-md transition-colors"
                      title="Inspect EXIF / Info"
                    >
                      <Info className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Bottom Hover Gradient Info */}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent p-2 pt-6 opacity-0 group-hover:opacity-100 transition-opacity text-white text-[10px] flex justify-between items-end z-10">
                    <span className="font-mono bg-black/40 px-1.5 py-0.5 rounded backdrop-blur-sm">
                      {img.width} × {img.height}
                    </span>
                    <span className="font-mono bg-black/40 px-1.5 py-0.5 rounded backdrop-blur-sm uppercase">
                      {img.extension}
                    </span>
                  </div>
                </div>

                {/* Card Footer Details */}
                <div className="p-2.5 flex flex-col justify-between text-xs bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800/60 mt-auto">
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span
                      className="font-medium text-slate-800 dark:text-slate-200 truncate"
                      title={img.name}
                    >
                      {img.name}
                    </span>
                    {img.favorite && (
                      <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    <span>{img.sizeFormatted}</span>
                    <span className="text-[10px] bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-slate-600 dark:text-slate-400">
                      {img.aspectRatio}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Masonry View */}
      {viewMode === "masonry" && (
        <div className="columns-1 sm:columns-2 md:columns-3 lg:columns-4 gap-4 space-y-4">
          {images.map((img) => {
            const isSelected = selectedImages.includes(img.id);

            return (
              <div
                key={img.id}
                onClick={(e) => onToggleSelectImage(img.id, e.ctrlKey || e.metaKey || e.shiftKey)}
                onDoubleClick={() => onOpenLightbox(img)}
                className={`break-inside-avoid relative rounded-xl overflow-hidden border bg-white dark:bg-slate-900 transition-all cursor-pointer group ${
                  isSelected
                    ? "ring-2 ring-indigo-500 border-indigo-500 shadow-lg"
                    : "border-slate-200 dark:border-slate-800 hover:border-indigo-400"
                }`}
              >
                <div className="relative">
                  <img
                    src={img.url}
                    alt={img.name}
                    loading="lazy"
                    className="w-full h-auto object-cover"
                  />

                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity p-3 flex flex-col justify-between text-white">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-semibold truncate max-w-[80%]">{img.name}</span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavorite(img.id);
                        }}
                        className={`p-1.5 rounded-full ${
                          img.favorite ? "bg-amber-500" : "bg-black/50 hover:bg-black/80"
                        }`}
                      >
                        <Star className="w-3 h-3 fill-current" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span>
                        {img.width}×{img.height} ({img.aspectRatio})
                      </span>
                      <span>{img.sizeFormatted}</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Detailed List View */}
      {viewMode === "list" && (
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900 text-xs">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 font-semibold text-[11px] uppercase tracking-wider">
                <th className="p-3 w-10 text-center">Sel</th>
                <th className="p-3">Preview</th>
                <th className="p-3">Filename</th>
                <th className="p-3">Dimensions</th>
                <th className="p-3">Aspect</th>
                <th className="p-3">File Size</th>
                <th className="p-3">Folder</th>
                <th className="p-3">Camera EXIF</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {images.map((img) => {
                const isSelected = selectedImages.includes(img.id);

                return (
                  <tr
                    key={img.id}
                    onClick={(e) => onToggleSelectImage(img.id, e.ctrlKey || e.metaKey || e.shiftKey)}
                    onDoubleClick={() => onOpenLightbox(img)}
                    className={`hover:bg-indigo-50/50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer ${
                      isSelected ? "bg-indigo-500/10 font-medium" : ""
                    }`}
                  >
                    <td className="p-3 text-center">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => {}}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                    </td>
                    <td className="p-3">
                      <div className="w-10 h-10 rounded-lg overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center shrink-0 relative">
                        <img
                          src={img.url}
                          alt=""
                          aria-hidden="true"
                          className="absolute inset-0 w-full h-full object-cover object-center blur-md opacity-40 scale-125 pointer-events-none"
                        />
                        <img
                          src={img.url}
                          alt={img.name}
                          className="relative z-0 max-w-full max-h-full w-auto h-auto object-contain object-center m-auto"
                        />
                      </div>
                    </td>
                    <td className="p-3 font-medium text-slate-800 dark:text-slate-200 max-w-xs truncate">
                      <div className="flex items-center gap-1.5">
                        <span>{img.name}</span>
                        {img.favorite && (
                          <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                        )}
                      </div>
                    </td>
                    <td className="p-3 font-mono text-slate-500 dark:text-slate-400">
                      {img.width} × {img.height}
                    </td>
                    <td className="p-3 font-mono">
                      <span className="bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-[10px]">
                        {img.aspectRatio}
                      </span>
                    </td>
                    <td className="p-3 font-mono text-slate-500 dark:text-slate-400">
                      {img.sizeFormatted}
                    </td>
                    <td className="p-3 text-slate-500 dark:text-slate-400">
                      <span className="bg-slate-200/60 dark:bg-slate-800 px-2 py-0.5 rounded text-[11px]">
                        {img.folder}
                      </span>
                    </td>
                    <td className="p-3 text-slate-500 dark:text-slate-400 text-[11px]">
                      {img.exif?.camera ? (
                        <span className="flex items-center gap-1">
                          <Camera className="w-3 h-3 text-indigo-400" />
                          {img.exif.camera}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="p-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFavorite(img.id);
                          }}
                          className="p-1 rounded text-slate-400 hover:text-amber-500"
                        >
                          <Star className={`w-3.5 h-3.5 ${img.favorite ? "fill-amber-400 text-amber-400" : ""}`} />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenInspector(img);
                          }}
                          className="p-1 rounded text-slate-400 hover:text-indigo-500"
                        >
                          <Info className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenLightbox(img);
                          }}
                          className="p-1 rounded text-slate-400 hover:text-indigo-500"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
};
