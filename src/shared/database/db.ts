import sqlite3 from 'sqlite3';
import { open, Database } from 'sqlite';
import path from 'path';
import fs from 'fs';
import type {
  FavoriteRecord,
  FolderItem,
  GalleryImageRelation,
  GalleryItemCategory,
  ImageTagRelation,
  SubfolderItem,
} from '../types/domain.js';
import { runMigrations } from './migrations.js';
import {
  deriveSubfolderFromPaths,
  normalizeSubfolderPath,
} from '../utils/pathUtils.js';

export type { FolderItem, SubfolderItem, GalleryItemCategory };

export const DEFAULT_FOLDERS: FolderItem[] = [];

export const DEFAULT_GALLERIES: GalleryItemCategory[] = [
  { id: 'gal-1', name: 'Featured Highlights', itemCount: 6, colorClass: 'text-indigo-400' },
  { id: 'gal-2', name: 'Cyberpunk Collection', itemCount: 4, colorClass: 'text-cyan-400' },
  { id: 'gal-3', name: 'Architectural Gems', itemCount: 5, colorClass: 'text-amber-400' },
  { id: 'gal-4', name: 'Fine Art Portfolio', itemCount: 3, colorClass: 'text-purple-400' },
];

export type SqliteDb = Database<sqlite3.Database, sqlite3.Statement>;

let dbPromise: Promise<SqliteDb> | null = null;
let configuredDbPath: string | null = null;

export function configureDbPath(dbPath: string): void {
  configuredDbPath = dbPath;
  dbPromise = null;
}

export function resetDbInstance(): void {
  dbPromise = null;
}

export function ensureFolderInfo(folder: FolderItem): FolderItem {
  return {
    ...folder,
    subfolders: folder.subfolders || [],
  };
}

