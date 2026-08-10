import sqlite3 from 'sqlite3';
import { open, Database } from 'sqlite';
import path from 'path';
import fs from 'fs';

export interface SubfolderItem {
  id: string;
  name: string;
  path?: string;
  itemCount?: number;
  expanded?: boolean;
  subfolders?: SubfolderItem[];
}

export interface FolderItem {
  id: string;
  name: string;
  path?: string;
  itemCount: number;
  expanded?: boolean;
  subfolders?: SubfolderItem[];
}

export interface GalleryItemCategory {
  id: string;
  name: string;
  itemCount: number;
  colorClass: string;
}

export interface ImageItem {
  id: string;
  name: string;
  relativePath?: string;
  folderId?: string;
}

export interface GalleryFolderRelation {
  id?: number;
  galleryId: string;
  folderId: string;
  imageId?: string;
  createdAt?: string;
}

export const DEFAULT_FOLDER_INFO_MAP: Record<string, SubfolderItem[]> = {};

export function ensureFolderInfo(folder: FolderItem): FolderItem {
  return {
    ...folder,
    subfolders: folder.subfolders || [],
  };
}

export const DEFAULT_FOLDERS: FolderItem[] = [];

export const DEFAULT_GALLERIES: GalleryItemCategory[] = [
  { id: 'gal-1', name: 'Featured Highlights', itemCount: 6, colorClass: 'text-indigo-400' },
  { id: 'gal-2', name: 'Cyberpunk Collection', itemCount: 4, colorClass: 'text-cyan-400' },
  { id: 'gal-3', name: 'Architectural Gems', itemCount: 5, colorClass: 'text-amber-400' },
  { id: 'gal-4', name: 'Fine Art Portfolio', itemCount: 3, colorClass: 'text-purple-400' },
];

let dbPromise: Promise<Database<sqlite3.Database, sqlite3.Statement>> | null = null;

export function resetDbInstance() {
  dbPromise = null;
}

export async function getDb(overridePath?: string): Promise<Database<sqlite3.Database, sqlite3.Statement>> {
  if (overridePath) {
    const db = await open({
      filename: overridePath,
      driver: sqlite3.Database,
    });
    await db.exec(`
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
    return db;
  }

  if (!dbPromise) {
    const dbPath = process.env.SQLITE_DB_PATH || path.join(process.cwd(), 'gallery.db');
    
    const initDb = async () => {
      try {
        const db = await open({
          filename: dbPath,
          driver: sqlite3.Database,
        });
        await db.exec(`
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
        return db;
      } catch (err: any) {
        if (err && (err.code === 'SQLITE_CORRUPT' || String(err).includes('malformed'))) {
          console.warn('SQLite database is corrupt, removing corrupted file and recreating:', dbPath);
          try {
            if (fs.existsSync(dbPath)) {
              fs.unlinkSync(dbPath);
            }
          } catch (unlinkErr) {
            console.error('Failed to unlink corrupt DB:', unlinkErr);
          }
          const db = await open({
            filename: dbPath,
            driver: sqlite3.Database,
          });
          await db.exec(`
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
          `);
          return db;
        }
        dbPromise = null;
        throw err;
      }
    };

    dbPromise = initDb();
  }
  return dbPromise;
}

export async function getAllFolders(
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
): Promise<FolderItem[]> {
  const db = customDb || (await getDb());
  const rows = await db.all('SELECT * FROM folders ORDER BY sort_order ASC');
  if (!rows || rows.length === 0) {
    await saveAllFolders(DEFAULT_FOLDERS, db);
    return DEFAULT_FOLDERS.map(ensureFolderInfo);
  }
  return rows.map((row: any) => {
    let subfolders: SubfolderItem[] = [];
    try {
      if (row.subfolders_json) {
        subfolders = JSON.parse(row.subfolders_json);
      }
    } catch (e) {
      subfolders = [];
    }
    const folder: FolderItem = {
      id: row.id,
      name: row.name,
      path: row.path || undefined,
      itemCount: row.item_count,
      expanded: Boolean(row.expanded),
      subfolders: Array.isArray(subfolders) ? subfolders : [],
    };
    return ensureFolderInfo(folder);
  });
}

let saveFoldersLock: Promise<void> = Promise.resolve();

