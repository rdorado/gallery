import fs from 'fs';
import path from 'path';
import type {
  DirectoryImportResult,
  FolderItem,
  ImageCardItem,
  SubfolderItem,
  UploadFilePayload,
} from '../../../src/shared/types/domain.js';
import {
  isPathInsideDirectory,
  makeStableImageId,
  makeStableSubfolderId,
  normalizeSubfolderPath,
} from '../../../src/shared/utils/pathUtils.js';
import { classifyFilesystemError } from './snapEnvironment.js';

export const SUPPORTED_IMAGE_EXTENSIONS = new Set([
  '.svg',
  '.jpg',
  '.jpeg',
  '.jfif',
  '.png',
  '.webp',
  '.gif',
  '.avif',
]);

let configuredImagesBaseDir: string | null = null;

export function configureImagesBaseDir(dirPath: string): void {
  if (dirPath && dirPath.trim()) {
    configuredImagesBaseDir = path.resolve(dirPath.trim());
  }
}

export function getImagesBaseDir(customBaseDir?: string): string {
  return (
    customBaseDir ||
    configuredImagesBaseDir ||
    process.env.IMAGES_BASE_DIR ||
    path.resolve(process.cwd(), 'src', 'assets', 'images')
  );
}

/**
 * Resolves a user-supplied path inside `baseDir` and rejects path traversal attempts.
 */
export function resolveSafePath(baseDir: string, ...segments: string[]): string {
  const resolvedBase = path.resolve(baseDir);
  const cleanedSegments = segments
    .filter(Boolean)
    .map((segment) => segment.replace(/\0/g, '').trim())
    .filter(Boolean);

  const candidate = path.resolve(resolvedBase, ...cleanedSegments);
  const isWindows = process.platform === 'win32';
  const normBase = isWindows ? resolvedBase.toLowerCase() : resolvedBase;
  const normCandidate = isWindows ? candidate.toLowerCase() : candidate;
  const basePrefix = normBase.endsWith(path.sep) ? normBase : normBase + path.sep;

  if (normCandidate !== normBase && !normCandidate.startsWith(basePrefix)) {
    throw new Error('Access denied: path escapes allowed media root');
  }
  return candidate;
}