export async function ensureTables(db: SqliteDb): Promise<void> {
  await db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS folders (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      path TEXT,
      item_count INTEGER DEFAULT 0,
      expanded INTEGER DEFAULT 1,
      subfolders_json TEXT DEFAULT '[]',
      sort_order INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS galleries (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      item_count INTEGER DEFAULT 0,
      color_class TEXT DEFAULT 'text-indigo-400',
      sort_order INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS images (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      relative_path TEXT,
      folder_id TEXT,
      FOREIGN KEY (folder_id) REFERENCES folders (id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS gallery_image (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      gallery_id TEXT NOT NULL,
      image_id TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (gallery_id) REFERENCES galleries (id) ON DELETE CASCADE,
      FOREIGN KEY (image_id) REFERENCES images (id) ON DELETE CASCADE,
      UNIQUE(gallery_id, image_id)
    );
    CREATE TABLE IF NOT EXISTS tags (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS image_tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tag_id TEXT NOT NULL,
      image_id TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (tag_id) REFERENCES tags (id) ON DELETE CASCADE,
      FOREIGN KEY (image_id) REFERENCES images (id) ON DELETE CASCADE,
      UNIQUE(tag_id, image_id)
    );
    CREATE TABLE IF NOT EXISTS favorites (
      image_id TEXT PRIMARY KEY,
      image_name TEXT,
      relative_path TEXT,
      folder_id TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  await runMigrations(db);
}

function resolveDatabasePath(): string {
  return configuredDbPath || process.env.SQLITE_DB_PATH || path.join(process.cwd(), 'gallery.db');
}

export async function getDb(overridePath?: string): Promise<SqliteDb> {
  if (overridePath) {
    const db = await open({
      filename: overridePath,
      driver: sqlite3.Database,
    });
    await ensureTables(db);
    return db;
  }

  if (!dbPromise) {
    const dbPath = resolveDatabasePath();
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const initDb = async (): Promise<SqliteDb> => {
      try {
        const db = await open({
          filename: dbPath,
          driver: sqlite3.Database,
        });
        await ensureTables(db);
        return db;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        const code = (err as { code?: string } | null)?.code;
        if (code === 'SQLITE_CORRUPT' || message.includes('malformed')) {
          console.warn('SQLite database is corrupt, recreating:', dbPath);
          if (fs.existsSync(dbPath)) {
            fs.unlinkSync(dbPath);
          }
          const db = await open({
            filename: dbPath,
            driver: sqlite3.Database,
          });
          await ensureTables(db);
          return db;
        }
        dbPromise = null;
        throw err;
      }
    };

    dbPromise = initDb();
  }

  const instance = await dbPromise;
  await ensureTables(instance);
  return instance;
}

const dbTransactionLocks = new WeakMap<SqliteDb, Promise<void>>();

export async function runInTransaction<T>(
  db: SqliteDb,
  operation: () => Promise<T>
): Promise<T> {
  const prevLock = dbTransactionLocks.get(db) ?? Promise.resolve();
  let releaseLock!: () => void;
  const currentLock = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });
  dbTransactionLocks.set(db, prevLock.then(() => currentLock, () => currentLock));

  await prevLock.catch(() => {});

  try {
    try {
      await db.exec('BEGIN TRANSACTION');
    } catch (txErr: unknown) {
      const msg = txErr instanceof Error ? txErr.message : String(txErr);
      if (msg.includes('transaction')) {
        try {
          await db.exec('ROLLBACK');
        } catch {
          // Ignore rollback failure when clearing stale transaction
        }
        await db.exec('BEGIN TRANSACTION');
      } else {
        throw txErr;
      }
    }

    try {
      const result = await operation();
      await db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        await db.exec('ROLLBACK');
      } catch {
        // Ignore rollback errors
      }
      throw err;
    }
  } finally {
    releaseLock();
  }
}

export async function getAllFolders(customDb?: SqliteDb): Promise<FolderItem[]> {
  const db = customDb || (await getDb());
  const rows = await db.all<Array<{
    id: string;
    name: string;
    path: string | null;
    item_count: number;
    expanded: number;
    subfolders_json: string | null;
  }>>('SELECT * FROM folders ORDER BY sort_order ASC');

  if (!rows || rows.length === 0) {
    return DEFAULT_FOLDERS.map(ensureFolderInfo);
  }

  return rows.map((row) => {
    let subfolders: SubfolderItem[] = [];
    try {
      if (row.subfolders_json) {
        const parsed = JSON.parse(row.subfolders_json);
        if (Array.isArray(parsed)) {
          subfolders = parsed;
        }
      }
    } catch {
      subfolders = [];
    }

    return ensureFolderInfo({
      id: row.id,
      name: row.name,
      path: row.path || undefined,
      itemCount: row.item_count,
      expanded: Boolean(row.expanded),
      subfolders,
    });
  });
}

let saveFoldersLock: Promise<void> = Promise.resolve();

export async function saveAllFolders(
  folders: FolderItem[],
  customDb?: SqliteDb
): Promise<void> {
  const nextLock = saveFoldersLock.then(async () => {
    const db = customDb || (await getDb());
    await runInTransaction(db, async () => {
      if (folders.length === 0) {
        await db.run('DELETE FROM folders');
        return;
      }

      // Upsert existing/new folders without wiping rows so ON DELETE CASCADE preserves indexed images & tags
      const placeholders = folders.map(() => '?').join(',');
      await db.run(
        `DELETE FROM folders WHERE id NOT IN (${placeholders})`,
        ...folders.map((f) => f.id)
      );

      const stmt = await db.prepare(
        `INSERT INTO folders (id, name, path, item_count, expanded, subfolders_json, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           path = excluded.path,
           item_count = excluded.item_count,
           expanded = excluded.expanded,
           subfolders_json = excluded.subfolders_json,
           sort_order = excluded.sort_order`
      );
      try {
        for (let i = 0; i < folders.length; i++) {
          const f = folders[i];
          await stmt.run(
            f.id,
            f.name,
            f.path || null,
            f.itemCount ?? 0,
            f.expanded ? 1 : 0,
            JSON.stringify(f.subfolders || []),
            i
          );
        }
      } finally {
        await stmt.finalize();
      }
    });
  });

  saveFoldersLock = nextLock.catch(() => {});
  return nextLock;
}

export async function deleteFolderById(
  id: string,
  customDb?: SqliteDb
): Promise<FolderItem[]> {
  const db = customDb || (await getDb());
  await db.run('DELETE FROM folders WHERE id = ?', id);
  return getAllFolders(db);
}

export async function getAllGalleries(
  customDb?: SqliteDb
): Promise<GalleryItemCategory[]> {
  const db = customDb || (await getDb());
  const rows = await db.all<Array<{
    id: string;
    name: string;
    color_class: string | null;
    item_count: number | null;
    relation_count: number;
  }>>(`
    SELECT g.id, g.name, g.color_class, g.item_count, g.sort_order,
           COUNT(DISTINCT gi.image_id) as relation_count
    FROM galleries g
    LEFT JOIN gallery_image gi ON gi.gallery_id = g.id
    GROUP BY g.id
    ORDER BY g.sort_order ASC
  `);

  if (!rows || rows.length === 0) {
    await saveAllGalleries(DEFAULT_GALLERIES, db);
    return DEFAULT_GALLERIES;
  }

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    itemCount: row.relation_count > 0 ? row.relation_count : (row.item_count ?? 0),
    colorClass: row.color_class || 'text-indigo-400',
  }));
}

