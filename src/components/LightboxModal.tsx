import React, { useState, useEffect } from "react";
import {
  X,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Info,
  Maximize,
  SlidersHorizontal,
  Camera,
  Star
} from "lucide-react";
import { ImageItem } from "../types";

interface LightboxModalProps {
  images: ImageItem[];
  currentImageId: string | null;
  onClose: () => void;
  onSelectImageId: (id: string) => void;
  isSlideshowPlaying: boolean;
  setIsSlideshowPlaying: (playing: boolean) => void;
  slideshowIntervalSec: number;
  setSlideshowIntervalSec: (sec: number) => void;
  onToggleFavorite: (id: string) => void;
}

export const LightboxModal: React.FC<LightboxModalProps> = ({
  images,
  currentImageId,
  onClose,
  onSelectImageId,
  isSlideshowPlaying,
  setIsSlideshowPlaying,
  slideshowIntervalSec,
  setSlideshowIntervalSec,
  onToggleFavorite,
}) => {
  const [zoomLevel, setZoomLevel] = useState(1);
  const [showInfo, setShowInfo] = useState(true);

  const currentIndex = images.findIndex((img) => img.id === currentImageId);
  const currentImage = images[currentIndex];

  const handleNext = () => {
    if (images.length === 0) return;
    const nextIdx = (currentIndex + 1) % images.length;
    onSelectImageId(images[nextIdx].id);
  };

  const handlePrev = () => {
    if (images.length === 0) return;
    const prevIdx = (currentIndex - 1 + images.length) % images.length;
    onSelectImageId(images[prevIdx].id);
  };

  // Keyboard Navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!currentImage) return;
      if (e.key === "ArrowRight") handleNext();
      if (e.key === "ArrowLeft") handlePrev();
      if (e.key === "Escape") onClose();
      if (e.key === " ") {
        e.preventDefault();
        setIsSlideshowPlaying(!isSlideshowPlaying);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [currentIndex, images, isSlideshowPlaying]);

  // Slideshow Timer Loop
  useEffect(() => {
    if (!isSlideshowPlaying) return;
    const interval = setInterval(() => {
      handleNext();
    }, slideshowIntervalSec * 1000);
    return () => clearInterval(interval);
  }, [isSlideshowPlaying, slideshowIntervalSec, currentIndex, images]);

  if (!currentImage) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex flex-col select-none text-white overflow-hidden">
      {/* Lightbox Top Control Bar */}
      <div className="flex items-center justify-between px-4 py-3 bg-gradient-to-b from-black/80 to-transparent z-20">
        <div className="flex items-center gap-3">
          <span className="font-medium text-sm truncate max-w-xs sm:max-w-md">
            {currentImage.name}
          </span>
          <span className="text-xs text-slate-400 font-mono">
            {currentIndex + 1} / {images.length}
          </span>
        </div>

        {/* Center Controls: Zoom & Slideshow */}
        <div className="flex items-center gap-2 bg-slate-900/80 px-3 py-1.5 rounded-full border border-slate-800 backdrop-blur-md">
          <button
            onClick={() => setZoomLevel((z) => Math.max(0.5, z - 0.25))}
            className="p-1 hover:text-indigo-400 transition-colors"
            title="Zoom Out"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono text-slate-400 min-w-[36px] text-center">
            {Math.round(zoomLevel * 100)}%
          </span>
          <button
            onClick={() => setZoomLevel((z) => Math.min(3, z + 0.25))}
            className="p-1 hover:text-indigo-400 transition-colors"
            title="Zoom In"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            onClick={() => setZoomLevel(1)}
            className="p-1 hover:text-indigo-400 transition-colors ml-1"
            title="Reset Zoom"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-slate-800 mx-1" />

          {/* Slideshow Controls */}
          <button
            onClick={() => setIsSlideshowPlaying(!isSlideshowPlaying)}
            className={`p-1.5 rounded-full transition-colors ${
              isSlideshowPlaying ? "bg-emerald-500 text-white" : "hover:text-emerald-400"
            }`}
            title={isSlideshowPlaying ? "Pause Slideshow" : "Play Slideshow"}
          >
            {isSlideshowPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
          </button>

          <select
            value={slideshowIntervalSec}
            onChange={(e) => setSlideshowIntervalSec(Number(e.target.value))}
            className="bg-transparent text-xs text-slate-300 focus:outline-none cursor-pointer"
          >
            <option value={2} className="bg-slate-900">2s</option>
            <option value={3} className="bg-slate-900">3s</option>
            <option value={5} className="bg-slate-900">5s</option>
            <option value={10} className="bg-slate-900">10s</option>
          </select>
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => onToggleFavorite(currentImage.id)}
            className={`p-2 rounded-lg transition-colors ${
              currentImage.favorite ? "bg-amber-500 text-white" : "hover:bg-slate-800 text-slate-300"
            }`}
            title="Toggle Favorite"
          >
            <Star className={`w-4 h-4 ${currentImage.favorite ? "fill-current" : ""}`} />
          </button>

          <button
            onClick={() => setShowInfo(!showInfo)}
            className={`p-2 rounded-lg transition-colors ${
              showInfo ? "bg-indigo-600 text-white" : "hover:bg-slate-800 text-slate-300"
            }`}
            title="Toggle EXIF Info Bar"
          >
            <Info className="w-4 h-4" />
          </button>

          <button
            onClick={onClose}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white transition-colors"
            title="Close Lightbox (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Image Viewport */}
      <div className="flex-1 relative flex items-center justify-center p-4 overflow-hidden">
        {/* Navigation Arrows */}
        <button
          onClick={handlePrev}
          className="absolute left-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-black/60 hover:bg-black/90 text-white z-20 backdrop-blur-md transition-all hover:scale-110"
          title="Previous Image (Left Arrow)"
        >
          <ChevronLeft className="w-6 h-6" />
        </button>

        <button
          onClick={handleNext}
          className="absolute right-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-black/60 hover:bg-black/90 text-white z-20 backdrop-blur-md transition-all hover:scale-110"
          title="Next Image (Right Arrow)"
        >
          <ChevronRight className="w-6 h-6" />
        </button>

        {/* Image Display */}
        <div
          className="relative max-w-full max-h-full flex items-center justify-center transition-transform duration-200"
          style={{ transform: `scale(${zoomLevel})` }}
        >
          {/* Soft ambient lighting glow behind landscape photo */}
          <img
            src={currentImage.url}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover blur-3xl opacity-25 scale-105 pointer-events-none"
          />
          <img
            src={currentImage.url}
            alt={currentImage.name}
            className="relative z-10 max-h-[82vh] max-w-[85vw] object-contain rounded-lg shadow-2xl"
          />
        </div>

        {/* Bottom Info Bar Overlay */}
        {showInfo && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-slate-900/90 border border-slate-800 rounded-xl px-4 py-2.5 backdrop-blur-md text-xs flex items-center gap-6 shadow-xl z-20">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-white">{currentImage.name}</span>
              <span className="text-slate-400 font-mono text-[11px]">
                {currentImage.width}×{currentImage.height} ({currentImage.aspectRatio})
              </span>
            </div>

            <div className="hidden sm:flex items-center gap-4 text-slate-300 text-[11px] font-mono">
              <span>{currentImage.sizeFormatted}</span>
              {currentImage.exif?.camera && (
                <span className="flex items-center gap-1 text-indigo-400">
                  <Camera className="w-3 h-3" />
                  {currentImage.exif.camera} • {currentImage.exif.aperture} • {currentImage.exif.shutterSpeed}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
