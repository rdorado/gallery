import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { getDb, type SqliteDb } from '../../../src/shared/database/db.js';
import type {
  CopyConflictInfo,
  CopyImagesRequest,
  CopyImagesResponse,
  CopyItemResult,
  DeleteImagesRequest,
  DeleteImagesResponse,
  DeleteItemResult,
  DetectedImageFormat,
  FileOpItemRef,
  FolderItem,
  ImageCardItem,
  SaveFormatCapability,
  SaveImageAsRequest,
  SaveImageAsResponse,
  SyncEventPayload,
} from '../../../src/shared/types/domain.js';
import { isPathInsideDirectory, normalizeCanonicalPath } from '../../../src/shared/utils/pathUtils.js';
import { getImagesBaseDir, resolveSafePath } from './fileScanner.js';
import { fileSystemSyncService } from './fileSystemSyncService.js';
import { folderRegistryService } from './folderRegistryService.js';
import { imageIndexService } from './imageIndexService.js';
import { thumbnailCacheService } from './thumbnailCacheService.js';
import { thumbnailTaskQueue } from './thumbnailTaskQueue.js';

export type TrashItemFn = (filePath: string) => Promise<void>;
export type SyncEmitFn = (event: SyncEventPayload) => void;

export interface FileOperationsOptions {
  db?: SqliteDb;
  trashItem?: TrashItemFn;
  onSyncEvent?: SyncEmitFn;
}

const activeCancellations = new Set<string>();

function canonicalKey(filePath: string): string {
  return normalizeCanonicalPath(path.resolve(filePath)) || path.resolve(filePath);
}

function formatFsError(err: unknown, targetPath: string): { code?: string; message: string } {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  switch (code) {
    case 'ENOSPC':
      return { code, message: `Not enough disk space to write "${targetPath}".` };
    case 'EROFS':
      return { code, message: `The drive containing "${targetPath}" is read-only.` };
    case 'EACCES':
    case 'EPERM':
      return { code, message: `Permission denied accessing "${targetPath}".` };
    case 'ENOENT':
    case 'ENOTDIR':
      return { code, message: `File or folder not found or disconnected: "${targetPath}".` };
    case 'EBUSY':
      return { code, message: `File is currently in use by another program: "${targetPath}".` };
    case 'EXDEV':
      return { code, message: `Cross-device move failed for "${targetPath}".` };
    default:
      return {
        code,
        message: err instanceof Error ? err.message : `Operation failed for "${targetPath}".`,
      };
  }
}

export function resolveItemDiskPath(item: FileOpItemRef): string | null {
  if (item.absolutePath && item.absolutePath.trim()) {
    return path.resolve(item.absolutePath.trim());
  }
  const rel = item.relativePath?.trim();
  if (rel && rel.startsWith('/images/')) {
    const segments = rel
      .slice('/images/'.length)
      .split('/')
      .filter(Boolean)
      .map((s) => {
        try {
          return decodeURIComponent(s);
        } catch {
          return s;
        }
      });
    try {
      return resolveSafePath(getImagesBaseDir(), ...segments);
    } catch {
      return null;
    }
  }
  if (item.folderName && item.name) {
    try {
      return resolveSafePath(getImagesBaseDir(), item.folderName, item.name);
    } catch {
      return null;
    }
  }
  return null;
}

function makeTempPath(destDir: string, baseName: string): string {
  const rand = crypto.randomBytes(6).toString('hex');
  const safeBase = baseName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 40) || 'file';
  return path.join(destDir, `.tmp-gallery-${safeBase}-${process.pid}-${rand}`);
}

function safeUnlinkTemp(tmpPath: string): void {
  try {
    if (fs.existsSync(tmpPath)) {
      fs.unlinkSync(tmpPath);
    }
  } catch {
    // Best-effort cleanup
  }
}

