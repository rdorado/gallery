import fs from 'fs';
import path from 'path';
import {
  deleteFolderById,
  getAllFolders,
  getDb,
  saveAllFolders,
  type FolderItem,
  type SqliteDb,
} from '../../../src/shared/database/db.js';
import {
  deleteFolderFromDisk,
  getImagesBaseDir,
  resolveSafePath,
  scanFoldersFromDisk,
  scanSubfoldersFromDisk,
} from './fileScanner.js';
import {
  areFoldersSameLocation,
  isPathInsideDirectory,
  isVirtualFolderPath,
} from '../../../src/shared/utils/pathUtils.js';

export interface ResolvedFolderRoot {
  folder: FolderItem;
  diskPath: string;
  isLocalMediaRoot: boolean;
}

export class FolderRegistryService {
  private hydrated = false;

  /**
   * Resolves the backing disk directory for a registered folder if available locally.
   */
  public resolveDiskPath(folder: FolderItem): ResolvedFolderRoot | null {
    const baseDir = getImagesBaseDir();

    if (folder.path && !isVirtualFolderPath(folder.path)) {
      const candidate = path.resolve(folder.path);
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
          return { folder, diskPath: candidate, isLocalMediaRoot: false };
        }
      } catch {
        // Temporarily inaccessible or permission-denied directory
      }
      return null;
    }

    try {
      const localCandidate = resolveSafePath(baseDir, folder.name);
      if (fs.existsSync(localCandidate) && fs.statSync(localCandidate).isDirectory()) {
        return { folder, diskPath: localCandidate, isLocalMediaRoot: true };
      }
    } catch {
      // Virtual or invalid path
    }

    return null;
  }

  public async getRegisteredFolders(customDb?: SqliteDb): Promise<FolderItem[]> {
    const db = customDb || (await getDb());
    let folders = await getAllFolders(db);

    if (!this.hydrated && folders.length === 0) {
      this.hydrated = true;
      const diskFolders = scanFoldersFromDisk();
      if (diskFolders.length > 0) {
        await saveAllFolders(diskFolders, db);
        folders = diskFolders;
      }
    }

    return folders;
  }

  public async saveFolders(folders: FolderItem[], customDb?: SqliteDb): Promise<FolderItem[]> {
    this.hydrated = true;
    const db = customDb || (await getDb());
    await saveAllFolders(folders, db);
    return folders;
  }

  public async registerDirectoryFolder(
    folder: FolderItem,
    customDb?: SqliteDb
  ): Promise<FolderItem[]> {
    const db = customDb || (await getDb());
    const current = await getAllFolders(db);
    const existing = current.find((f) => areFoldersSameLocation(f, folder));
    if (existing) {
      return current;
    }
    const next = [...current, folder];
    await saveAllFolders(next, db);
    return next;
  }

  public async unregisterFolder(
    folderId: string,
    removeFromLocalAssets = true,
    customDb?: SqliteDb
  ): Promise<FolderItem[]> {
    const db = customDb || (await getDb());
    const folders = await getAllFolders(db);
    const target = folders.find((f) => f.id === folderId);
    if (target && removeFromLocalAssets && isVirtualFolderPath(target.path)) {
      deleteFolderFromDisk(target.name);
    }
    return deleteFolderById(folderId, db);
  }

  /**
   * Returns canonical filesystem paths of other registered folders nested strictly inside `folder`.
   */
  public getDescendantRegisteredPaths(
    folder: FolderItem,
    allFolders: FolderItem[]
  ): string[] {
    const resolved = this.resolveDiskPath(folder);
    if (!resolved || resolved.isLocalMediaRoot) return [];
    const excluded: string[] = [];
    for (const other of allFolders) {
      if (other.id === folder.id) continue;
      if (!other.path || isVirtualFolderPath(other.path)) continue;
      if (isPathInsideDirectory(other.path, resolved.diskPath, false)) {
        excluded.push(path.resolve(other.path));
      }
    }
    return excluded;
  }

  /**
   * Recomputes subfolder tree & direct/total counts for a folder from disk + SQLite.
   */
  public async refreshFolderTreeCounts(
    folderId: string,
    customDb?: SqliteDb
  ): Promise<FolderItem | null> {
    const db = customDb || (await getDb());
    const folders = await getAllFolders(db);
    const target = folders.find((f) => f.id === folderId);
    if (!target) return null;

    const resolved = this.resolveDiskPath(target);
    if (resolved) {
      try {
        const excluded = this.getDescendantRegisteredPaths(target, folders);
        const scopeKey = resolved.isLocalMediaRoot ? target.id : resolved.diskPath;
        const subRes = scanSubfoldersFromDisk(
          resolved.diskPath,
          [target.name],
          scopeKey,
          [],
          excluded
        );
        target.subfolders = subRes.subfolders;
        target.itemCount = subRes.totalCount;
      } catch {
        // Keep existing tree metadata if the directory is temporarily unreadable
        return target;
      }
    } else {
      const row = await db.get<{ cnt: number }>(
        'SELECT COUNT(*) as cnt FROM images WHERE folder_id = ?',
        folderId
      );
      target.itemCount = row?.cnt ?? target.itemCount;
    }

    await db.run(
      'UPDATE folders SET item_count = ?, subfolders_json = ? WHERE id = ?',
      target.itemCount ?? 0,
      JSON.stringify(target.subfolders || []),
      folderId
    );
    return target;
  }

  public resetHydrationState(): void {
    this.hydrated = false;
  }
}

export const folderRegistryService = new FolderRegistryService();