let saveGalleriesLock: Promise<void> = Promise.resolve();

export async function saveAllGalleries(
  galleries: GalleryItemCategory[],
  customDb?: SqliteDb
): Promise<void> {
  const nextLock = saveGalleriesLock.then(async () => {
    const db = customDb || (await getDb());
    await runInTransaction(db, async () => {
      if (galleries.length === 0) {
        await db.run('DELETE FROM galleries');
        return;
      }

      const placeholders = galleries.map(() => '?').join(',');
      await db.run(
        `DELETE FROM galleries WHERE id NOT IN (${placeholders})`,
        ...galleries.map((g) => g.id)
      );

      const stmt = await db.prepare(
        `INSERT INTO galleries (id, name, item_count, color_class, sort_order)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           item_count = excluded.item_count,
           color_class = excluded.color_class,
           sort_order = excluded.sort_order`
      );
      try {
        for (let i = 0; i < galleries.length; i++) {
          const g = galleries[i];
          await stmt.run(
            g.id,
            g.name,
            g.itemCount ?? 0,
            g.colorClass || 'text-indigo-400',
            i
          );
        }
      } finally {
        await stmt.finalize();
      }
    });
  });

  saveGalleriesLock = nextLock.catch(() => {});
  return nextLock;
}

export async function deleteGalleryById(
  id: string,
  customDb?: SqliteDb
): Promise<GalleryItemCategory[]> {
  const db = customDb || (await getDb());
  await db.run('DELETE FROM galleries WHERE id = ?', id);
  return getAllGalleries(db);
}

export async function ensureImageFolderRecord(
  db: SqliteDb,
  image: {
    id: string;
    name: string;
    folderId?: string;
    folderName?: string;
    src?: string;
    absolutePath?: string;
    subfolderName?: string;
    dimensions?: string;
    format?: string;
    sizeBytes?: number;
    mtimeMs?: number;
    width?: number;
    height?: number;
  }
): Promise<string> {
  const folderName = image.folderName || 'General';
  const requestedFolderId = image.folderId?.trim() || '';
  const defaultFolderId = requestedFolderId || `f-${folderName}`.replace(/[^a-zA-Z0-9-]/g, '_');

  let existingFolder = await db.get<{ id: string }>(
    'SELECT id FROM folders WHERE id = ?',
    defaultFolderId
  );

  if (!existingFolder && !requestedFolderId) {
    existingFolder = await db.get<{ id: string }>(
      'SELECT id FROM folders WHERE LOWER(name) = ?',
      folderName.toLowerCase()
    );
  }

  let finalFolderId = defaultFolderId;
  if (!existingFolder) {
    await db.run(
      'INSERT INTO folders (id, name, path, item_count, expanded, subfolders_json, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
      defaultFolderId,
      folderName,
      `/local/${folderName}`,
      1,
      1,
      '[]',
      0
    );
  } else {
    finalFolderId = existingFolder.id;
  }

  const relativePath = image.src || `/images/${folderName}/${image.name}`;
  const ext = path.extname(image.name).toLowerCase();
  const format = image.format || ext.replace('.', '').toUpperCase() || 'PNG';
  const resolvedAbs = image.absolutePath ? path.resolve(image.absolutePath) : null;
  const folderRow = await db.get<{ path: string | null }>(
    'SELECT path FROM folders WHERE id = ?',
    finalFolderId
  );
  const derivedSub = resolvedAbs
    ? deriveSubfolderFromPaths(folderRow?.path, resolvedAbs)
    : undefined;
  const normalizedSub =
    derivedSub !== undefined ? derivedSub : normalizeSubfolderPath(image.subfolderName);

  let targetImageId = image.id;
  if (resolvedAbs) {
    const existingByPath =
      process.platform === 'win32'
        ? await db.get<{ id: string }>(
            'SELECT id FROM images WHERE LOWER(absolute_path) = LOWER(?)',
            resolvedAbs
          )
        : await db.get<{ id: string }>(
            'SELECT id FROM images WHERE absolute_path = ?',
            resolvedAbs
          );
    if (existingByPath) {
      targetImageId = existingByPath.id;
    }
  }

  await db.run(
    `INSERT INTO images (
       id, name, relative_path, folder_id, absolute_path, extension,
       size_bytes, mtime_ms, width, height, dimensions, format, subfolder_name, indexing_status
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Indexed')
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       relative_path = COALESCE(excluded.relative_path, images.relative_path),
       folder_id = COALESCE(excluded.folder_id, images.folder_id),
       absolute_path = COALESCE(excluded.absolute_path, images.absolute_path),
       extension = COALESCE(excluded.extension, images.extension),
       size_bytes = CASE WHEN excluded.size_bytes > 0 THEN excluded.size_bytes ELSE images.size_bytes END,
       mtime_ms = CASE WHEN excluded.mtime_ms > 0 THEN excluded.mtime_ms ELSE images.mtime_ms END,
       width = COALESCE(excluded.width, images.width),
       height = COALESCE(excluded.height, images.height),
       dimensions = COALESCE(excluded.dimensions, images.dimensions),
       format = COALESCE(excluded.format, images.format),
       subfolder_name = excluded.subfolder_name`,
    targetImageId,
    image.name,
    relativePath,
    finalFolderId,
    resolvedAbs,
    ext || null,
    image.sizeBytes ?? 0,
    image.mtimeMs ?? 0,
    image.width ?? null,
    image.height ?? null,
    image.dimensions || null,
    format,
    normalizedSub
  );

  return finalFolderId;
}