export function generateUniqueDestinationPath(destDir: string, desiredFileName: string): string {
  const parsed = path.parse(desiredFileName);
  const stem = parsed.name || 'image';
  const ext = parsed.ext || '';
  let candidate = path.join(destDir, `${stem}${ext}`);
  if (!fs.existsSync(candidate)) {
    return candidate;
  }
  let counter = 1;
  while (counter < 10000) {
    candidate = path.join(destDir, `${stem} (${counter})${ext}`);
    if (!fs.existsSync(candidate)) {
      return candidate;
    }
    counter += 1;
  }
  return path.join(destDir, `${stem} (${Date.now()})${ext}`);
}

function sanitizeOutputFileName(rawName: string): string {
  const base = path.basename(rawName.trim()).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
  if (!base || base === '.' || base === '..') {
    return 'image';
  }
  return base;
}

async function findOwningRegisteredFolder(
  targetPath: string,
  db: SqliteDb
): Promise<{ folder: FolderItem; diskPath: string; isLocalMediaRoot: boolean } | null> {
  const allFolders = await folderRegistryService.getRegisteredFolders(db);
  const resolvedTarget = path.resolve(targetPath);

  let best: { folder: FolderItem; diskPath: string; isLocalMediaRoot: boolean; depth: number } | null =
    null;

  for (const folder of allFolders) {
    const resolved = folderRegistryService.resolveDiskPath(folder);
    if (!resolved) continue;
    const absRoot = path.resolve(resolved.diskPath);
    if (!isPathInsideDirectory(resolvedTarget, absRoot, false)) continue;
    const depth = absRoot.length;
    if (!best || depth > best.depth) {
      best = { ...resolved, depth };
    }
  }

  return best
    ? {
        folder: best.folder,
        diskPath: best.diskPath,
        isLocalMediaRoot: best.isLocalMediaRoot,
      }
    : null;
}

async function indexDiskFileIfRegistered(
  filePath: string,
  db: SqliteDb,
  emit?: SyncEmitFn
): Promise<{ indexedImage?: ImageCardItem; folderId?: string; isReplacement?: boolean }> {
  const owner = await findOwningRegisteredFolder(filePath, db);
  if (!owner) return {};

  await imageIndexService.ensureFolderRow(owner.folder, db);
  const built = imageIndexService.buildImageFromDisk(
    filePath,
    owner.folder.id,
    owner.folder.name,
    owner.diskPath,
    owner.isLocalMediaRoot
  );
  if (!built) return {};

  const existing = await imageIndexService.getImageByPath(filePath, db);
  const targetId = existing?.id || built.id;
  if (existing) {
    thumbnailTaskQueue.cancelTasks([targetId]);
    await thumbnailCacheService.invalidateImage(targetId, db);
  }
  thumbnailTaskQueue.clearImageDeletedFlag(targetId);

  await imageIndexService.upsertImages(owner.folder.id, [{ ...built, id: targetId }], db);
  const hydrated = (await imageIndexService.getImageById(targetId, db)) || {
    ...built,
    id: targetId,
  };

  if (emit) {
    emit({
      type: existing ? 'file-modified' : 'file-added',
      folderId: owner.folder.id,
      folderName: owner.folder.name,
      imageId: hydrated.id,
      image: hydrated,
      thumbnailStatus: existing ? 'Invalidated' : hydrated.thumbnailStatus,
    });
  }

  return {
    indexedImage: hydrated,
    folderId: owner.folder.id,
    isReplacement: Boolean(existing),
  };
}