export async function saveAllFolders(
  folders: FolderItem[],
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
): Promise<void> {
  const nextLock = saveFoldersLock.then(async () => {
    const db = customDb || (await getDb());
    try {
      await db.exec('BEGIN TRANSACTION');
    } catch (txErr: any) {
      if (txErr && (String(txErr.message).includes('transaction') || String(txErr).includes('transaction'))) {
        try {
          await db.exec('ROLLBACK');
        } catch (_) {}
        await db.exec('BEGIN TRANSACTION');
      } else {
        throw txErr;
      }
    }

    try {
      await db.run('DELETE FROM folders');
      const stmt = await db.prepare(
        'INSERT INTO folders (id, name, path, item_count, expanded, subfolders_json, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)'
      );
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
      await stmt.finalize();
      await db.exec('COMMIT');
    } catch (err) {
      try {
        await db.exec('ROLLBACK');
      } catch (_) {}
      throw err;
    }
  });

  saveFoldersLock = nextLock.catch(() => {});
  return nextLock;
}

export async function deleteFolderById(
  id: string,
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
): Promise<FolderItem[]> {
  const db = customDb || (await getDb());
  await db.run('DELETE FROM folders WHERE id = ?', id);
  return getAllFolders(db);
}

export async function getAllGalleries(
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
): Promise<GalleryItemCategory[]> {
  const db = customDb || (await getDb());
  const rows = await db.all(`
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
  return rows.map((row: any) => ({
    id: row.id,
    name: row.name,
    itemCount: row.relation_count > 0 ? row.relation_count : (row.item_count ?? 0),
    colorClass: row.color_class || 'text-indigo-400',
  }));
}

let saveGalleriesLock: Promise<void> = Promise.resolve();

export async function saveAllGalleries(
  galleries: GalleryItemCategory[],
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
): Promise<void> {
  const nextLock = saveGalleriesLock.then(async () => {
    const db = customDb || (await getDb());
    try {
      await db.exec('BEGIN TRANSACTION');
    } catch (txErr: any) {
      if (txErr && (String(txErr.message).includes('transaction') || String(txErr).includes('transaction'))) {
        try {
          await db.exec('ROLLBACK');
        } catch (_) {}
        await db.exec('BEGIN TRANSACTION');
      } else {
        throw txErr;
      }
    }

    try {
      await db.run('DELETE FROM galleries');
      const stmt = await db.prepare(
        'INSERT INTO galleries (id, name, item_count, color_class, sort_order) VALUES (?, ?, ?, ?, ?)'
      );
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
      await stmt.finalize();
      await db.exec('COMMIT');
    } catch (err) {
      try {
        await db.exec('ROLLBACK');
      } catch (_) {}
      throw err;
    }
  });

  saveGalleriesLock = nextLock.catch(() => {});
  return nextLock;
}

export async function deleteGalleryById(
  id: string,
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
): Promise<GalleryItemCategory[]> {
  const db = customDb || (await getDb());
  await db.run('DELETE FROM galleries WHERE id = ?', id);
  return getAllGalleries(db);
}

export async function saveGalleryImageRelation(
  galleryNameOrId: string,
  image: { id: string; name: string; folderName?: string; src?: string },
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
): Promise<{ galleryId: string; folderId: string; imageId: string }> {
  const db = customDb || (await getDb());
  const folderName = image.folderName || 'General';
  const folderId = `f-${folderName}`.replace(/[^a-zA-Z0-9-]/g, '_');

  // Check existing folder in folders table
  const existingFolder = await db.get(
    'SELECT id FROM folders WHERE id = ? OR LOWER(name) = ?',
    folderId,
    folderName.toLowerCase()
  );
  let finalFolderId = folderId;
  if (!existingFolder) {
    await db.run(
      'INSERT INTO folders (id, name, path, item_count, expanded, subfolders_json, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
      folderId,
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

  // Calculate relative path to folder
  const relativePath = image.src || `/images/${folderName}/${image.name}`;

  // Upsert into images table (associating image to folders table via folder_id)
  await db.run(
    `INSERT INTO images (id, name, relative_path, folder_id)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       relative_path = excluded.relative_path,
       folder_id = excluded.folder_id`,
    image.id,
    image.name,
    relativePath,
    finalFolderId
  );

  // Get or create gallery in galleries table
  let finalGalleryId = galleryNameOrId;
  const existingGallery = await db.get(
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

  // Insert relationship into gallery_image table (direct gallery-image association)
  await db.run(
    `INSERT OR IGNORE INTO gallery_image (gallery_id, image_id) VALUES (?, ?)`,
    finalGalleryId,
    image.id
  );

  const countRow = await db.get(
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
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
) {
  const db = customDb || (await getDb());
  const existingGallery = await db.get(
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
    const countRow = await db.get(
      'SELECT COUNT(DISTINCT image_id) as cnt FROM gallery_image WHERE gallery_id = ?',
      existingGallery.id
    );
    const newCount = countRow ? countRow.cnt : 0;
    await db.run(
      'UPDATE galleries SET item_count = ? WHERE id = ?',
      newCount,
      existingGallery.id
    );
  }
}

export async function getGalleryImageRelations(
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
): Promise<any[]> {
  const db = customDb || (await getDb());
  const rows = await db.all(`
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
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
) {
  const db = customDb || (await getDb());
  const tagName = rawTagName.trim().replace(/^#/, '');
  if (!tagName) {
    throw new Error('Tag name cannot be empty');
  }

  const folderName = image.folderName || 'General';
  let finalFolderId: string | null = null;

  const folderRow = await db.get(
    'SELECT id FROM folders WHERE LOWER(name) = ? OR id = ?',
    folderName.toLowerCase(),
    folderName
  );
  if (folderRow) {
    finalFolderId = folderRow.id;
  } else {
    finalFolderId = `folder-${folderName.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;
    await db.run(
      'INSERT INTO folders (id, name, path, item_count, expanded, subfolders_json, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
      finalFolderId,
      folderName,
      `/${folderName}`,
      1,
      1,
      '[]',
      0
    );
  }

  const relativePath = image.src || `/images/${folderName}/${image.name}`;

  // Upsert image
  await db.run(
    `INSERT INTO images (id, name, relative_path, folder_id)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       relative_path = excluded.relative_path,
       folder_id = excluded.folder_id`,
    image.id,
    image.name,
    relativePath,
    finalFolderId
  );

  // Get or create tag in tags table
  let finalTagId: string;
  const existingTag = await db.get(
    'SELECT id, name FROM tags WHERE LOWER(name) = ?',
    tagName.toLowerCase()
  );
  if (existingTag) {
    finalTagId = existingTag.id;
  } else {
    finalTagId = `tag-${tagName.toLowerCase().replace(/[^a-z0-9]/g, '-')}`;
    await db.run(
      'INSERT INTO tags (id, name) VALUES (?, ?)',
      finalTagId,
      tagName
    );
  }

  // Insert relationship into image_tags table
  await db.run(
    `INSERT OR IGNORE INTO image_tags (tag_id, image_id) VALUES (?, ?)`,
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
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
): Promise<string[]> {
  const db = customDb || (await getDb());
  const rows = await db.all(
    `SELECT t.name
     FROM image_tags it
     JOIN tags t ON it.tag_id = t.id
     WHERE it.image_id = ?`,
    imageId
  );
  return (rows || []).map((r: any) => r.name);
}

export async function removeImageTagRelation(
  rawTagName: string,
  imageId: string,
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
) {
  const db = customDb || (await getDb());
  const tagName = rawTagName.trim().replace(/^#/, '');
  const tagRow = await db.get('SELECT id FROM tags WHERE LOWER(name) = ?', tagName.toLowerCase());
  if (tagRow) {
    await db.run('DELETE FROM image_tags WHERE tag_id = ? AND image_id = ?', tagRow.id, imageId);
  }
}

export async function getAllImageTagRelations(
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
): Promise<any[]> {
  const db = customDb || (await getDb());
  const rows = await db.all(`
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
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
) {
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
    try {
      await db.run('UPDATE images SET is_favorite = 1 WHERE id = ? OR name = ?', imageId, imageName || imageId);
    } catch (_) {}
  } else {
    await db.run(
      'DELETE FROM favorites WHERE image_id = ? OR image_name = ? OR (relative_path IS NOT NULL AND relative_path = ?)',
      imageId,
      imageName || imageId,
      relativePath || null
    );
    try {
      await db.run('UPDATE images SET is_favorite = 0 WHERE id = ? OR name = ?', imageId, imageName || imageId);
    } catch (_) {}
  }
}

export async function getFavoriteImageIds(
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
): Promise<{ ids: Set<string>; names: Set<string> }> {
  const db = customDb || (await getDb());
  const rows = await db.all('SELECT image_id, image_name FROM favorites');
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const row of rows || []) {
    if (row.image_id) ids.add(row.image_id);
    if (row.image_name) names.add(row.image_name);
  }
  return { ids, names };
}

export async function getAllFavorites(
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
): Promise<any[]> {
  const db = customDb || (await getDb());
  const rows = await db.all('SELECT * FROM favorites ORDER BY created_at DESC');
  return rows || [];
}

export async function cleanDatabase(
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
): Promise<void> {
  const db = customDb || (await getDb());
  await db.exec(`
    DELETE FROM gallery_image;
    DELETE FROM image_tags;
    DELETE FROM favorites;
    DELETE FROM images;
    DELETE FROM tags;
    DELETE FROM folders;
    DELETE FROM galleries;
  `);
  await saveAllGalleries(DEFAULT_GALLERIES, db);
}



