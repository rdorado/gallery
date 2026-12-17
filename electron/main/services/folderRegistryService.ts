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

    if (folder.path && !folder.path.startsWith('/local/') && !folder.path.startsWith('/library/')) {
      const candidate = path.resolve(folder.path);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        return { folder, diskPath: candidate, isLocalMediaRoot: false };
      }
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
    const existing = current.find(
      (f) => f.id === folder.id || f.name.toLowerCase() === folder.name.toLowerCase()
    );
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
    if (target && removeFromLocalAssets) {
      deleteFolderFromDisk(target.name);
    }
    return deleteFolderById(folderId, db);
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
      const subRes = scanSubfoldersFromDisk(resolved.diskPath, [target.name]);
      target.subfolders = subRes.subfolders;
      target.itemCount = subRes.totalCount;
    } else {
      const row = await db.get<{ cnt: number }>(
        'SELECT COUNT(*) as cnt FROM images WHERE folder_id = ?',
        folderId
      );
      target.itemCount = row?.cnt ?? target.itemCount;
    }

    await saveAllFolders(folders, db);
    return target;
  }

  public resetHydrationState(): void {
    this.hydrated = false;
  }
}

export const folderRegistryService = new FolderRegistryService();