function detectFormatFromMagicBytes(buf: Buffer): DetectedImageFormat | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { format: 'JPEG', mimeType: 'image/jpeg', extension: '.jpg', source: 'magic-bytes' };
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { format: 'PNG', mimeType: 'image/png', extension: '.png', source: 'magic-bytes' };
  }
  if (
    buf.length >= 6 &&
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return { format: 'GIF', mimeType: 'image/gif', extension: '.gif', source: 'magic-bytes' };
  }
  if (buf.length >= 2 && buf[0] === 0x42 && buf[1] === 0x4d) {
    return { format: 'BMP', mimeType: 'image/bmp', extension: '.bmp', source: 'magic-bytes' };
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { format: 'WebP', mimeType: 'image/webp', extension: '.webp', source: 'magic-bytes' };
  }
  if (
    buf.length >= 4 &&
    ((buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||
      (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a))
  ) {
    return { format: 'TIFF', mimeType: 'image/tiff', extension: '.tiff', source: 'magic-bytes' };
  }
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brandWindow = buf.subarray(8, Math.min(buf.length, 32)).toString('ascii');
    if (brandWindow.includes('avif') || brandWindow.includes('avis')) {
      return { format: 'AVIF', mimeType: 'image/avif', extension: '.avif', source: 'magic-bytes' };
    }
    if (brandWindow.includes('heic') || brandWindow.includes('heix') || brandWindow.includes('hevc')) {
      return { format: 'HEIF', mimeType: 'image/heif', extension: '.heic', source: 'magic-bytes' };
    }
  }
  // SVG XML header check (text-based vector format)
  const textHead = buf
    .subarray(0, Math.min(buf.length, 512))
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trimStart();
  if (/^(?:<\?xml[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>/]/i.test(textHead)) {
    return { format: 'SVG', mimeType: 'image/svg+xml', extension: '.svg', source: 'magic-bytes' };
  }
  return null;
}

function normalizeSharpFormatLabel(fmt?: string): string {
  switch ((fmt || '').toLowerCase()) {
    case 'jpeg':
    case 'jpg':
      return 'JPEG';
    case 'png':
      return 'PNG';
    case 'webp':
      return 'WebP';
    case 'gif':
      return 'GIF';
    case 'tiff':
    case 'tif':
      return 'TIFF';
    case 'bmp':
      return 'BMP';
    case 'avif':
      return 'AVIF';
    case 'heif':
      return 'HEIF';
    case 'svg':
      return 'SVG';
    default:
      return fmt ? fmt.toUpperCase() : 'Unknown';
  }
}

export class FileOperationsService {
  private defaultTrashFn?: TrashItemFn;
  private defaultEmitFn?: SyncEmitFn;

  public configureDefaults(defaults: { trashItem?: TrashItemFn; onSyncEvent?: SyncEmitFn }): void {
    this.defaultTrashFn = defaults.trashItem;
    this.defaultEmitFn = defaults.onSyncEvent;
  }

  public cancelOperation(operationId: string): void {
    if (operationId) {
      activeCancellations.add(operationId);
    }
  }

