import type { FSWatcher } from 'chokidar';
import fs from 'fs';
import path from 'path';
import { getDb, type SqliteDb } from '../../../src/shared/database/db.js';
import type {
  FolderItem,
  ImageCardItem,
  ReconciliationSummary,
  SyncEventPayload,
} from '../../../src/shared/types/domain.js';
import { SUPPORTED_IMAGE_EXTENSIONS } from './fileScanner.js';
import { folderRegistryService, type ResolvedFolderRoot } from './folderRegistryService.js';
import { imageIndexService, type IndexedImageRow } from './imageIndexService.js';
import { thumbnailCacheService } from './thumbnailCacheService.js';
import { thumbnailTaskQueue } from './thumbnailTaskQueue.js';
import { isPathInsideDirectory } from '../../../src/shared/utils/pathUtils.js';
import { classifyFilesystemError } from './snapEnvironment.js';

export type SyncListener = (event: SyncEventPayload) => void;

type ChokidarModule = typeof import('chokidar');

let chokidarLoaderPromise: Promise<ChokidarModule> | null = null;
const nativeDynamicImport = new Function(
  'specifier',
  'return import(specifier);'
) as (specifier: string) => Promise<ChokidarModule>;

async function loadChokidar(): Promise<ChokidarModule> {
  if (!chokidarLoaderPromise) {
    chokidarLoaderPromise = nativeDynamicImport('chokidar').catch((err) => {
      chokidarLoaderPromise = null;
      throw err;
    });
  }
  const mod = await chokidarLoaderPromise;
  // Support both ESM default export and direct namespace shape
  return (mod.default ? (mod as ChokidarModule) : mod);
}

interface QueuedFsEvent {
  kind: 'add' | 'change' | 'unlink' | 'addDir' | 'unlinkDir';
  filePath: string;
}

interface WatcherContext {
  folderId: string;
  folderName: string;
  diskPath: string;
  isLocalMediaRoot: boolean;
  watcher: FSWatcher;
  pendingEvents: QueuedFsEvent[];
  flushTimer: ReturnType<typeof setTimeout> | null;
  flushChain: Promise<void>;
  stopped: boolean;
}

interface WalkResult {
  images: ImageCardItem[];
  hadReadError: boolean;
  rootUnreadable: boolean;
  rootError?: unknown;
  unreadableDirs: string[];
}

function isPathEffectivelyMissing(filePath: string): boolean {
  try {
    fs.statSync(filePath);
    return false;
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    return code === 'ENOENT' || code === 'ENOTDIR';
  }
}

function isPathUnderDir(candidatePath: string, dirPath: string): boolean {
  const isWindows = process.platform === 'win32';
  const normCandidate = isWindows
    ? path.resolve(candidatePath).toLowerCase()
    : path.resolve(candidatePath);
  const normDir = isWindows ? path.resolve(dirPath).toLowerCase() : path.resolve(dirPath);
  const prefix = normDir.endsWith(path.sep) ? normDir : normDir + path.sep;
  return normCandidate === normDir || normCandidate.startsWith(prefix);
}

function walkImagesInDirectory(
  rootDir: string,
  folderId: string,
  folderName: string,
  isLocalMediaRoot: boolean,
  excludedSubtreeRoots: string[] = []
): WalkResult {
  const images: ImageCardItem[] = [];
  const unreadableDirs: string[] = [];
  let hadReadError = false;
  let rootUnreadable = false;
  let rootError: unknown;

  try {
    const rootStat = fs.statSync(rootDir);
    if (!rootStat.isDirectory()) {
      return { images, hadReadError: true, rootUnreadable: true, unreadableDirs: [rootDir] };
    }
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { images, hadReadError: false, rootUnreadable: false, unreadableDirs };
    }
    return {
      images,
      hadReadError: true,
      rootUnreadable: true,
      rootError: err,
      unreadableDirs: [rootDir],
    };
  }

  function walk(dir: string): void {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') {
        hadReadError = true;
        unreadableDirs.push(path.resolve(dir));
        if (path.resolve(dir) === path.resolve(rootDir)) {
          rootUnreadable = true;
          rootError = err;
        }
      }
      return;
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (
          excludedSubtreeRoots.some((exRoot) => isPathInsideDirectory(fullPath, exRoot, true))
        ) {
          continue;
        }
        walk(fullPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!SUPPORTED_IMAGE_EXTENSIONS.has(ext)) continue;

        const built = imageIndexService.buildImageFromDisk(
          fullPath,
          folderId,
          folderName,
          rootDir,
          isLocalMediaRoot
        );
        if (built) images.push(built);
      }
    }
  }

  walk(rootDir);
  return { images, hadReadError, rootUnreadable, rootError, unreadableDirs };
}