export function sanitizeFileName(rawName: string): string {
  const normalized = rawName.replace(/\0/g, '').replace(/\\/g, '/');
  const base = path.posix.basename(normalized).trim();
  if (!base || base === '.' || base === '..') {
    throw new Error('Invalid file name');
  }
  return base;
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function parseQuickDimensions(
  filePath: string,
  ext: string
): { width?: number; height?: number; dimensions: string } {
  try {
    if (ext === '.svg') {
      const fd = fs.openSync(filePath, 'r');
      const buf = Buffer.alloc(1024);
      const bytesRead = fs.readSync(fd, buf, 0, 1024, 0);
      fs.closeSync(fd);
      const head = buf.toString('utf8', 0, bytesRead);
      const vbMatch = head.match(/viewBox\s*=\s*["'][\d.\s-]+?([\d.]+)\s+([\d.]+)["']/i);
      if (vbMatch) {
        const width = Math.round(Number(vbMatch[1]));
        const height = Math.round(Number(vbMatch[2]));
        if (width > 0 && height > 0) {
          return { width, height, dimensions: `${width}×${height}` };
        }
      }
      return { dimensions: 'Vector SVG' };
    }

    if (ext === '.png') {
      const fd = fs.openSync(filePath, 'r');
      const buf = Buffer.alloc(24);
      const bytesRead = fs.readSync(fd, buf, 0, 24, 0);
      fs.closeSync(fd);
      if (bytesRead >= 24 && buf.toString('ascii', 1, 4) === 'PNG') {
        const width = buf.readUInt32BE(16);
        const height = buf.readUInt32BE(20);
        if (width > 0 && height > 0) {
          return { width, height, dimensions: `${width}×${height}` };
        }
      }
    }
  } catch {
    // Fallback to standard placeholder on unreadable headers
  }
  return { dimensions: ext === '.svg' ? 'Vector SVG' : '1920×1080' };
}

/**
 * Reads PNG IHDR or SVG viewBox dimensions synchronously from small header slices
 * without loading entire image buffers into memory.
 */
export function readQuickDimensions(filePath: string, ext: string): string {
  return parseQuickDimensions(filePath, ext).dimensions;
}

export function scanSubfoldersFromDisk(
  currentDir: string,
  parentPathParts: string[],
  rootScopeId?: string,
  relativeSubParts: string[] = [],
  excludedSubtreeRoots: string[] = []
): { subfolders: SubfolderItem[]; totalCount: number; directCount: number } {
  if (!fs.existsSync(currentDir)) {
    return { subfolders: [], totalCount: 0, directCount: 0 };
  }

  let totalCount = 0;
  let directCount = 0;
  const subfolders: SubfolderItem[] = [];
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  const effectiveScope = rootScopeId || parentPathParts[0] || '';

  for (const entry of entries) {
    if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (SUPPORTED_IMAGE_EXTENSIONS.has(ext)) {
        directCount++;
        totalCount++;
      }
    } else if (entry.isDirectory()) {
      const childDir = path.join(currentDir, entry.name);
      if (
        excludedSubtreeRoots.some((exRoot) => isPathInsideDirectory(childDir, exRoot, true))
      ) {
        continue;
      }
      const nextParts = [...parentPathParts, entry.name];
      const nextRelParts = [...relativeSubParts, entry.name];
      const childRes = scanSubfoldersFromDisk(
        childDir,
        nextParts,
        effectiveScope,
        nextRelParts,
        excludedSubtreeRoots
      );
      totalCount += childRes.totalCount;

      subfolders.push({
        id: makeStableSubfolderId(effectiveScope, nextRelParts),
        name: entry.name,
        path: normalizeSubfolderPath(nextRelParts.join('/')) || entry.name,
        itemCount: childRes.totalCount,
        expanded: true,
        subfolders: childRes.subfolders.length > 0 ? childRes.subfolders : undefined,
      });
    }
  }

  return { subfolders, totalCount, directCount };
}

export function scanFoldersFromDisk(customBaseDir?: string): FolderItem[] {
  const baseDir = getImagesBaseDir(customBaseDir);
  if (!fs.existsSync(baseDir)) return [];

  const entries = fs.readdirSync(baseDir, { withFileTypes: true });
  const folders: FolderItem[] = [];

  for (const entry of entries) {
    if (entry.isDirectory()) {
      const folderName = entry.name;
      const folderDir = resolveSafePath(baseDir, folderName);
      const subResult = scanSubfoldersFromDisk(folderDir, [folderName]);

      folders.push({
        id: `f-${folderName}`.replace(/[^a-zA-Z0-9-]/g, '_'),
        name: folderName,
        path: `/local/${folderName}`,
        itemCount: subResult.totalCount,
        expanded: true,
        subfolders: subResult.subfolders,
      });
    }
  }

  return folders;
}

export function scanImagesFromDisk(
  targetFolder?: string,
  targetSubfolder?: string,
  customBaseDir?: string
): ImageCardItem[] {
  const baseDir = getImagesBaseDir(customBaseDir);
  const results: ImageCardItem[] = [];

  if (!fs.existsSync(baseDir)) {
    fs.mkdirSync(baseDir, { recursive: true });
  }

  if (targetFolder) {
    const safeSegments = targetSubfolder ? [targetFolder, targetSubfolder] : [targetFolder];
    const targetDir = resolveSafePath(baseDir, ...safeSegments);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
  }

  function walk(currentDir: string, relativePathParts: string[]): void {
    if (!fs.existsSync(currentDir)) return;
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, [...relativePathParts, entry.name]);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!SUPPORTED_IMAGE_EXTENSIONS.has(ext)) continue;

        if (
          relativePathParts.length === 0 &&
          (entry.name.includes('icon') || entry.name.includes('app_icon'))
        ) {
          continue;
        }

        const folderName = relativePathParts[0] || 'General';
        const subfolderName =
          relativePathParts.length > 1 ? relativePathParts.slice(1).join('/') : undefined;
        const relativeUrlPath = ['images', ...relativePathParts, entry.name].join('/');
        const id = `img-${relativePathParts.join('-')}-${entry.name}`.replace(/[^a-zA-Z0-9-]/g, '_');

        let sizeBytes = 0;
        let mtimeMs = 0;
        let modified: string | undefined;
        try {
          const stat = fs.statSync(fullPath);
          sizeBytes = stat.size;
          mtimeMs = stat.mtimeMs;
          modified = stat.mtime.toISOString();
        } catch {
          // Ignore stat failures on transient files
        }

        const parsedDims = parseQuickDimensions(fullPath, ext);
        results.push({
          id,
          name: entry.name,
          folderName,
          subfolderName,
          src: `/${relativeUrlPath}`,
          absolutePath: fullPath,
          relativePath: `/${relativeUrlPath}`,
          extension: ext,
          dimensions: parsedDims.dimensions,
          width: parsedDims.width,
          height: parsedDims.height,
          format: ext.replace('.', '').toUpperCase(),
          sizeBytes,
          mtimeMs,
          size: sizeBytes > 0 ? formatByteSize(sizeBytes) : undefined,
          modified,
          indexingStatus: 'Indexed',
          isFavorite: false,
        });
      }
    }
  }

  walk(baseDir, []);

  let filtered = results;
  if (targetFolder) {
    const tf = targetFolder.toLowerCase().trim();
    filtered = filtered.filter((img) => img.folderName.toLowerCase().trim() === tf);
    if (targetSubfolder) {
      const tsf = (normalizeSubfolderPath(targetSubfolder) || '').toLowerCase();
      filtered = filtered.filter(
        (img) =>
          Boolean(img.subfolderName) &&
          (normalizeSubfolderPath(img.subfolderName) || '').toLowerCase() === tsf
      );
    } else {
      filtered = filtered.filter((img) => !img.subfolderName);
    }
  }

  return filtered;
}