  public async deleteImages(
    request: DeleteImagesRequest,
    options?: FileOperationsOptions
  ): Promise<DeleteImagesResponse> {
    const db = options?.db || (await getDb());
    const trashItem = options?.trashItem ?? this.defaultTrashFn;
    const emit = options?.onSyncEvent ?? this.defaultEmitFn;
    const allowPermanent = Boolean(request.allowPermanent);

    const succeeded: DeleteItemResult[] = [];
    const failed: DeleteItemResult[] = [];
    let trashUnavailableCount = 0;
    const affectedFolderIds = new Set<string>();

    const pathsToSuppress: string[] = [];
    for (const item of request.items || []) {
      const diskPath = resolveItemDiskPath(item);
      if (diskPath) pathsToSuppress.push(diskPath);
    }
    if (pathsToSuppress.length > 0) {
      fileSystemSyncService.suppressPaths(pathsToSuppress, 4000);
    }

    for (const item of request.items || []) {
      const diskPath = resolveItemDiskPath(item);
      if (!diskPath) {
        failed.push({
          id: item.id,
          name: item.name,
          success: false,
          errorCode: 'PATH_UNRESOLVED',
          errorMessage: `Unable to resolve disk path for "${item.name}".`,
        });
        continue;
      }

      try {
        const stat = fs.statSync(diskPath);
        if (!stat.isFile()) {
          failed.push({
            id: item.id,
            name: item.name,
            path: diskPath,
            success: false,
            errorCode: 'NOT_A_FILE',
            errorMessage: `"${diskPath}" is not a regular file.`,
          });
          continue;
        }
      } catch (err) {
        const info = formatFsError(err, diskPath);
        failed.push({
          id: item.id,
          name: item.name,
          path: diskPath,
          success: false,
          errorCode: info.code,
          errorMessage: info.message,
        });
        continue;
      }

      let deletedMethod: 'trash' | 'permanent' | null = null;
      if (!allowPermanent) {
        if (!trashItem) {
          trashUnavailableCount += 1;
          failed.push({
            id: item.id,
            name: item.name,
            path: diskPath,
            success: false,
            trashUnavailable: true,
            errorCode: 'TRASH_UNAVAILABLE',
            errorMessage:
              'System Trash is not available. Choose Permanent Delete explicitly if you wish to delete this file permanently.',
          });
          continue;
        }

        try {
          await trashItem(diskPath);
          deletedMethod = 'trash';
        } catch (err) {
          const info = formatFsError(err, diskPath);
          const isPermError =
            info.code === 'EACCES' || info.code === 'EPERM' || info.code === 'EROFS';
          if (isPermError) {
            failed.push({
              id: item.id,
              name: item.name,
              path: diskPath,
              success: false,
              errorCode: info.code,
              errorMessage: info.message,
            });
          } else {
            trashUnavailableCount += 1;
            failed.push({
              id: item.id,
              name: item.name,
              path: diskPath,
              success: false,
              trashUnavailable: true,
              errorCode: info.code || 'TRASH_FAILED',
              errorMessage: `Could not move "${item.name}" to Trash: ${info.message}`,
            });
          }
          continue;
        }
      } else {
        try {
          fs.unlinkSync(diskPath);
          deletedMethod = 'permanent';
        } catch (err) {
          const info = formatFsError(err, diskPath);
          failed.push({
            id: item.id,
            name: item.name,
            path: diskPath,
            success: false,
            errorCode: info.code,
            errorMessage: info.message,
          });
          continue;
        }
      }

      // Only update SQLite, thumbnail cache, and folder counts after confirmed disk deletion
      let folderId = item.folderId;
      try {
        const dbRow = await db.get<{ id: string; folder_id: string | null }>(
          'SELECT id, folder_id FROM images WHERE id = ?',
          item.id
        );
        const targetDbId = dbRow?.id || item.id;
        folderId = dbRow?.folder_id || folderId;

        thumbnailTaskQueue.markImageDeleted(targetDbId);
        await thumbnailCacheService.removeImageCacheEntries(targetDbId, db);
        await imageIndexService.deleteImageById(targetDbId, db);
        if (diskPath) {
          const byPathId = await imageIndexService.deleteImageByPath(diskPath, db);
          if (byPathId && byPathId !== targetDbId) {
            thumbnailTaskQueue.markImageDeleted(byPathId);
            await thumbnailCacheService.removeImageCacheEntries(byPathId, db);
          }
        }
      } catch {
        // Keep filesystem result authoritative even if auxiliary cleanup warns
      }

      if (folderId) {
        affectedFolderIds.add(folderId);
      }

      succeeded.push({
        id: item.id,
        name: item.name,
        path: diskPath,
        success: true,
        method: deletedMethod,
      });

      emit?.({
        type: 'file-deleted',
        folderId,
        folderName: item.folderName,
        imageId: item.id,
      });
    }

    let folders: FolderItem[] | undefined;
    if (succeeded.length > 0) {
      for (const fId of affectedFolderIds) {
        await folderRegistryService.refreshFolderTreeCounts(fId, db);
      }
      folders = await folderRegistryService.getRegisteredFolders(db);
      emit?.({
        type: 'folder-counts-updated',
        folders,
      });
    }

    return { succeeded, failed, trashUnavailableCount, folders };
  }

