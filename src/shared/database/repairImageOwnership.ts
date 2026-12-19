import type { SqliteDb } from './migrations.js';
import {
  deriveSubfolderFromPaths,
  isPathInsideDirectory,
  isVirtualFolderPath,
  normalizeCanonicalPath,
  normalizeSubfolderPath,
} from '../utils/pathUtils.js';

export interface RepairSummary {
  duplicateGroupsRepaired: number;
  duplicateRowsRemoved: number;
  ownershipRowsUpdated: number;
  subfolderRowsNormalized: number;
}

interface FolderRow {
  id: string;
  name: string;
  path: string | null;
}

interface ImageRepairRow {
  id: string;
  name: string;
  folder_id: string | null;
  relative_path: string | null;
  absolute_path: string | null;
  subfolder_name: string | null;
  has_fav: number;
  has_rel: number;
  has_ready_thumb: number;
}

function deriveSubfolderFromLocalRelativePath(
  relativePath: string | null,
  folderName?: string
): string | null | undefined {
  if (!relativePath || !relativePath.startsWith('/images/')) return undefined;
  const trimmed = relativePath.slice('/images/'.length);
  const parts = trimmed.split('/').filter((seg) => seg.length > 0 && seg !== '.');
  if (parts.length < 2) return undefined;
  if (folderName && parts[0].toLowerCase() !== folderName.toLowerCase()) {
    return undefined;
  }
  if (parts.length === 2) return null;
  return normalizeSubfolderPath(parts.slice(1, -1).join('/'));
}

function findDeepestOwningFolder(
  foldersByDepth: FolderRow[],
  absPath: string
): FolderRow | null {
  for (const folder of foldersByDepth) {
    if (isPathInsideDirectory(absPath, folder.path, false)) {
      return folder;
    }
  }
  return null;
}

async function mergeMetadataOntoSurvivor(
  db: SqliteDb,
  survivorId: string,
  duplicateId: string
): Promise<void> {
  // Favorites: preserve favorite flag if duplicate was favorited and survivor is not
  const dupFav = await db.get<{
    image_id: string;
    image_name: string | null;
    relative_path: string | null;
    folder_id: string | null;
  }>('SELECT image_id, image_name, relative_path, folder_id FROM favorites WHERE image_id = ?', duplicateId);
  if (dupFav) {
    const survFav = await db.get<{ image_id: string }>(
      'SELECT image_id FROM favorites WHERE image_id = ?',
      survivorId
    );
    if (!survFav) {
      await db.run(
        `INSERT OR IGNORE INTO favorites (image_id, image_name, relative_path, folder_id)
         VALUES (?, ?, ?, ?)`,
        survivorId,
        dupFav.image_name,
        dupFav.relative_path,
        dupFav.folder_id
      );
    }
    await db.run('DELETE FROM favorites WHERE image_id = ?', duplicateId);
  }

  // Tags: copy tag associations without duplicates
  await db.run(
    `INSERT OR IGNORE INTO image_tags (tag_id, image_id)
     SELECT tag_id, ? FROM image_tags WHERE image_id = ?`,
    survivorId,
    duplicateId
  );

  // Galleries: copy gallery associations without duplicates
  await db.run(
    `INSERT OR IGNORE INTO gallery_image (gallery_id, image_id)
     SELECT gallery_id, ? FROM gallery_image WHERE image_id = ?`,
    survivorId,
    duplicateId
  );

  // Thumbnails: keep Ready thumbnail variant if survivor lacks one
  const dupThumbs = await db.all<Array<{ id: string; variant: string; status: string }>>(
    `SELECT id, variant, status FROM thumbnails WHERE image_id = ? AND status = 'Ready'`,
    duplicateId
  );
  for (const dt of dupThumbs || []) {
    const survThumb = await db.get<{ id: string; status: string }>(
      `SELECT id, status FROM thumbnails WHERE image_id = ? AND variant = ?`,
      survivorId,
      dt.variant
    );
    if (!survThumb) {
      await db.run('UPDATE thumbnails SET image_id = ? WHERE id = ?', survivorId, dt.id);
    } else if (survThumb.status !== 'Ready') {
      await db.run('DELETE FROM thumbnails WHERE id = ?', survThumb.id);
      await db.run('UPDATE thumbnails SET image_id = ? WHERE id = ?', survivorId, dt.id);
    }
  }
}

/**
 * Safely and idempotently repairs duplicate SQLite image rows sharing the same
 * canonical `absolute_path`, reassigns images to their deepest containing registered
 * folder, and normalizes `subfolder_name` while preserving user metadata.
 *
 * Caller should invoke inside a transaction (or standalone if not already in one).
 */
