import type {
  ActiveViewType,
  GalleryImageRelation,
  ImageCardItem,
  ImageTagRelation,
  SortOption,
} from '../../shared/types/domain.js';
import { normalizeSubfolderPath } from '../../shared/utils/pathUtils.js';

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
  } else if (selectedFolderId || selectedFolderName) {
    const normFolder = (selectedFolderName || '').toLowerCase().trim();
    const normSubfolder = (normalizeSubfolderPath(selectedSubfolderName) || '').toLowerCase();

    result = allImages.filter((img) => {
      const folderMatch =
        selectedFolderId && img.folderId
          ? img.folderId === selectedFolderId
          : selectedFolderId && !img.folderId
            ? img.folderName.toLowerCase().trim() === normFolder
            : img.folderName.toLowerCase().trim() === normFolder;
      if (!folderMatch) return false;
      const imgSub = (normalizeSubfolderPath(img.subfolderName) || '').toLowerCase();
      if (normSubfolder) {
        return imgSub === normSubfolder;
      }
      return imgSub === '';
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
    let primary = 0;
    switch (sortOption) {
      case 'name-desc':
        primary = b.name.localeCompare(a.name, undefined, { sensitivity: 'base' });
        break;
      case 'format':
        primary =
          a.format.localeCompare(b.format, undefined, { sensitivity: 'base' }) ||
          a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        break;
      case 'dimensions': {
        const areaOf = (item: ImageCardItem): number => {
          if (item.width && item.height) return item.width * item.height;
          const m = item.dimensions?.match(/(\d+)\s*[×xX]\s*(\d+)/);
          return m ? Number(m[1]) * Number(m[2]) : 0;
        };
        primary =
          areaOf(b) - areaOf(a) ||
          (a.dimensions || '').localeCompare(b.dimensions || '', undefined, {
            sensitivity: 'base',
          }) ||
          a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        break;
      }
      case 'name-asc':
      default:
        primary = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        break;
    }
    return primary !== 0 ? primary : a.id.localeCompare(b.id);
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