  public async copyImages(
    request: CopyImagesRequest,
    options?: FileOperationsOptions
  ): Promise<CopyImagesResponse> {
    const db = options?.db || (await getDb());
    const emit = options?.onSyncEvent ?? this.defaultEmitFn;
    const destDir = path.resolve(request.destinationDir || '');
    const opId = request.operationId;

    const copied: CopyItemResult[] = [];
    const skipped: CopyItemResult[] = [];
    const conflicts: CopyConflictInfo[] = [];
    const failed: CopyItemResult[] = [];
    const affectedFolderIds = new Set<string>();
    let cancelled = false;

    try {
      const stat = fs.statSync(destDir);
      if (!stat.isDirectory()) {
        throw Object.assign(new Error('Destination is not a directory.'), { code: 'ENOTDIR' });
      }
      fs.accessSync(destDir, fs.constants.W_OK);
    } catch (err) {
      const info = formatFsError(err, destDir);
      for (const item of request.items || []) {
        failed.push({
          id: item.id,
          name: item.name,
          status: 'failed',
          errorCode: info.code,
          errorMessage: info.message,
        });
      }
      return { cancelled: false, destinationDir: destDir, copied, skipped, conflicts, failed };
    }

    try {
      for (const item of request.items || []) {
        if (opId && activeCancellations.has(opId)) {
          cancelled = true;
          break;
        }

        const sourcePath = resolveItemDiskPath(item);
        if (!sourcePath) {
          failed.push({
            id: item.id,
            name: item.name,
            status: 'failed',
            errorCode: 'PATH_UNRESOLVED',
            errorMessage: `Unable to resolve source path for "${item.name}".`,
          });
          continue;
        }

        let sourceStat: fs.Stats;
        try {
          sourceStat = fs.statSync(sourcePath);
          if (!sourceStat.isFile()) {
            failed.push({
              id: item.id,
              name: item.name,
              sourcePath,
              status: 'failed',
              errorCode: 'NOT_A_FILE',
              errorMessage: `Source "${sourcePath}" is not a file.`,
            });
            continue;
          }
        } catch (err) {
          const info = formatFsError(err, sourcePath);
          failed.push({
            id: item.id,
            name: item.name,
            sourcePath,
            status: 'failed',
            errorCode: info.code,
            errorMessage: info.message,
          });
          continue;
        }

        const desiredName = sanitizeOutputFileName(path.basename(sourcePath) || item.name);
        let destPath = path.join(destDir, desiredName);
        const isSamePath = canonicalKey(sourcePath) === canonicalKey(destPath);
        const decision = request.perFileDecisions?.[item.id] ?? request.conflictStrategy;

        if (fs.existsSync(destPath)) {
          if (decision === 'cancel') {
            cancelled = true;
            break;
          }
          if (decision === 'skip') {
            skipped.push({
              id: item.id,
              name: item.name,
              sourcePath,
              destinationPath: destPath,
              status: 'skipped',
            });
            continue;
          }
          if (decision === 'keep-both') {
            destPath = generateUniqueDestinationPath(destDir, desiredName);
          } else if (decision === 'replace') {
            if (isSamePath) {
              failed.push({
                id: item.id,
                name: item.name,
                sourcePath,
                destinationPath: destPath,
                status: 'failed',
                errorCode: 'SAME_PATH',
                errorMessage: `Cannot replace "${item.name}" with itself. Choose "Keep both" or another destination folder.`,
              });
              continue;
            }
          } else {
            let destSizeBytes = 0;
            try {
              destSizeBytes = fs.statSync(destPath).size;
            } catch {
              destSizeBytes = 0;
            }
            conflicts.push({
              id: item.id,
              name: desiredName,
              sourcePath,
              destinationPath: destPath,
              sourceSizeBytes: sourceStat.size,
              destinationSizeBytes: destSizeBytes,
            });
            continue;
          }
        }

        const tmpPath = makeTempPath(destDir, path.basename(destPath));
        fileSystemSyncService.suppressPaths([destPath, tmpPath], 4000);

        try {
          fs.copyFileSync(sourcePath, tmpPath);
          const tmpStat = fs.statSync(tmpPath);
          if (tmpStat.size !== sourceStat.size) {
            throw new Error('Copied file size did not match source file size.');
          }
          fs.renameSync(tmpPath, destPath);
        } catch (err) {
          safeUnlinkTemp(tmpPath);
          const info = formatFsError(err, destPath);
          failed.push({
            id: item.id,
            name: item.name,
            sourcePath,
            destinationPath: destPath,
            status: 'failed',
            errorCode: info.code,
            errorMessage: info.message,
          });
          continue;
        }

        const indexed = await indexDiskFileIfRegistered(destPath, db, emit);
        if (indexed.folderId) {
          affectedFolderIds.add(indexed.folderId);
        }

        copied.push({
          id: item.id,
          name: path.basename(destPath),
          sourcePath,
          destinationPath: destPath,
          status: 'copied',
          indexedImage: indexed.indexedImage,
        });
      }
    } finally {
      if (opId) {
        activeCancellations.delete(opId);
      }
    }

    let folders: FolderItem[] | undefined;
    if (affectedFolderIds.size > 0) {
      for (const fId of affectedFolderIds) {
        await folderRegistryService.refreshFolderTreeCounts(fId, db);
      }
      folders = await folderRegistryService.getRegisteredFolders(db);
      emit?.({
        type: 'folder-counts-updated',
        folders,
      });
    }

    return { cancelled, destinationDir: destDir, copied, skipped, conflicts, failed, folders };
  }