export class FileSystemSyncService {
  private watchers = new Map<string, WatcherContext>();
  private pendingWatcherStarts = new Map<string, { diskPath: string; cancelled: boolean }>();
  private suppressedPaths = new Map<string, number>();
  private listeners = new Set<SyncListener>();
  private debounceMs = 300;
  private customDb?: SqliteDb;
  private chokidarLoader?: () => Promise<ChokidarModule>;

  public suppressPaths(paths: string[], ttlMs = 3000): void {
    const expiresAt = Date.now() + Math.max(250, ttlMs);
    for (const p of paths) {
      if (!p) continue;
      const key =
        process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p);
      this.suppressedPaths.set(key, expiresAt);
    }
  }

  private isPathSuppressed(filePath: string): boolean {
    const now = Date.now();
    const key =
      process.platform === 'win32'
        ? path.resolve(filePath).toLowerCase()
        : path.resolve(filePath);
    const expiresAt = this.suppressedPaths.get(key);
    if (!expiresAt) return false;
    if (now > expiresAt) {
      this.suppressedPaths.delete(key);
      return false;
    }
    return true;
  }

  public setDebounceMs(ms: number): void {
    this.debounceMs = Math.max(20, ms);
  }

  public setDatabase(db?: SqliteDb): void {
    this.customDb = db;
  }

  public setChokidarLoader(loader?: () => Promise<ChokidarModule>): void {
    this.chokidarLoader = loader;
  }

  public subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifiedPermissionErrors = new Set<string>();

  private emitPermissionDeniedIfNeeded(
    folderId: string,
    folderName: string,
    targetPath: string,
    err: unknown
  ): void {
    const diagnosis = classifyFilesystemError(targetPath, err);
    if (!diagnosis.isPermissionDenied) return;
    const dedupeKey = `${folderId}:${path.resolve(targetPath)}:${diagnosis.code || ''}`;
    if (this.notifiedPermissionErrors.has(dedupeKey)) return;
    this.notifiedPermissionErrors.add(dedupeKey);
    this.emit({
      type: 'permission-denied',
      folderId,
      folderName,
      path: targetPath,
      errorMessage: diagnosis.message,
    });
  }

  private emit(payload: SyncEventPayload): void {
    for (const listener of this.listeners) {
      try {
        listener(payload);
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  public startWatchingFolder(resolved: ResolvedFolderRoot): Promise<void> {
    const { folder, diskPath, isLocalMediaRoot } = resolved;
    const resolvedDiskPath = path.resolve(diskPath);

    if (this.watchers.has(folder.id)) {
      const existing = this.watchers.get(folder.id)!;
      if (path.resolve(existing.diskPath) === resolvedDiskPath) {
        return Promise.resolve();
      }
      this.stopWatchingFolder(folder.id);
    }

    const pending = this.pendingWatcherStarts.get(folder.id);
    if (pending && pending.diskPath === resolvedDiskPath && !pending.cancelled) {
      return Promise.resolve();
    }
    if (pending) {
      pending.cancelled = true;
    }

    if (!fs.existsSync(resolvedDiskPath)) return Promise.resolve();

    const token = { diskPath: resolvedDiskPath, cancelled: false };
    this.pendingWatcherStarts.set(folder.id, token);

    const loader = this.chokidarLoader || loadChokidar;
    return loader()
      .then((chokidarMod) => {
        if (token.cancelled || this.pendingWatcherStarts.get(folder.id) !== token) {
          return;
        }
        this.pendingWatcherStarts.delete(folder.id);
        if (!fs.existsSync(resolvedDiskPath)) return;

        const watchFn =
          typeof chokidarMod.watch === 'function'
            ? chokidarMod.watch
            : chokidarMod.default?.watch;
        if (typeof watchFn !== 'function') {
          throw new Error('Chokidar watch() export unavailable');
        }

        const watcher = watchFn(resolvedDiskPath, {
          ignoreInitial: true,
          persistent: false,
          ignored: /(^|[\/\\])\../,
          awaitWriteFinish: {
            stabilityThreshold: 120,
            pollInterval: 40,
          },
        });

        const ctx: WatcherContext = {
          folderId: folder.id,
          folderName: folder.name,
          diskPath: resolvedDiskPath,
          isLocalMediaRoot,
          watcher,
          pendingEvents: [],
          flushTimer: null,
          flushChain: Promise.resolve(),
          stopped: false,
        };

        const scheduleFlush = () => {
          if (ctx.stopped) return;
          if (ctx.flushTimer) {
            clearTimeout(ctx.flushTimer);
          }
          ctx.flushTimer = setTimeout(() => {
            ctx.flushTimer = null;
            if (ctx.stopped) return;
            void this.enqueueFlush(ctx);
          }, this.debounceMs);
        };

        watcher.on('add', (filePath) => {
          const ext = path.extname(filePath).toLowerCase();
          if (!SUPPORTED_IMAGE_EXTENSIONS.has(ext)) return;
          const abs = path.resolve(filePath);
          if (this.isPathSuppressed(abs)) return;
          ctx.pendingEvents.push({ kind: 'add', filePath: abs });
          scheduleFlush();
        });

        watcher.on('change', (filePath) => {
          const ext = path.extname(filePath).toLowerCase();
          if (!SUPPORTED_IMAGE_EXTENSIONS.has(ext)) return;
          const abs = path.resolve(filePath);
          if (this.isPathSuppressed(abs)) return;
          ctx.pendingEvents.push({ kind: 'change', filePath: abs });
          scheduleFlush();
        });

        watcher.on('unlink', (filePath) => {
          const ext = path.extname(filePath).toLowerCase();
          if (!SUPPORTED_IMAGE_EXTENSIONS.has(ext)) return;
          const abs = path.resolve(filePath);
          if (this.isPathSuppressed(abs)) return;
          ctx.pendingEvents.push({ kind: 'unlink', filePath: abs });
          scheduleFlush();
        });

        watcher.on('addDir', (dirPath) => {
          const abs = path.resolve(dirPath);
          if (abs === ctx.diskPath) return;
          ctx.pendingEvents.push({ kind: 'addDir', filePath: abs });
          scheduleFlush();
        });

        watcher.on('unlinkDir', (dirPath) => {
          const abs = path.resolve(dirPath);
          if (abs === ctx.diskPath) return;
          ctx.pendingEvents.push({ kind: 'unlinkDir', filePath: abs });
          scheduleFlush();
        });

        watcher.on('error', (err) => {
          this.emitPermissionDeniedIfNeeded(folder.id, folder.name, ctx.diskPath, err);
        });

        this.watchers.set(folder.id, ctx);
      })
      .catch((err) => {
        if (this.pendingWatcherStarts.get(folder.id) === token) {
          this.pendingWatcherStarts.delete(folder.id);
        }
        const diagnosis = classifyFilesystemError(resolvedDiskPath, err);
        if (diagnosis.isPermissionDenied) {
          this.emitPermissionDeniedIfNeeded(folder.id, folder.name, resolvedDiskPath, err);
        } else {
          console.error('[FileSystemSyncService] Failed to start watcher:', err);
        }
      });
  }

  public stopWatchingFolder(folderId: string): void {
    const pending = this.pendingWatcherStarts.get(folderId);
    if (pending) {
      pending.cancelled = true;
      this.pendingWatcherStarts.delete(folderId);
    }
    const ctx = this.watchers.get(folderId);
    if (!ctx) return;
    ctx.stopped = true;
    ctx.pendingEvents.length = 0;
    if (ctx.flushTimer) {
      clearTimeout(ctx.flushTimer);
      ctx.flushTimer = null;
    }
    this.watchers.delete(folderId);
    void ctx.watcher.close();
  }

  public async stopAllWatchers(): Promise<void> {
    for (const pending of this.pendingWatcherStarts.values()) {
      pending.cancelled = true;
    }
    this.pendingWatcherStarts.clear();
    const entries = Array.from(this.watchers.values());
    this.watchers.clear();
    await Promise.all(
      entries.map(async (ctx) => {
        ctx.stopped = true;
        ctx.pendingEvents.length = 0;
        if (ctx.flushTimer) {
          clearTimeout(ctx.flushTimer);
          ctx.flushTimer = null;
        }
        await Promise.all([
          ctx.watcher.close(),
          ctx.flushChain.catch(() => {}),
        ]);
      })
    );
  }

  public async flushPendingForTest(folderId: string): Promise<void> {
    const ctx = this.watchers.get(folderId);
    if (!ctx) return;
    if (ctx.flushTimer) {
      clearTimeout(ctx.flushTimer);
      ctx.flushTimer = null;
    }
    await this.enqueueFlush(ctx);
  }

  private enqueueFlush(ctx: WatcherContext): Promise<void> {
    const next = ctx.flushChain.then(() => this.flushBatch(ctx));
    ctx.flushChain = next.catch(() => {});
    return next;
  }

  private async flushBatch(ctx: WatcherContext): Promise<void> {
    if (ctx.stopped || ctx.pendingEvents.length === 0) return;

    const batch = ctx.pendingEvents.splice(0, ctx.pendingEvents.length);
    const db = this.customDb || (await getDb());
    const registeredFolders = await folderRegistryService.getRegisteredFolders(db);
    const currentFolder = registeredFolders.find((f) => f.id === ctx.folderId);
    const excludedRoots = currentFolder
      ? folderRegistryService.getDescendantRegisteredPaths(currentFolder, registeredFolders)
      : [];
    const isExcluded = (p: string) =>
      excludedRoots.some((exRoot) => isPathInsideDirectory(p, exRoot, true));

    const adds = new Map<string, string>();
    const changes = new Map<string, string>();
    const unlinks = new Map<string, string>();
    const addDirs = new Set<string>();
    const unlinkDirs = new Set<string>();

    for (const ev of batch) {
      if (isExcluded(ev.filePath)) continue;
      if (ev.kind === 'add') {
        adds.set(ev.filePath, ev.filePath);
        unlinks.delete(ev.filePath);
      } else if (ev.kind === 'change') {
        if (!adds.has(ev.filePath)) {
          changes.set(ev.filePath, ev.filePath);
        }
      } else if (ev.kind === 'unlink') {
        adds.delete(ev.filePath);
        changes.delete(ev.filePath);
        unlinks.set(ev.filePath, ev.filePath);
      } else if (ev.kind === 'addDir') {
        addDirs.add(ev.filePath);
        unlinkDirs.delete(ev.filePath);
      } else if (ev.kind === 'unlinkDir') {
        addDirs.delete(ev.filePath);
        unlinkDirs.add(ev.filePath);
      }
    }

    // Track unmatched unlinks to pair with matching added files as renames within this batch
    const unlinkedRowByPath = new Map<string, ImageCardItem>();
    for (const removedPath of unlinks.values()) {
      if (!isPathEffectivelyMissing(removedPath)) continue;
      const existing = await imageIndexService.getImageByPath(removedPath, db);
      if (existing) {
        unlinkedRowByPath.set(removedPath, existing);
      }
    }

    // Process additions (detecting renames either from in-batch unlinks or indexed missing files)
    for (const addedPath of adds.values()) {
      if (!fs.existsSync(addedPath)) continue;
      const built = imageIndexService.buildImageFromDisk(
        addedPath,
        ctx.folderId,
        ctx.folderName,
        ctx.diskPath,
        ctx.isLocalMediaRoot
      );
      if (!built) continue;

      // Avoid inserting a duplicate row when the physical file is already indexed (e.g. uploaded via API)
      const alreadyIndexed = await imageIndexService.getImageByPath(addedPath, db);
      if (alreadyIndexed) {
        const targetId = alreadyIndexed.id;
        thumbnailTaskQueue.clearImageDeletedFlag(targetId);
        await imageIndexService.upsertImages(ctx.folderId, [{ ...built, id: targetId }], db);
        const updated = await imageIndexService.getImageById(targetId, db);
        this.emit({
          type: 'file-modified',
          folderId: ctx.folderId,
          folderName: ctx.folderName,
          imageId: targetId,
          image: updated || { ...built, id: targetId },
        });
        continue;
      }

      let matchedOld: { id: string } | null = null;
      for (const [oldPath, oldImg] of unlinkedRowByPath.entries()) {
        if (
          oldImg.sizeBytes === built.sizeBytes &&
          Math.abs((oldImg.mtimeMs ?? 0) - (built.mtimeMs ?? 0)) <= 5
        ) {
          matchedOld = oldImg;
          unlinkedRowByPath.delete(oldPath);
          unlinks.delete(oldPath);
          break;
        }
      }

      if (!matchedOld) {
        const candidate = await imageIndexService.findRenameCandidate(
          ctx.folderId,
          built.sizeBytes ?? 0,
          built.mtimeMs ?? 0,
          addedPath,
          db
        );
        if (candidate) matchedOld = candidate;
      }

      if (matchedOld) {
        const updated = await imageIndexService.applyRenamePreservingIdentity(
          matchedOld.id,
          built,
          db
        );
        if (updated) {
          thumbnailTaskQueue.clearImageDeletedFlag(updated.id);
          this.emit({
            type: 'file-renamed',
            folderId: ctx.folderId,
            folderName: ctx.folderName,
            oldImageId: matchedOld.id,
            imageId: updated.id,
            image: updated,
          });
          continue;
        }
      }

      thumbnailTaskQueue.clearImageDeletedFlag(built.id);
      await imageIndexService.upsertImages(ctx.folderId, [built], db);
      const indexed = await imageIndexService.getImageById(built.id, db);
      this.emit({
        type: 'file-added',
        folderId: ctx.folderId,
        folderName: ctx.folderName,
        image: indexed || built,
      });
    }

    // Process content modifications
    for (const changedPath of changes.values()) {
      if (!fs.existsSync(changedPath)) continue;
      const built = imageIndexService.buildImageFromDisk(
        changedPath,
        ctx.folderId,
        ctx.folderName,
        ctx.diskPath,
        ctx.isLocalMediaRoot
      );
      if (!built) continue;

      const existing = await imageIndexService.getImageByPath(changedPath, db);
      const targetId = existing?.id || built.id;
      thumbnailTaskQueue.cancelTasks([targetId]);
      await thumbnailCacheService.invalidateImage(targetId, db);

      await imageIndexService.upsertImages(ctx.folderId, [{ ...built, id: targetId }], db);
      const updated = await imageIndexService.getImageById(targetId, db);
      this.emit({
        type: 'file-modified',
        folderId: ctx.folderId,
        folderName: ctx.folderName,
        imageId: targetId,
        image: updated || { ...built, id: targetId, thumbnailStatus: 'Invalidated' },
        thumbnailStatus: 'Invalidated',
      });
    }

    // Process remaining deletions (only when truly ENOENT, never on transient permission errors)
    for (const removedPath of unlinks.values()) {
      if (!isPathEffectivelyMissing(removedPath)) continue;
      const deletedId = await imageIndexService.deleteImageByPath(removedPath, db);
      if (deletedId) {
        thumbnailTaskQueue.markImageDeleted(deletedId);
        await thumbnailCacheService.removeImageCacheEntries(deletedId, db);
        this.emit({
          type: 'file-deleted',
          folderId: ctx.folderId,
          folderName: ctx.folderName,
          imageId: deletedId,
        });
      }
    }

    // Process deleted subdirectories & purge any missing indexed rows beneath them
    for (const removedDir of unlinkDirs) {
      if (!isPathEffectivelyMissing(removedDir)) continue;
      const existingRows = await imageIndexService.getIndexedRowsForFolder(ctx.folderId, db);
      for (const row of existingRows) {
        if (
          row.absolute_path &&
          isPathUnderDir(row.absolute_path, removedDir) &&
          isPathEffectivelyMissing(row.absolute_path)
        ) {
          thumbnailTaskQueue.markImageDeleted(row.id);
          await thumbnailCacheService.removeImageCacheEntries(row.id, db);
          await imageIndexService.deleteImageById(row.id, db);
          this.emit({
            type: 'file-deleted',
            folderId: ctx.folderId,
            folderName: ctx.folderName,
            imageId: row.id,
          });
        }
      }
      this.emit({
        type: 'directory-deleted',
        folderId: ctx.folderId,
        folderName: ctx.folderName,
      });
    }

    if (addDirs.size > 0) {
      this.emit({
        type: 'directory-added',
        folderId: ctx.folderId,
        folderName: ctx.folderName,
      });
    }

    if (ctx.stopped) return;
    await folderRegistryService.refreshFolderTreeCounts(ctx.folderId, db);
    if (ctx.stopped) return;
    const allFolders = await folderRegistryService.getRegisteredFolders(db);
    this.emit({
      type: 'folder-counts-updated',
      folderId: ctx.folderId,
      folders: allFolders,
    });
  }

  /**
   * Reconciles a single registered folder between disk and SQLite metadata.
   * Detects offline additions, deletions, modifications, and unambiguous renames
   * without duplicating or wiping user metadata.
   */
  public async reconcileFolder(
    resolved: ResolvedFolderRoot,
    customDb?: SqliteDb
  ): Promise<ReconciliationSummary> {
    const start = Date.now();
    const db = customDb || this.customDb || (await getDb());
    const { folder, diskPath, isLocalMediaRoot } = resolved;

    await imageIndexService.ensureFolderRow(folder, db);
    const allRegistered = await folderRegistryService.getRegisteredFolders(db);
    const excludedRoots = folderRegistryService.getDescendantRegisteredPaths(folder, allRegistered);

    const walkResult = walkImagesInDirectory(
      diskPath,
      folder.id,
      folder.name,
      isLocalMediaRoot,
      excludedRoots
    );
    const diskImages = walkResult.images;
    const dbRows = await imageIndexService.getIndexedRowsForFolder(folder.id, db);

    if (walkResult.rootUnreadable) {
      if (walkResult.rootError) {
        this.emitPermissionDeniedIfNeeded(folder.id, folder.name, diskPath, walkResult.rootError);
      }
      const summary: ReconciliationSummary = {
        folderId: folder.id,
        added: 0,
        modified: 0,
        deleted: 0,
        renamed: 0,
        durationMs: Date.now() - start,
      };
      return summary;
    }

    const dbByAbsPath = new Map<string, IndexedImageRow>();
    const isWindows = process.platform === 'win32';
    for (const row of dbRows) {
      if (row.absolute_path) {
        const key = isWindows
          ? path.resolve(row.absolute_path).toLowerCase()
          : path.resolve(row.absolute_path);
        dbByAbsPath.set(key, row);
      }
    }

    const unmatchedDisk: ImageCardItem[] = [];
    const unmatchedDb: IndexedImageRow[] = [];
    const modifiedToUpsert: ImageCardItem[] = [];
    let modified = 0;

    const seenDbIds = new Set<string>();

    for (const diskImg of diskImages) {
      const rawAbs = path.resolve(diskImg.absolutePath!);
      const absKey = isWindows ? rawAbs.toLowerCase() : rawAbs;
      const existing = dbByAbsPath.get(absKey);
      if (existing) {
        seenDbIds.add(existing.id);
        const sizeChanged = existing.size_bytes !== (diskImg.sizeBytes ?? 0);
        const mtimeChanged = Math.abs((existing.mtime_ms ?? 0) - (diskImg.mtimeMs ?? 0)) > 5;
        if (sizeChanged || mtimeChanged) {
          modifiedToUpsert.push({ ...diskImg, id: existing.id });
          thumbnailTaskQueue.cancelTasks([existing.id]);
          await thumbnailCacheService.invalidateImage(existing.id, db);
          modified++;
        }
      } else {
        unmatchedDisk.push(diskImg);
      }
    }

    for (const row of dbRows) {
      if (!seenDbIds.has(row.id)) {
        if (!row.absolute_path) {
          continue;
        }
        // Protect rows inside any temporarily unreadable directory from false deletion
        const underUnreadable = walkResult.unreadableDirs.some((uDir) =>
          isPathUnderDir(row.absolute_path!, uDir)
        );
        if (underUnreadable) {
          continue;
        }
        if (isPathEffectivelyMissing(row.absolute_path)) {
          unmatchedDb.push(row);
        }
      }
    }

    // Rename detection via unique (size_bytes, mtime_ms) signature
    const diskBySig = new Map<string, ImageCardItem[]>();
    for (const img of unmatchedDisk) {
      if ((img.sizeBytes ?? 0) > 0 && (img.mtimeMs ?? 0) > 0) {
        const sig = `${img.sizeBytes}:${Math.round(img.mtimeMs!)}`;
        const arr = diskBySig.get(sig) || [];
        arr.push(img);
        diskBySig.set(sig, arr);
      }
    }

    const dbBySig = new Map<string, IndexedImageRow[]>();
    for (const row of unmatchedDb) {
      if (row.size_bytes > 0 && row.mtime_ms > 0) {
        const sig = `${row.size_bytes}:${Math.round(row.mtime_ms)}`;
        const arr = dbBySig.get(sig) || [];
        arr.push(row);
        dbBySig.set(sig, arr);
      }
    }

    const matchedDiskPaths = new Set<string>();
    const matchedDbIds = new Set<string>();
    let renamed = 0;

    for (const [sig, dbCandidates] of dbBySig.entries()) {
      const diskCandidates = diskBySig.get(sig);
      if (dbCandidates.length === 1 && diskCandidates && diskCandidates.length === 1) {
        const oldRow = dbCandidates[0];
        const newImg = diskCandidates[0];
        await imageIndexService.applyRenamePreservingIdentity(oldRow.id, newImg, db);
        matchedDiskPaths.add(path.resolve(newImg.absolutePath!));
        matchedDbIds.add(oldRow.id);
        renamed++;
      }
    }

    const finalAdds = unmatchedDisk.filter(
      (img) => !matchedDiskPaths.has(path.resolve(img.absolutePath!))
    );
    const finalDeletes = unmatchedDb.filter((row) => !matchedDbIds.has(row.id));

    for (const addImg of finalAdds) {
      thumbnailTaskQueue.clearImageDeletedFlag(addImg.id);
    }
    await imageIndexService.upsertImages(folder.id, [...modifiedToUpsert, ...finalAdds], db);

    for (const delRow of finalDeletes) {
      thumbnailTaskQueue.markImageDeleted(delRow.id);
      await thumbnailCacheService.removeImageCacheEntries(delRow.id, db);
      await imageIndexService.deleteImageById(delRow.id, db);
    }

    if (!walkResult.hadReadError) {
      await folderRegistryService.refreshFolderTreeCounts(folder.id, db);
    }

    const summary: ReconciliationSummary = {
      folderId: folder.id,
      added: finalAdds.length,
      modified,
      deleted: finalDeletes.length,
      renamed,
      durationMs: Date.now() - start,
    };

    this.emit({
      type: 'reconciled',
      folderId: folder.id,
      folderName: folder.name,
      summary,
    });

    return summary;
  }

  public async reconcileAllFolders(
    targetFolderId?: string,
    customDb?: SqliteDb
  ): Promise<ReconciliationSummary> {
    const start = Date.now();
    const db = customDb || this.customDb || (await getDb());
    const folders: FolderItem[] = await folderRegistryService.getRegisteredFolders(db);

    const aggregate: ReconciliationSummary = {
      folderId: targetFolderId,
      added: 0,
      modified: 0,
      deleted: 0,
      renamed: 0,
      durationMs: 0,
    };

    for (const folder of folders) {
      if (targetFolderId && folder.id !== targetFolderId) continue;
      const resolved = folderRegistryService.resolveDiskPath(folder);
      if (!resolved) continue;

      const res = await this.reconcileFolder(resolved, db);
      aggregate.added += res.added;
      aggregate.modified += res.modified;
      aggregate.deleted += res.deleted;
      aggregate.renamed += res.renamed;
    }

    const updatedFolders = await folderRegistryService.getRegisteredFolders(db);
    this.emit({
      type: 'folder-counts-updated',
      folders: updatedFolders,
    });

    aggregate.durationMs = Date.now() - start;
    return aggregate;
  }
}

export const fileSystemSyncService = new FileSystemSyncService();
