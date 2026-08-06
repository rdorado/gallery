import React, { useState } from "react";
import {
  X,
  Maximize2,
  Tag,
  Star,
  RotateCw,
  FlipHorizontal,
  Sparkles,
  Sliders,
  Library,
  Check,
  Plus,
  ChevronDown,
  ChevronRight
} from "lucide-react";
import { ImageItem, Gallery } from "../types";

interface InspectorPanelProps {
  image: ImageItem | null;
  onClose: () => void;
  onUpdateImage: (updated: ImageItem) => void;
  onOpenLightbox: (img: ImageItem) => void;
  galleries?: Gallery[];
  onToggleImageInGallery?: (galleryId: string, imageId: string) => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  image,
  onClose,
  onUpdateImage,
  onOpenLightbox,
  galleries = [],
  onToggleImageInGallery,
}) => {
  const [newTagInput, setNewTagInput] = useState("");
  const [isGalleriesOpen, setIsGalleriesOpen] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);

  if (!image) return null;

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTagInput.trim()) return;
    const currentTags = image.tags || [];
    if (!currentTags.includes(newTagInput.trim())) {
      onUpdateImage({
        ...image,
        tags: [...currentTags, newTagInput.trim()],
      });
    }
    setNewTagInput("");
  };

  const handleRemoveTag = (tagToRemove: string) => {
    onUpdateImage({
      ...image,
      tags: (image.tags || []).filter((t) => t !== tagToRemove),
    });
  };

  const handleNotesChange = (notesText: string) => {
    onUpdateImage({
      ...image,
      notes: notesText,
    });
  };

  const handleRatingChange = (newRating: number) => {
    onUpdateImage({
      ...image,
      rating: newRating,
    });
  };

  return (
    <aside className="w-80 bg-slate-50/90 dark:bg-slate-900/90 border-l border-slate-200/80 dark:border-slate-800/80 flex flex-col h-full select-none text-xs text-slate-700 dark:text-slate-300 shrink-0 overflow-y-auto custom-scrollbar transition-all">
      {/* Panel Header */}
      <div className="p-3 border-b border-slate-200/60 dark:border-slate-800/60 flex items-center justify-between sticky top-0 bg-slate-100/90 dark:bg-slate-900/90 backdrop-blur-md z-10">
        <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
          <Sliders className="w-3.5 h-3.5 text-indigo-500" />
          <span>Image Inspector</span>
        </div>
        <button
          onClick={onClose}
          className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors"
          title="Close Inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 space-y-4">
        {/* Preview Container with quick controls */}
        <div
          className="relative rounded-xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-center group shadow-md transition-all duration-300 min-h-[160px]"
          style={{
            aspectRatio: image.width && image.height ? `${image.width} / ${image.height}` : "16/9",
            maxHeight: "260px"
          }}
        >
          {/* Ambient Blurred Backdrop */}
          <img
            src={image.url}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover blur-lg opacity-40 scale-110 pointer-events-none"
          />

          <img
            src={image.url}
            alt={image.name}
            className="relative z-0 max-h-full max-w-full object-contain transition-transform duration-300 drop-shadow-md"
            style={{
              transform: `rotate(${rotation}deg) scaleX(${flipH ? -1 : 1})`,
            }}
          />

          <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              onClick={() => setRotation((r) => (r + 90) % 360)}
              className="p-1.5 rounded-lg bg-black/60 text-white hover:bg-black/80 backdrop-blur-md"
              title="Rotate 90°"
            >
              <RotateCw className="w-3 h-3" />
            </button>
            <button
              onClick={() => setFlipH((f) => !f)}
              className="p-1.5 rounded-lg bg-black/60 text-white hover:bg-black/80 backdrop-blur-md"
              title="Flip Horizontal"
            >
              <FlipHorizontal className="w-3 h-3" />
            </button>
            <button
              onClick={() => onOpenLightbox(image)}
              className="p-1.5 rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 shadow"
              title="Fullscreen Lightbox"
            >
              <Maximize2 className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Rating Stars */}
        <div className="flex items-center justify-between bg-white dark:bg-slate-950 p-2.5 rounded-xl border border-slate-200/60 dark:border-slate-800/60">
          <span className="font-medium text-slate-600 dark:text-slate-400">Rating</span>
          <div className="flex gap-1">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                onClick={() => handleRatingChange(star === image.rating ? 0 : star)}
                className="text-amber-400 hover:scale-110 transition-transform"
              >
                <Star
                  className={`w-4 h-4 ${
                    star <= (image.rating || 0) ? "fill-amber-400 text-amber-400" : "text-slate-300 dark:text-slate-700"
                  }`}
                />
              </button>
            ))}
          </div>
        </div>

        {/* Tags Section */}
        <div className="bg-white dark:bg-slate-950 p-3 rounded-xl border border-slate-200/60 dark:border-slate-800/60 space-y-2">
          <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5 text-indigo-500" />
            <span>Tags & Categorization</span>
          </div>

          <div className="flex flex-wrap gap-1">
            {(image.tags || []).map((t) => (
              <span
                key={t}
                className="bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 px-2 py-0.5 rounded-md text-[10px] font-medium flex items-center gap-1 border border-indigo-500/20"
              >
                {t}
                <button
                  onClick={() => handleRemoveTag(t)}
                  className="hover:text-rose-500 font-bold ml-0.5"
                >
                  ×
                </button>
              </span>
            ))}
          </div>

          <form onSubmit={handleAddTag} className="flex gap-1 mt-1">
            <input
              type="text"
              value={newTagInput}
              onChange={(e) => setNewTagInput(e.target.value)}
              placeholder="Add tag..."
              className="flex-1 px-2 py-1 text-[11px] rounded bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
            <button
              type="submit"
              className="px-2 py-1 bg-indigo-600 text-white rounded text-[11px] font-medium hover:bg-indigo-700"
            >
              Add
            </button>
          </form>
        </div>

        {/* Foldable Galleries Section */}
        {(() => {
          const currentPictureGalleries = galleries.filter((gal) =>
            gal.imageIds.includes(image.id)
          );

          return (
            <div className="bg-white dark:bg-slate-950 p-3 rounded-xl border border-slate-200/60 dark:border-slate-800/60 space-y-2">
              {/* Header with Title, count, and fold/unfold button */}
              <div
                onClick={() => setIsGalleriesOpen(!isGalleriesOpen)}
                className="font-semibold text-slate-800 dark:text-slate-200 flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-1.5 cursor-pointer select-none group"
              >
                <span className="flex items-center gap-1.5">
                  <Library className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Galleries</span>
                  {currentPictureGalleries.length > 0 && (
                    <span className="ml-1 px-1.5 py-0.2 text-[10px] rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-mono">
                      {currentPictureGalleries.length}
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-1 text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-200 transition-colors">
                  <span className="text-[10px] text-indigo-500 font-medium">
                    {isGalleriesOpen ? "Hide" : "+ Add"}
                  </span>
                  {isGalleriesOpen ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                </div>
              </div>

              {/* By default: Display current set of Galleries the picture belongs to */}
              <div className="flex flex-wrap gap-1 pt-0.5">
                {currentPictureGalleries.length === 0 ? (
                  <p className="text-[11px] text-slate-400 italic">
                    Not assigned to any gallery
                  </p>
                ) : (
                  currentPictureGalleries.map((gal) => (
                    <span
                      key={gal.id}
                      className="bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 px-2 py-0.5 rounded-md text-[10px] font-medium border border-indigo-500/20 flex items-center gap-1"
                    >
                      {gal.name}
                    </span>
                  ))
                )}
              </div>

              {/* When unfolded: list all available galleries to toggle photo assignment */}
              {isGalleriesOpen && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold mb-1">
                    Select Galleries to Add / Remove:
                  </div>
                  {galleries.length === 0 ? (
                    <p className="text-[11px] text-slate-400 italic">
                      No galleries available. Create one in the sidebar!
                    </p>
                  ) : (
                    galleries.map((gal) => {
                      const inGallery = gal.imageIds.includes(image.id);
                      return (
                        <button
                          key={gal.id}
                          onClick={() =>
                            onToggleImageInGallery &&
                            onToggleImageInGallery(gal.id, image.id)
                          }
                          className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-left text-[11px] transition-colors border ${
                            inGallery
                              ? "bg-indigo-50 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 font-medium"
                              : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80"
                          }`}
                        >
                          <span className="truncate">{gal.name}</span>
                          {inGallery ? (
                            <Check className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                          ) : (
                            <Plus className="w-3 h-3 text-slate-400 shrink-0" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* File Information */}
        <div className="bg-white dark:bg-slate-950 p-3 rounded-xl border border-slate-200/60 dark:border-slate-800/60 space-y-2">
          <div className="font-semibold text-slate-800 dark:text-slate-200 border-b border-slate-100 dark:border-slate-800 pb-1.5 flex items-center justify-between">
            <span>File Details</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-500 uppercase">
              {image.extension}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div>
              <span className="text-slate-400 block">Name</span>
              <span className="font-medium truncate block text-slate-700 dark:text-slate-300" title={image.name}>
                {image.name}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Folder</span>
              <span className="font-medium truncate block text-slate-700 dark:text-slate-300">
                {image.folder}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Resolution</span>
              <span className="font-mono text-slate-700 dark:text-slate-300">
                {image.width} × {image.height}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">File Size</span>
              <span className="font-mono text-slate-700 dark:text-slate-300">
                {image.sizeFormatted}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Aspect Ratio</span>
              <span className="font-mono text-slate-700 dark:text-slate-300">
                {image.aspectRatio}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Modified</span>
              <span className="font-mono text-slate-700 dark:text-slate-300 text-[10px]">
                {new Date(image.modifiedAt).toLocaleDateString()}
              </span>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
};