  public async detectRealImageFormat(
    target: string | { id?: string; absolutePath?: string; relativePath?: string }
  ): Promise<DetectedImageFormat> {
    const filePath =
      typeof target === 'string'
        ? path.resolve(target)
        : resolveItemDiskPath({
            id: target.id || '',
            name: path.basename(target.absolutePath || target.relativePath || ''),
            absolutePath: target.absolutePath,
            relativePath: target.relativePath,
          });

    if (!filePath || !fs.existsSync(filePath)) {
      return { format: 'Unknown', source: 'unknown' };
    }

    let detected: DetectedImageFormat | null = null;
    let fd: number | null = null;
    try {
      const buf = Buffer.alloc(512);
      fd = fs.openSync(filePath, 'r');
      const bytesRead = fs.readSync(fd, buf, 0, 512, 0);
      detected = detectFormatFromMagicBytes(buf.subarray(0, bytesRead));
    } catch {
      return { format: 'Unknown', source: 'unknown' };
    } finally {
      if (fd !== null) {
        try {
          fs.closeSync(fd);
        } catch {
          // Ignore close error
        }
      }
    }

    // Probe header metadata via sharp (does NOT decode full pixel buffer) to confirm
    // format when magic bytes are ambiguous and to read alpha/animation properties.
    try {
      const meta = await sharp(filePath, { failOn: 'none' }).metadata();
      const pages = meta.pages ?? 1;
      const isAnimated = pages > 1;
      if (detected) {
        return {
          ...detected,
          width: meta.width,
          height: meta.height,
          hasAlpha: Boolean(meta.hasAlpha),
          isAnimated,
          pages,
        };
      }
      if (meta.format) {
        return {
          format: normalizeSharpFormatLabel(meta.format),
          extension: meta.format === 'jpeg' ? '.jpg' : `.${meta.format}`,
          mimeType: meta.format === 'svg' ? 'image/svg+xml' : `image/${meta.format}`,
          source: 'sharp-metadata',
          width: meta.width,
          height: meta.height,
          hasAlpha: Boolean(meta.hasAlpha),
          isAnimated,
          pages,
        };
      }
    } catch {
      if (detected) {
        return detected;
      }
    }

    return detected || { format: 'Unknown', source: 'unknown' };
  }