export async function saveGalleryImageRelation(
  galleryNameOrId: string,
  image: { id: string; name: string; folderName?: string; src?: string },
  customDb?: SqliteDb
): Promise<{ galleryId: string; folderId: string; imageId: string }> {
  const db = customDb || (await getDb());
  const finalFolderId = await ensureImageFolderRecord(db, image);

  let finalGalleryId = galleryNameOrId;
  const existingGallery = await db.get<{ id: string }>(
    'SELECT id FROM galleries WHERE id = ? OR LOWER(name) = ?',
    galleryNameOrId,
    galleryNameOrId.toLowerCase()
  );

  if (existingGallery) {
    finalGalleryId = existingGallery.id;
  } else {
    const galId = `gal-${galleryNameOrId}`.replace(/[^a-zA-Z0-9-]/g, '_');
    await db.run(
      'INSERT INTO galleries (id, name, item_count, color_class, sort_order) VALUES (?, ?, ?, ?, ?)',
      galId,
      galleryNameOrId,
      1,
      'text-indigo-400',
      0
    );
    finalGalleryId = galId;
  }

  await db.run(
    'INSERT OR IGNORE INTO gallery_image (gallery_id, image_id) VALUES (?, ?)',
    finalGalleryId,
    image.id
  );

  const countRow = await db.get<{ cnt: number }>(
    'SELECT COUNT(DISTINCT image_id) as cnt FROM gallery_image WHERE gallery_id = ?',
    finalGalleryId
  );
  if (countRow) {
    await db.run(
      'UPDATE galleries SET item_count = ? WHERE id = ?',
      countRow.cnt,
      finalGalleryId
    );
  }

  return {
    galleryId: finalGalleryId,
    folderId: finalFolderId,
    imageId: image.id,
  };
}

export async function removeGalleryImageRelation(
  galleryNameOrId: string,
  imageId: string,
  customDb?: SqliteDb
): Promise<void> {
  const db = customDb || (await getDb());
  const existingGallery = await db.get<{ id: string }>(
    'SELECT id FROM galleries WHERE id = ? OR LOWER(name) = ?',
    galleryNameOrId,
    galleryNameOrId.toLowerCase()
  );

  if (existingGallery) {
    await db.run(
      'DELETE FROM gallery_image WHERE gallery_id = ? AND image_id = ?',
      existingGallery.id,
      imageId
    );
    const countRow = await db.get<{ cnt: number }>(
      'SELECT COUNT(DISTINCT image_id) as cnt FROM gallery_image WHERE gallery_id = ?',
      existingGallery.id
    );
    await db.run(
      'UPDATE galleries SET item_count = ? WHERE id = ?',
      countRow ? countRow.cnt : 0,
      existingGallery.id
    );
  }
}

export async function getGalleryImageRelations(
  customDb?: SqliteDb
): Promise<GalleryImageRelation[]> {
  const db = customDb || (await getDb());
  const rows = await db.all<GalleryImageRelation[]>(`
    SELECT gi.*, g.name as gallery_name, i.name as image_name, i.relative_path, i.folder_id
    FROM gallery_image gi
    LEFT JOIN galleries g ON gi.gallery_id = g.id
    LEFT JOIN images i ON gi.image_id = i.id
  `);
  return rows || [];
}

export const getGalleryFoldersRelations = getGalleryImageRelations;

