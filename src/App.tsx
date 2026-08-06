import React, { useState, useEffect, useMemo } from "react";
import { TitleBar } from "./components/TitleBar";
import { FolderTree } from "./components/FolderTree";
import { GalleryView } from "./components/GalleryView";
import { InspectorPanel } from "./components/InspectorPanel";
import { LightboxModal } from "./components/LightboxModal";
import { BatchToolBar } from "./components/BatchToolBar";
import { StatusBar } from "./components/StatusBar";
import { FilterBar } from "./components/FilterBar";
import {
  ImageItem,
  ViewMode,
  SortField,
  SortOrder,
  FilterState,
  Gallery
} from "./types";

export default function App() {
  // Main state
  const [allImages, setAllImages] = useState<ImageItem[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<string>("ALL");
  const [selectedImageIds, setSelectedImageIds] = useState<string[]>([]);
  const [inspectedImage, setInspectedImage] = useState<ImageItem | null>(null);
  const [lightboxImageId, setLightboxImageId] = useState<string | null>(null);

  // Custom Galleries Manager State
  const [galleries, setGalleries] = useState<Gallery[]>([
    { id: "gal-1", name: "Featured Highlights", imageIds: [], createdAt: new Date().toISOString() },
    { id: "gal-2", name: "Portfolio Showcase", imageIds: [], createdAt: new Date().toISOString() },
  ]);
  const [selectedGalleryId, setSelectedGalleryId] = useState<string | null>(null);

  // App Settings & Modes
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [gridSize, setGridSize] = useState<number>(2); // 1 to 4
  const [darkMode, setDarkMode] = useState<boolean>(true);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);

  // Slideshow
  const [isSlideshowPlaying, setIsSlideshowPlaying] = useState<boolean>(false);
  const [slideshowIntervalSec, setSlideshowIntervalSec] = useState<number>(3);

  // Filter & Search State
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [activeTag, setActiveTag] = useState<string>("");
  const [showFilterBar, setShowFilterBar] = useState<boolean>(false);
  const [filterState, setFilterState] = useState<FilterState>({
    searchQuery: "",
    selectedFolder: "ALL",
    selectedExtension: "ALL",
    minWidth: 0,
    aspectRatioFilter: "ALL",
    favoritesOnly: false,
    tagFilter: "",
  });

  // Sorting
  const [sortField, setSortField] = useState<SortField>("name");
  const [sortOrder, setSortOrder] = useState<SortOrder>("asc");

  // Dark Mode Class Handler
  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  }, [darkMode]);

  // Initial Load from Server Backend
  useEffect(() => {
    loadServerFolder("./public/sample_images");
  }, []);

  const loadServerFolder = async (folderPath: string) => {
    try {
      const res = await fetch(`/api/images?folder=${encodeURIComponent(folderPath)}`);
      if (!res.ok) throw new Error("Failed to scan server folder");
      const data = await res.json();
      if (data.images) {
        setAllImages(data.images);
        setSelectedFolder("ALL");
      }
    } catch (err) {
      console.warn("Backend connection failed, falling back to local mode:", err);
    }
  };

  // Auto-populate default galleries when allImages load
  useEffect(() => {
    if (allImages.length > 0) {
      setGalleries((prev) =>
        prev.map((g) => {
          if (g.imageIds.length === 0) {
            if (g.id === "gal-1") {
              return { ...g, imageIds: allImages.slice(0, 3).map((img) => img.id) };
            }
            if (g.id === "gal-2") {
              return { ...g, imageIds: allImages.slice(1, 4).map((img) => img.id) };
            }
          }
          return g;
        })
      );
    }
  }, [allImages]);

  // Gallery Management Handlers
  const handleCreateGallery = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const newGal: Gallery = {
      id: `gal-${Date.now()}`,
      name: trimmed,
      imageIds: [],
      createdAt: new Date().toISOString(),
    };
    setGalleries((prev) => [...prev, newGal]);
    setSelectedGalleryId(newGal.id);
    setSelectedFolder("ALL");
    setFilterState((f) => ({ ...f, favoritesOnly: false }));
    setActiveTag("");
  };

  const handleDeleteGallery = (id: string) => {
    setGalleries((prev) => prev.filter((g) => g.id !== id));
    if (selectedGalleryId === id) {
      setSelectedGalleryId(null);
    }
  };

  const handleAddImagesToGallery = (galleryId: string, imageIds: string[]) => {
    setGalleries((prev) =>
      prev.map((g) => {
        if (g.id === galleryId) {
          const newSet = new Set([...g.imageIds, ...imageIds]);
          return { ...g, imageIds: Array.from(newSet) };
        }
        return g;
      })
    );
  };

  const handleRemoveImagesFromGallery = (galleryId: string, imageIds: string[]) => {
    setGalleries((prev) =>
      prev.map((g) => {
        if (g.id === galleryId) {
          return { ...g, imageIds: g.imageIds.filter((id) => !imageIds.includes(id)) };
        }
        return g;
      })
    );
  };

  const handleToggleImageInGallery = (galleryId: string, imageId: string) => {
    setGalleries((prev) =>
      prev.map((g) => {
        if (g.id === galleryId) {
          const exists = g.imageIds.includes(imageId);
          const newIds = exists
            ? g.imageIds.filter((id) => id !== imageId)
            : [...g.imageIds, imageId];
          return { ...g, imageIds: newIds };
        }
        return g;
      })
    );
  };

  const handleSelectFolder = (folder: string) => {
    setSelectedFolder(folder);
    setSelectedGalleryId(null);
  };

  const handleSelectGallery = (id: string | null) => {
    setSelectedGalleryId(id);
    if (id !== null) {
      setSelectedFolder("ALL");
      setFilterState((f) => ({ ...f, favoritesOnly: false }));
      setActiveTag("");
    }
  };

  // Local Folder Picker & Drag-Drop Parser (HTML5 File System / webkitdirectory)
  const handleLocalFolderScan = (files: FileList) => {
    const validImageTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif",
      "image/svg+xml",
      "image/bmp",
      "image/avif",
    ];

    const fileArray = Array.from(files).filter(
      (f) =>
        validImageTypes.includes(f.type) ||
        /\.(jpg|jpeg|png|webp|gif|svg|bmp|avif)$/i.test(f.name)
    );

    if (fileArray.length === 0) return;

    const newImages: ImageItem[] = fileArray.map((file, idx) => {
      const relPath = file.webkitRelativePath || file.name;
      const pathParts = relPath.split("/");
      const folderName = pathParts.length > 1 ? pathParts.slice(0, -1).join("/") : "Local";
      const ext = file.name.split(".").pop()?.toLowerCase() || "png";
      const sizeFormatted =
        file.size < 1024 * 1024
          ? `${(file.size / 1024).toFixed(1)} KB`
          : `${(file.size / (1024 * 1024)).toFixed(2)} MB`;

      const url = URL.createObjectURL(file);

      // Estimated aspect ratio
      return {
        id: `local-${idx}-${file.name}`,
        name: file.name,
        path: relPath,
        url: url,
        folder: folderName,
        size: file.size,
        sizeFormatted: sizeFormatted,
        extension: ext,
        modifiedAt: new Date(file.lastModified).toISOString(),
        width: 1920,
        height: 1080,
        aspectRatio: "16:9",
        aspectRatioVal: 1.77,
        exif: {
          camera: "Local PC Import",
          lens: "Default Lens",
          iso: 200,
          aperture: "f/2.8",
          shutterSpeed: "1/500s",
          focalLength: "35mm",
          colorSpace: "sRGB",
          flash: "No Flash",
        },
        palette: ["#2563EB", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6"],
        tags: [folderName, ext, "local-pc"],
      };
    });

    setAllImages(newImages);
    setSelectedFolder("ALL");
  };

  // Subfolders list
  const subfolders = useMemo(() => {
    const setOfFolders = new Set(allImages.map((img) => img.folder));
    return Array.from(setOfFolders).sort();
  }, [allImages]);

  // Unique formats & aspect ratios for filters
  const availableExtensions = useMemo(() => {
    return Array.from(new Set(allImages.map((img) => img.extension))).sort();
  }, [allImages]);

  const availableAspectRatios = useMemo(() => {
    return Array.from(new Set(allImages.map((img) => img.aspectRatio))).sort();
  }, [allImages]);

  // Filtered & Sorted Images
  const filteredImages = useMemo(() => {
    return allImages
      .filter((img) => {
        // Selected Gallery Filter
        if (selectedGalleryId) {
          const activeGal = galleries.find((g) => g.id === selectedGalleryId);
          if (!activeGal || !activeGal.imageIds.includes(img.id)) {
            return false;
          }
        }

        // Folder Filter
        if (selectedFolder !== "ALL" && img.folder !== selectedFolder) {
          return false;
        }

        // Favorites Filter
        if (filterState.favoritesOnly && !img.favorite) {
          return false;
        }

        // Tag Filter
        if (activeTag && !(img.tags || []).includes(activeTag)) {
          return false;
        }

        // Extension Filter
        if (
          filterState.selectedExtension !== "ALL" &&
          img.extension !== filterState.selectedExtension
        ) {
          return false;
        }

        // Aspect Ratio Filter
        if (
          filterState.aspectRatioFilter !== "ALL" &&
          img.aspectRatio !== filterState.aspectRatioFilter
        ) {
          return false;
        }

        // Search Query Filter
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const matchName = img.name.toLowerCase().includes(q);
          const matchFolder = img.folder.toLowerCase().includes(q);
          const matchTag = (img.tags || []).some((t) => t.toLowerCase().includes(q));
          const matchCamera = img.exif?.camera?.toLowerCase().includes(q);
          if (!matchName && !matchFolder && !matchTag && !matchCamera) {
            return false;
          }
        }

        return true;
      })
      .sort((a, b) => {
        let valA: any = a[sortField];
        let valB: any = b[sortField];

        if (sortField === "dimensions") {
          valA = a.width * a.height;
          valB = b.width * b.height;
        }

        if (typeof valA === "string") {
          return sortOrder === "asc"
            ? valA.localeCompare(valB)
            : valB.localeCompare(valA);
        }

        return sortOrder === "asc" ? valA - valB : valB - valA;
      });
  }, [
    allImages,
    galleries,
    selectedGalleryId,
    selectedFolder,
    searchQuery,
    activeTag,
    filterState,
    sortField,
    sortOrder,
  ]);

  // Total calculated folder size
  const totalSizeFormatted = useMemo(() => {
    const bytes = filteredImages.reduce((sum, img) => sum + img.size, 0);
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }, [filteredImages]);

  // Handlers
  const handleToggleSelectImage = (id: string, multi: boolean) => {
    if (multi) {
      if (selectedImageIds.includes(id)) {
        setSelectedImageIds(selectedImageIds.filter((item) => item !== id));
      } else {
        setSelectedImageIds([...selectedImageIds, id]);
      }
    } else {
      setSelectedImageIds([id]);
      const found = allImages.find((img) => img.id === id);
      if (found) setInspectedImage(found);
    }
  };

  const handleToggleFavorite = (id: string) => {
    setAllImages((prev) =>
      prev.map((img) =>
        img.id === id ? { ...img, favorite: !img.favorite } : img
      )
    );
    if (inspectedImage && inspectedImage.id === id) {
      setInspectedImage((prev) => (prev ? { ...prev, favorite: !prev.favorite } : null));
    }
  };

  const handleUpdateImage = (updated: ImageItem) => {
    setAllImages((prev) =>
      prev.map((img) => (img.id === updated.id ? updated : img))
    );
    setInspectedImage(updated);
  };

  const handleRemoveFolder = (folderPath: string) => {
    setAllImages((prev) =>
      prev.filter(
        (img) => img.folder !== folderPath && !img.folder.startsWith(`${folderPath}/`)
      )
    );
    if (selectedFolder === folderPath || selectedFolder.startsWith(`${folderPath}/`)) {
      setSelectedFolder("ALL");
    }
  };

  // Batch actions
  const handleSelectAll = () => {
    setSelectedImageIds(filteredImages.map((img) => img.id));
  };

  const handleDeselectAll = () => {
    setSelectedImageIds([]);
  };

  const handleBatchFavorite = () => {
    setAllImages((prev) =>
      prev.map((img) =>
        selectedImageIds.includes(img.id) ? { ...img, favorite: true } : img
      )
    );
  };

  const handleBatchSlideshow = () => {
    if (selectedImageIds.length > 0) {
      setLightboxImageId(selectedImageIds[0]);
      setIsSlideshowPlaying(true);
    }
  };

  const handleExportFileList = () => {
    const selectedObjs = allImages.filter((img) => selectedImageIds.includes(img.id));
    const jsonStr = JSON.stringify(selectedObjs, null, 2);
    const blob = new Blob([jsonStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `image-export-${Date.now()}.json`;
    a.click();
  };

  return (
    <div className="flex flex-col h-screen w-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden font-sans select-none transition-colors">
      {/* Top Desktop Window Bar & TitleBar */}
      <TitleBar
        viewMode={viewMode}
        setViewMode={setViewMode}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        onOpenLocalFolder={handleLocalFolderScan}
        onSelectServerFolder={loadServerFolder}
        currentFolder={
          selectedGalleryId
            ? `Gallery: ${galleries.find((g) => g.id === selectedGalleryId)?.name || "Custom Gallery"}`
            : selectedFolder === "ALL"
            ? "All Images"
            : selectedFolder
        }
        darkMode={darkMode}
        setDarkMode={setDarkMode}
        onStartSlideshow={() => {
          if (filteredImages.length > 0) {
            setLightboxImageId(filteredImages[0].id);
            setIsSlideshowPlaying(true);
          }
        }}
        imageCount={filteredImages.length}
        toggleFilterPanel={() => setShowFilterBar(!showFilterBar)}
        showFilters={showFilterBar}
      />

      {/* Optional Refine Filters Dropdown Bar */}
      {showFilterBar && (
        <FilterBar
          filterState={filterState}
          setFilterState={setFilterState}
          availableExtensions={availableExtensions}
          availableAspectRatios={availableAspectRatios}
          onResetFilters={() =>
            setFilterState({
              searchQuery: "",
              selectedFolder: "ALL",
              selectedExtension: "ALL",
              minWidth: 0,
              aspectRatioFilter: "ALL",
              favoritesOnly: false,
              tagFilter: "",
            })
          }
          onClose={() => setShowFilterBar(false)}
        />
      )}

      {/* Main Content Workspace */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Folder Tree Sidebar */}
        <FolderTree
          currentFolder={selectedFolder}
          onSelectFolder={handleSelectFolder}
          onRemoveFolder={handleRemoveFolder}
          folders={subfolders}
          allImages={allImages}
          favoritesOnly={filterState.favoritesOnly}
          setFavoritesOnly={(val) =>
            setFilterState((prev) => ({ ...prev, favoritesOnly: val }))
          }
          activeTag={activeTag}
          setActiveTag={setActiveTag}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          onLocalFolderScan={handleLocalFolderScan}
          galleries={galleries}
          selectedGalleryId={selectedGalleryId}
          onSelectGallery={handleSelectGallery}
          onCreateGallery={handleCreateGallery}
          onDeleteGallery={handleDeleteGallery}
        />

        {/* Center Gallery View */}
        <GalleryView
          images={filteredImages}
          selectedImages={selectedImageIds}
          onToggleSelectImage={handleToggleSelectImage}
          onOpenLightbox={(img) => setLightboxImageId(img.id)}
          onOpenInspector={(img) => setInspectedImage(img)}
          onToggleFavorite={handleToggleFavorite}
          viewMode={viewMode}
          gridSize={gridSize}
          onDropLocalFolder={handleLocalFolderScan}
          galleries={galleries}
          selectedGalleryId={selectedGalleryId}
          allImages={allImages}
          onAddImagesToGallery={handleAddImagesToGallery}
          onRemoveImagesFromGallery={handleRemoveImagesFromGallery}
          onDeleteGallery={handleDeleteGallery}
        />

        {/* Right Inspector Panel */}
        {inspectedImage && (
          <InspectorPanel
            image={inspectedImage}
            onClose={() => setInspectedImage(null)}
            onUpdateImage={handleUpdateImage}
            onOpenLightbox={(img) => setLightboxImageId(img.id)}
            galleries={galleries}
            onToggleImageInGallery={handleToggleImageInGallery}
          />
        )}
      </div>

      {/* Floating Batch Multi-Select Action Bar */}
      <BatchToolBar
        selectedCount={selectedImageIds.length}
        selectedImageIds={selectedImageIds}
        totalCount={filteredImages.length}
        onSelectAll={handleSelectAll}
        onDeselectAll={handleDeselectAll}
        onBatchFavorite={handleBatchFavorite}
        onBatchSlideshow={handleBatchSlideshow}
        onExportFileList={handleExportFileList}
        galleries={galleries}
        selectedGalleryId={selectedGalleryId}
        onAddImagesToGallery={handleAddImagesToGallery}
        onRemoveImagesFromGallery={handleRemoveImagesFromGallery}
      />

      {/* Bottom Electron Window Status Bar */}
      <StatusBar
        totalCount={allImages.length}
        filteredCount={filteredImages.length}
        totalSizeFormatted={totalSizeFormatted}
        gridSize={gridSize}
        setGridSize={setGridSize}
        sortField={sortField}
        setSortField={setSortField}
        sortOrder={sortOrder}
        setSortOrder={setSortOrder}
      />

      {/* Fullscreen Interactive Lightbox & Slideshow */}
      {lightboxImageId && (
        <LightboxModal
          images={filteredImages.length > 0 ? filteredImages : allImages}
          currentImageId={lightboxImageId}
          onClose={() => {
            setLightboxImageId(null);
            setIsSlideshowPlaying(false);
          }}
          onSelectImageId={setLightboxImageId}
          isSlideshowPlaying={isSlideshowPlaying}
          setIsSlideshowPlaying={setIsSlideshowPlaying}
          slideshowIntervalSec={slideshowIntervalSec}
          setSlideshowIntervalSec={setSlideshowIntervalSec}
          onToggleFavorite={handleToggleFavorite}
        />
      )}
    </div>
  );
}