  public getSupportedSaveFormats(): SaveFormatCapability[] {
    const formats = sharp.format as unknown as Record<
      string,
      { output?: { file?: boolean } } | undefined
    >;
    const canWrite = (key: string): boolean => Boolean(formats[key]?.output?.file);

    return [
      {
        id: 'original',
        label: 'Original Format (Lossless Copy)',
        extension: '',
        lossy: false,
        supportsAlpha: true,
        supportsAnimation: true,
        available: true,
      },
      {
        id: 'jpeg',
        label: 'JPEG (.jpg)',
        extension: '.jpg',
        lossy: true,
        supportsAlpha: false,
        supportsAnimation: false,
        available: canWrite('jpeg'),
      },
      {
        id: 'png',
        label: 'PNG (.png)',
        extension: '.png',
        lossy: false,
        supportsAlpha: true,
        supportsAnimation: false,
        available: canWrite('png'),
      },
      {
        id: 'webp',
        label: 'WebP (.webp)',
        extension: '.webp',
        lossy: true,
        supportsAlpha: true,
        supportsAnimation: true,
        available: canWrite('webp'),
      },
      {
        id: 'tiff',
        label: 'TIFF (.tiff)',
        extension: '.tiff',
        lossy: false,
        supportsAlpha: true,
        supportsAnimation: false,
        available: canWrite('tiff'),
      },
      {
        id: 'gif',
        label: 'GIF (.gif)',
        extension: '.gif',
        lossy: true,
        supportsAlpha: true,
        supportsAnimation: true,
        available: canWrite('gif'),
      },
      {
        id: 'avif',
        label: 'AVIF (.avif)',
        extension: '.avif',
        lossy: true,
        supportsAlpha: true,
        supportsAnimation: false,
        available: canWrite('heif'),
      },
    ];
  }