export async function repairImageOwnershipAndDuplicates(db: SqliteDb): Promise<RepairSummary> {
  const summary: RepairSummary = {
    duplicateGroupsRepaired: 0,
    duplicateRowsRemoved: 0,
    ownershipRowsUpdated: 0,
    subfolderRowsNormalized: 0,
  };

  const folders = await db.all<FolderRow[]>('SELECT id, name, path FROM folders');
  const folderNameById = new Map<string, string>();
  const realFolders: FolderRow[] = [];

  for (const f of folders || []) {
    folderNameById.set(f.id, f.name);
    if (f.path && !isVirtualFolderPath(f.path)) {
      realFolders.push(f);
    }
  }

  // Deepest canonical path first so child registered folders always take precedence over parents
  realFolders.sort((a, b) => {
    const lenA = (normalizeCanonicalPath(a.path) || '').length;
    const lenB = (normalizeCanonicalPath(b.path) || '').length;
    return lenB - lenA;
  });

  const rows = await db.all<ImageRepairRow[]>(`
    SELECT i.id, i.name, i.folder_id, i.relative_path, i.absolute_path, i.subfolder_name,
           EXISTS (SELECT 1 FROM favorites fav WHERE fav.image_id = i.id) AS has_fav,
           (EXISTS (SELECT 1 FROM image_tags it WHERE it.image_id = i.id) OR
            EXISTS (SELECT 1 FROM gallery_image gi WHERE gi.image_id = i.id)) AS has_rel,
           EXISTS (SELECT 1 FROM thumbnails t WHERE t.image_id = i.id AND t.status = 'Ready') AS has_ready_thumb
    FROM images i
  `);

  const byCanonicalAbs = new Map<string, ImageRepairRow[]>();
  const virtualRows: ImageRepairRow[] = [];

  for (const row of rows || []) {
    const canonAbs = normalizeCanonicalPath(row.absolute_path);
    if (canonAbs) {
      const group = byCanonicalAbs.get(canonAbs) || [];
      group.push(row);
      byCanonicalAbs.set(canonAbs, group);
    } else {
      virtualRows.push(row);
    }
  }

  for (const group of byCanonicalAbs.values()) {
    const representativeAbs = group[0].absolute_path!;
    const owner = findDeepestOwningFolder(realFolders, representativeAbs);

    let targetFolderId = group[0].folder_id;
    let targetSubfolder: string | null = normalizeSubfolderPath(group[0].subfolder_name);

    if (owner) {
      targetFolderId = owner.id;
      const derived = deriveSubfolderFromPaths(owner.path, representativeAbs);
      if (derived !== undefined) {
        targetSubfolder = derived;
      }
    }

    // Choose canonical survivor deterministically while preserving user metadata
    const sorted = [...group].sort((a, b) => {
      const aOwner = owner && a.folder_id === owner.id ? 1 : 0;
      const bOwner = owner && b.folder_id === owner.id ? 1 : 0;
      if (aOwner !== bOwner) return bOwner - aOwner;
      if (a.has_ready_thumb !== b.has_ready_thumb) return b.has_ready_thumb - a.has_ready_thumb;
      const aMeta = (a.has_fav ? 2 : 0) + (a.has_rel ? 1 : 0);
      const bMeta = (b.has_fav ? 2 : 0) + (b.has_rel ? 1 : 0);
      if (aMeta !== bMeta) return bMeta - aMeta;
      return a.id.localeCompare(b.id);
    });

    const survivor = sorted[0];

    if (sorted.length > 1) {
      summary.duplicateGroupsRepaired++;
      for (let i = 1; i < sorted.length; i++) {
        const dup = sorted[i];
        await mergeMetadataOntoSurvivor(db, survivor.id, dup.id);
        await db.run('DELETE FROM images WHERE id = ?', dup.id);
        summary.duplicateRowsRemoved++;
      }
    }

    if (!owner) {
      targetFolderId = survivor.folder_id;
      targetSubfolder = normalizeSubfolderPath(survivor.subfolder_name);
    }

    const folderChanged = survivor.folder_id !== targetFolderId;
    const subChanged = (survivor.subfolder_name ?? null) !== (targetSubfolder ?? null);
    if (folderChanged || subChanged) {
      await db.run(
        'UPDATE images SET folder_id = ?, subfolder_name = ? WHERE id = ?',
        targetFolderId,
        targetSubfolder,
        survivor.id
      );
      if (folderChanged) {
        summary.ownershipRowsUpdated++;
      }
      if (subChanged) {
        summary.subfolderRowsNormalized++;
      }
    }
  }

  for (const row of virtualRows) {
    const currentSub = row.subfolder_name ?? null;
    let nextSub = normalizeSubfolderPath(row.subfolder_name);
    if (nextSub === null) {
      const folderName = row.folder_id ? folderNameById.get(row.folder_id) : undefined;
      const derivedFromRel = deriveSubfolderFromLocalRelativePath(row.relative_path, folderName);
      if (derivedFromRel !== undefined) {
        nextSub = derivedFromRel;
      }
    }
    if (currentSub !== nextSub) {
      await db.run('UPDATE images SET subfolder_name = ? WHERE id = ?', nextSub, row.id);
      summary.subfolderRowsNormalized++;
    }
  }

  return summary;
}

export async function ensureUniqueAbsPathIndex(db: SqliteDb): Promise<void> {
  await db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_images_unique_abs_path
      ON images (absolute_path)
      WHERE absolute_path IS NOT NULL AND TRIM(absolute_path) != '';
  `);
}