export function deleteFolderFromDisk(folderName: string, customBaseDir?: string): boolean {
  const baseDir = getImagesBaseDir(customBaseDir);
  const folderDir = resolveSafePath(baseDir, folderName);
  if (folderDir !== path.resolve(baseDir) && fs.existsSync(folderDir)) {
    fs.rmSync(folderDir, { recursive: true, force: true });
    return true;
  }
  return false;
}

export function saveUploadedImages(
  folder: string | undefined,
  subfolder: string | undefined,
  files: UploadFilePayload[],
  customBaseDir?: string
): ImageCardItem[] {
  const baseDir = getImagesBaseDir(customBaseDir);
  const distBaseDir = path.resolve(process.cwd(), 'dist', 'assets', 'images');
  const hasDist = fs.existsSync(path.resolve(process.cwd(), 'dist'));
  const targetFolder = folder?.trim() || 'General';
  const uploadedImages: ImageCardItem[] = [];

  for (const file of files) {
    if (!file.name || !file.data) continue;

    const safeName = sanitizeFileName(file.name);
    const effectiveSubfolder = normalizeSubfolderPath(file.subfolder || subfolder || '') || '';
    const subSegments = effectiveSubfolder ? effectiveSubfolder.split('/').filter(Boolean) : [];
    const destSegments = [targetFolder, ...subSegments];
    const destDir = resolveSafePath(baseDir, ...destSegments);

    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true });
    }

    const filePath = resolveSafePath(destDir, safeName);
    let base64Data = file.data;
    if (base64Data.includes(';base64,')) {
      base64Data = base64Data.split(';base64,')[1];
    }

    const buffer = Buffer.from(base64Data, 'base64');
    fs.writeFileSync(filePath, buffer);

    if (hasDist && !customBaseDir) {
      const distDestDir = resolveSafePath(distBaseDir, ...destSegments);
      if (!fs.existsSync(distDestDir)) {
        fs.mkdirSync(distDestDir, { recursive: true });
      }
      fs.writeFileSync(resolveSafePath(distDestDir, safeName), buffer);
    }

    const ext = path.extname(safeName).toLowerCase();
    const normalizedSub = subSegments.join('/');
    const relativeUrlPath = normalizedSub
      ? ['images', targetFolder, ...subSegments, safeName].join('/')
      : ['images', targetFolder, safeName].join('/');
    const idParts = normalizedSub ? [targetFolder, ...subSegments, safeName] : [targetFolder, safeName];
    const id = `img-${idParts.join('-')}`.replace(/[^a-zA-Z0-9-]/g, '_');

    let mtimeMs = Date.now();
    let modified: string | undefined;
    try {
      const stat = fs.statSync(filePath);
      mtimeMs = stat.mtimeMs;
      modified = stat.mtime.toISOString();
    } catch {
      // Ignore stat fallback errors
    }

    const parsedDims = parseQuickDimensions(filePath, ext);

    uploadedImages.push({
      id,
      name: safeName,
      folderName: targetFolder,
      subfolderName: normalizedSub || undefined,
      src: `/${relativeUrlPath}`,
      absolutePath: path.resolve(filePath),
      relativePath: `/${relativeUrlPath}`,
      extension: ext,
      dimensions: parsedDims.dimensions,
      width: parsedDims.width,
      height: parsedDims.height,
      format: ext.replace('.', '').toUpperCase(),
      sizeBytes: buffer.length,
      mtimeMs,
      size: formatByteSize(buffer.length),
      modified,
      indexingStatus: 'Indexed',
      isFavorite: false,
    });
  }

  return uploadedImages;
}