  public async saveImageAs(
    request: SaveImageAsRequest,
    options?: FileOperationsOptions
  ): Promise<SaveImageAsResponse> {
    const db = options?.db || (await getDb());
    const emit = options?.onSyncEvent ?? this.defaultEmitFn;
    const warnings: string[] = [];

    const sourcePath = resolveItemDiskPath(request.sourceImage);
    if (!sourcePath || !fs.existsSync(sourcePath)) {
      return {
        success: false,
        warnings,
        errorCode: 'ENOENT',
        errorMessage: `Source image not found: "${sourcePath || request.sourceImage.name}".`,
      };
    }

    const destDir = path.resolve(request.destinationDir || '');
    try {
      const stat = fs.statSync(destDir);
      if (!stat.isDirectory()) {
        throw Object.assign(new Error('Destination is not a directory.'), { code: 'ENOTDIR' });
      }
      fs.accessSync(destDir, fs.constants.W_OK);
    } catch (err) {
      const info = formatFsError(err, destDir);
      return {
        success: false,
        warnings,
        errorCode: info.code,
        errorMessage: info.message,
      };
    }

    const supported = this.getSupportedSaveFormats();
    const targetCap = supported.find((f) => f.id === request.outputFormat);
    if (!targetCap || !targetCap.available) {
      return {
        success: false,
        warnings,
        errorCode: 'UNSUPPORTED_FORMAT',
        errorMessage: `Output format "${request.outputFormat}" is not supported by the installed image engine.`,
      };
    }

    const srcInfo = await this.detectRealImageFormat(sourcePath);
    const cleanedName = sanitizeOutputFileName(request.fileName || request.sourceImage.name);
    const parsedName = path.parse(cleanedName);
    const finalExt =
      request.outputFormat === 'original'
        ? parsedName.ext || path.extname(sourcePath) || srcInfo.extension || ''
        : targetCap.extension;
    const finalFileName = `${parsedName.name || 'image'}${finalExt}`;
    const destPath = path.join(destDir, finalFileName);
    const isOriginalFile = canonicalKey(sourcePath) === canonicalKey(destPath);

    if (request.outputFormat !== 'original') {
      if (targetCap.lossy) {
        warnings.push(`${targetCap.label} uses lossy compression; re-encoding may reduce image quality.`);
      }
      if (srcInfo.hasAlpha && !targetCap.supportsAlpha) {
        warnings.push(`${targetCap.label} does not support transparency; transparent areas will be flattened.`);
      }
      if (srcInfo.isAnimated && !targetCap.supportsAnimation) {
        warnings.push(`${targetCap.label} does not support animation; only the first frame will be saved.`);
      }
    }

    if (fs.existsSync(destPath) && !request.confirmOverwrite) {
      return {
        success: false,
        requiresOverwriteConfirmation: true,
        isOriginalFile,
        destinationPath: destPath,
        warnings,
      };
    }

    const tmpPath = makeTempPath(destDir, finalFileName);
    fileSystemSyncService.suppressPaths([destPath, tmpPath], 5000);
    const quality = Math.max(1, Math.min(100, Math.round(request.quality ?? 90)));

    try {
      if (request.outputFormat === 'original') {
        if (!isOriginalFile) {
          fs.copyFileSync(sourcePath, tmpPath);
          const srcSize = fs.statSync(sourcePath).size;
          if (fs.statSync(tmpPath).size !== srcSize) {
            throw new Error('Copied image size did not match source.');
          }
          fs.renameSync(tmpPath, destPath);
        } else {
          // Confirmed overwrite of original with original format is a lossless no-op
          const stat = fs.statSync(sourcePath);
          return {
            success: true,
            destinationPath: destPath,
            outputFormat: srcInfo.format,
            sizeBytes: stat.size,
            warnings,
          };
        }
      } else {
        const useAnimated =
          Boolean(srcInfo.isAnimated) && targetCap.supportsAnimation;
        let pipeline = sharp(sourcePath, { animated: useAnimated, failOn: 'none' })
          .rotate()
          .withMetadata();

        switch (request.outputFormat) {
          case 'jpeg':
            pipeline = pipeline.flatten({ background: '#ffffff' }).jpeg({ quality, mozjpeg: true });
            break;
          case 'png':
            pipeline = pipeline.png({ compressionLevel: 6 });
            break;
          case 'webp':
            pipeline = pipeline.webp({ quality });
            break;
          case 'tiff':
            pipeline = pipeline.tiff({ quality });
            break;
          case 'gif':
            pipeline = pipeline.gif();
            break;
          case 'avif':
            pipeline = pipeline.avif({ quality });
            break;
        }

        await pipeline.toFile(tmpPath);

        const outStat = fs.statSync(tmpPath);
        if (outStat.size === 0) {
          throw new Error('Encoded output file was empty.');
        }
        // Validate encoded output header before replacing destination
        await sharp(tmpPath).metadata();

        fs.renameSync(tmpPath, destPath);
      }
    } catch (err) {
      safeUnlinkTemp(tmpPath);
      const info = formatFsError(err, destPath);
      return {
        success: false,
        warnings,
        errorCode: info.code,
        errorMessage: info.message,
      };
    }

    const finalStat = fs.statSync(destPath);
    const indexed = await indexDiskFileIfRegistered(destPath, db, emit);
    let folders: FolderItem[] | undefined;
    if (indexed.folderId) {
      await folderRegistryService.refreshFolderTreeCounts(indexed.folderId, db);
      folders = await folderRegistryService.getRegisteredFolders(db);
      emit?.({
        type: 'folder-counts-updated',
        folders,
      });
    }

    return {
      success: true,
      destinationPath: destPath,
      outputFormat:
        request.outputFormat === 'original'
          ? srcInfo.format
          : normalizeSharpFormatLabel(request.outputFormat),
      sizeBytes: finalStat.size,
      warnings,
      indexedImage: indexed.indexedImage,
      folders,
    };
  }
}

export const fileOperationsService = new FileOperationsService();
