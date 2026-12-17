import type {
  ActiveViewType,
  GalleryImageRelation,
  ImageCardItem,
  ImageTagRelation,
  SortOption,
} from '../../shared/types/domain.js';

export interface ImageFilterCriteria {
  allImages: ImageCardItem[];
  activeView: ActiveViewType;
  selectedFolderId: string | null;
  selectedFolderName: string | null;
  selectedSubfolderName: string | null;
  selectedGalleryId: string | null;
  selectedGalleryName: string | null;
  galleryRelations: GalleryImageRelation[];
  tagRelations: ImageTagRelation[];
  searchQuery: string;
  formatFilter?: string;
  tagFilters: string[];
  tagInputFilter: string;
  sortOption: SortOption;
}

export function selectFilteredImages(criteria: ImageFilterCriteria): ImageCardItem[] {
  const {
    allImages,
    activeView,
    selectedFolderId,
    selectedFolderName,
    selectedSubfolderName,
    selectedGalleryId,
    selectedGalleryName,
    galleryRelations,
    tagRelations,
    searchQuery,
    formatFilter,
    tagFilters,
    tagInputFilter,
    sortOption,
  } = criteria;

  let result: ImageCardItem[];

  if (activeView === 'favorites') {
    result = allImages.filter((img) => Boolean(img.isFavorite));
  } else if (activeView === 'all') {
    result = [...allImages];
  } else if (activeView === 'gallery' && (selectedGalleryName || selectedGalleryId)) {
    const normGalName = (selectedGalleryName || '').toLowerCase().trim();
    const normGalId = (selectedGalleryId || '').toLowerCase().trim();

    const matchingImageIds = new Set(
      galleryRelations
        .filter((r) => {
          const rName = (r.gallery_name || r.gallery_id || '').toLowerCase().trim();
          return (
            rName === normGalName || rName === normGalId || r.gallery_id === selectedGalleryId
          );
        })
        .map((r) => r.image_id)
        .filter(Boolean)
    );

    result = allImages.filter((img) => {
      const inArray = img.galleries?.some(
        (g) => g.toLowerCase().trim() === normGalName || g.toLowerCase().trim() === normGalId
      );
      return Boolean(inArray) || matchingImageIds.has(img.id);
    });
  } else if (selectedFolderName) {
    const normFolder = selectedFolderName.toLowerCase().trim();
    const normSubfolder = selectedSubfolderName ? selectedSubfolderName.toLowerCase().trim() : null;

    result = allImages.filter((img) => {
      const folderMatch =
        img.folderName.toLowerCase().trim() === normFolder || img.folderId === selectedFolderId;
      if (!folderMatch) return false;
      if (normSubfolder) {
        return img.subfolderName?.toLowerCase().trim() === normSubfolder;
      }
      return !img.subfolderName;
    });
  } else {
    result = [...allImages];
  }

  if (formatFilter && formatFilter !== 'ALL') {
    const fmt = formatFilter.toUpperCase();
    result = result.filter((img) => {
      const imgFmt = (img.format || '').toUpperCase();
      if (fmt === 'JPG') return imgFmt === 'JPG' || imgFmt === 'JPEG' || imgFmt === 'JFIF';
      return imgFmt === fmt;
    });
  }

  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase().trim();
    result = result.filter(
      (img) =>
        img.name.toLowerCase().includes(q) ||
        img.folderName?.toLowerCase().includes(q) ||
        img.subfolderName?.toLowerCase().includes(q) ||
        img.format?.toLowerCase().includes(q) ||
        img.dimensions?.toLowerCase().includes(q)
    );
  }

  const activeTags = [...tagFilters];
  if (activeTags.length === 0 && tagInputFilter) {
    activeTags.push(tagInputFilter);
  }

  if (activeTags.length > 0) {
    const taggedImageIds = new Set<string>();
    for (const rel of tagRelations) {
      if (rel.tag_name) {
        const relTag = rel.tag_name.toLowerCase().trim();
        if (activeTags.some((tf) => relTag.includes(tf))) {
          taggedImageIds.add(rel.image_id);
        }
      }
    }

    result = result.filter((img) => {
      if (taggedImageIds.has(img.id)) return true;
      if (img.tags?.some((t) => activeTags.some((tf) => t.toLowerCase().includes(tf)))) {
        return true;
      }
      return activeTags.some(
        (tf) =>
          img.name.toLowerCase().includes(tf) ||
          (img.folderName && img.folderName.toLowerCase().replace(/\s+/g, '').includes(tf)) ||
          (img.subfolderName && img.subfolderName.toLowerCase().replace(/\s+/g, '').includes(tf)) ||
          (img.format && img.format.toLowerCase() === tf)
      );
    });
  }

  return [...result].sort((a, b) => {
    switch (sortOption) {
      case 'name-desc':
        return b.name.localeCompare(a.name);
      case 'format':
        return a.format.localeCompare(b.format);
      case 'dimensions':
        return a.dimensions.localeCompare(b.dimensions);
      case 'name-asc':
      default:
        return a.name.localeCompare(b.name);
    }
  });
}

export function formatTotalByteSize(images: ImageCardItem[]): string {
  const bytes = images.reduce((sum, img) => sum + (img.sizeBytes || 0), 0);
  if (bytes === 0) {
    return images.length === 0 ? '0 KB' : `${images.length * 16} KB`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