/**
 * Imports an external directory chosen via Electron's native open dialog
 * by scanning its tree and returning normalized metadata.
 */
export function scanExternalDirectory(
  selectedRootPath: string,
  excludedSubtreeRoots: string[] = []
): DirectoryImportResult {
  const resolvedRoot = path.resolve(selectedRootPath);
  try {
    fs.readdirSync(resolvedRoot);
  } catch (err: unknown) {
    const diagnosis = classifyFilesystemError(resolvedRoot, err);
    const wrapped = new Error(diagnosis.message) as NodeJS.ErrnoException;
    if (diagnosis.code) wrapped.code = diagnosis.code;
    throw wrapped;
  }

  const folderName = path.basename(resolvedRoot) || 'Imported Folder';
  const subResult = scanSubfoldersFromDisk(
    resolvedRoot,
    [folderName],
    resolvedRoot,
    [],
    excludedSubtreeRoots
  );
  const images: ImageCardItem[] = [];

  function collectImages(currentDir: string, relativeParts: string[]): void {
    if (!fs.existsSync(currentDir)) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (
          excludedSubtreeRoots.some((exRoot) => isPathInsideDirectory(fullPath, exRoot, true))
        ) {
          continue;
        }
        collectImages(fullPath, [...relativeParts, entry.name]);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!SUPPORTED_IMAGE_EXTENSIONS.has(ext)) continue;

        const subfolderName =
          relativeParts.length > 0
            ? normalizeSubfolderPath(relativeParts.join('/')) || undefined
            : undefined;
        let stat: fs.Stats;
        try {
          stat = fs.statSync(fullPath);
        } catch {
          continue;
        }
        const parsedDims = parseQuickDimensions(fullPath, ext);
        const relPath = [...relativeParts, entry.name].join('/');
        images.push({
          id: makeStableImageId('img-ext', resolvedRoot, relPath, entry.name),
          name: entry.name,
          folderName,
          subfolderName,
          src: `media://external/${encodeURIComponent(fullPath)}`,
          absolutePath: fullPath,
          relativePath: relPath,
          extension: ext,
          dimensions: parsedDims.dimensions,
          width: parsedDims.width,
          height: parsedDims.height,
          format: ext.replace('.', '').toUpperCase(),
          sizeBytes: stat.size,
          mtimeMs: stat.mtimeMs,
          size: formatByteSize(stat.size),
          modified: stat.mtime.toISOString(),
          indexingStatus: 'Indexed',
          isFavorite: false,
        });
      }
    }
  }

  collectImages(resolvedRoot, []);

  return {
    folderName,
    rootPath: resolvedRoot,
    subfolders: subResult.subfolders,
    directFileCount: subResult.directCount,
    images,
  };
}