export async function saveImageTagRelation(
  rawTagName: string,
  image: { id: string; name: string; folderName?: string; src?: string },
  customDb?: SqliteDb
): Promise<{ tagId: string; tagName: string; imageId: string }> {
  const db = customDb || (await getDb());
  const tagName = rawTagName.trim().replace(/^#/, '');
  if (!tagName) {
    throw new Error('Tag name cannot be empty');
  }

  await ensureImageFolderRecord(db, image);

  let finalTagId: string;
  const existingTag = await db.get<{ id: string; name: string }>(
    'SELECT id, name FROM tags WHERE LOWER(name) = ?',
    tagName.toLowerCase()
  );
  if (existingTag) {
    finalTagId = existingTag.id;
  } else {
    finalTagId = `tag-${tagName.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;
    await db.run('INSERT INTO tags (id, name) VALUES (?, ?)', finalTagId, tagName);
  }

  await db.run(
    'INSERT OR IGNORE INTO image_tags (tag_id, image_id) VALUES (?, ?)',
    finalTagId,
    image.id
  );

  return {
    tagId: finalTagId,
    tagName,
    imageId: image.id,
  };
}

export async function getImageTags(
  imageId: string,
  customDb?: SqliteDb
): Promise<string[]> {
  const db = customDb || (await getDb());
  const rows = await db.all<Array<{ name: string }>>(
    `SELECT t.name
     FROM image_tags it
     JOIN tags t ON it.tag_id = t.id
     WHERE it.image_id = ?`,
    imageId
  );
  return (rows || []).map((r) => r.name);
}

export async function removeImageTagRelation(
  rawTagName: string,
  imageId: string,
  customDb?: SqliteDb
): Promise<void> {
  const db = customDb || (await getDb());
  const tagName = rawTagName.trim().replace(/^#/, '');
  const tagRow = await db.get<{ id: string }>(
    'SELECT id FROM tags WHERE LOWER(name) = ?',
    tagName.toLowerCase()
  );
  if (tagRow) {
    await db.run(
      'DELETE FROM image_tags WHERE tag_id = ? AND image_id = ?',
      tagRow.id,
      imageId
    );
  }
}

export async function getAllImageTagRelations(
  customDb?: SqliteDb
): Promise<ImageTagRelation[]> {
  const db = customDb || (await getDb());
  const rows = await db.all<ImageTagRelation[]>(`
    SELECT it.*, t.name as tag_name, i.name as image_name, i.relative_path
    FROM image_tags it
    LEFT JOIN tags t ON it.tag_id = t.id
    LEFT JOIN images i ON it.image_id = i.id
  `);
  return rows || [];
}

export async function saveFavorite(
  imageId: string,
  isFavorite: boolean,
  imageName?: string,
  relativePath?: string,
  folderId?: string,
  customDb?: SqliteDb
): Promise<void> {
  const db = customDb || (await getDb());
  if (isFavorite) {
    await db.run(
      `INSERT OR REPLACE INTO favorites (image_id, image_name, relative_path, folder_id)
       VALUES (?, ?, ?, ?)`,
      imageId,
      imageName || null,
      relativePath || null,
      folderId || null
    );
  } else {
    await db.run('DELETE FROM favorites WHERE image_id = ?', imageId);
  }
}

export async function getFavoriteImageIds(
  customDb?: SqliteDb
): Promise<{ ids: Set<string>; names: Set<string> }> {
  const db = customDb || (await getDb());
  const rows = await db.all<Array<{ image_id: string | null; image_name: string | null }>>(
    'SELECT image_id, image_name FROM favorites'
  );
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const row of rows || []) {
    if (row.image_id) ids.add(row.image_id);
    if (row.image_name) names.add(row.image_name);
  }
  return { ids, names };
}

export async function getAllFavorites(
  customDb?: SqliteDb
): Promise<FavoriteRecord[]> {
  const db = customDb || (await getDb());
  const rows = await db.all<FavoriteRecord[]>(
    'SELECT * FROM favorites ORDER BY created_at DESC'
  );
  return rows || [];
}

export async function cleanDatabase(customDb?: SqliteDb): Promise<void> {
  const nextLock = saveFoldersLock.then(async () => {
    const db = customDb || (await getDb());
    await runInTransaction(db, async () => {
      await db.run('DELETE FROM thumbnails');
      await db.run('DELETE FROM gallery_image');
      await db.run('DELETE FROM image_tags');
      await db.run('DELETE FROM favorites');
      await db.run('DELETE FROM images');
      await db.run('DELETE FROM tags');
      await db.run('DELETE FROM folders');
      await db.run('DELETE FROM galleries');
    });
    await saveAllGalleries(DEFAULT_GALLERIES, db);
  });

  saveFoldersLock = nextLock.catch(() => {});
  return nextLock;
}
