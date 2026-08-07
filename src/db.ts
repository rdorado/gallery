import sqlite3 from 'sqlite3';
import { open, Database } from 'sqlite';
import path from 'path';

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

export const DEFAULT_FOLDERS: FolderItem[] = [
  {
    id: 'f-1',
    name: 'Abstract',
    path: '/library/abstract',
    itemCount: 4,
    expanded: true,
    subfolders: [],
  },
  {
    id: 'f-2',
    name: 'Animals',
    path: '/library/animals',
    itemCount: 3,
    expanded: false,
    subfolders: [],
  },
  {
    id: 'f-3',
    name: 'Architecture',
    path: '/library/architecture',
    itemCount: 2,
    expanded: false,
    subfolders: [],
  },
  {
    id: 'f-4',
    name: 'Landscapes',
    path: '/library/landscapes',
    itemCount: 2,
    expanded: false,
    subfolders: [],
  },
  {
    id: 'f-5',
    name: 'Minimalist',
    path: '/library/minimalist',
    itemCount: 2,
    expanded: false,
    subfolders: [],
  },
  {
    id: 'f-6',
    name: 'Portraits',
    path: '/library/portraits',
    itemCount: 2,
    expanded: false,
    subfolders: [],
  },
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
      )
    `);
    return db;
  }

  if (!dbPromise) {
    const dbPath = process.env.SQLITE_DB_PATH || path.join(process.cwd(), 'gallery.db');
    dbPromise = open({
      filename: dbPath,
      driver: sqlite3.Database,
    }).then(async (db) => {
      await db.exec(`
        CREATE TABLE IF NOT EXISTS folders (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          path TEXT,
          item_count INTEGER DEFAULT 0,
          expanded INTEGER DEFAULT 1,
          subfolders_json TEXT DEFAULT '[]',
          sort_order INTEGER DEFAULT 0
        )
      `);
      return db;
    });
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
    return DEFAULT_FOLDERS;
  }
  return rows.map((row: any) => ({
    id: row.id,
    name: row.name,
    path: row.path || undefined,
    itemCount: row.item_count,
    expanded: Boolean(row.expanded),
    subfolders: [],
  }));
}

export async function saveAllFolders(
  folders: FolderItem[],
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
): Promise<void> {
  const db = customDb || (await getDb());
  await db.exec('BEGIN TRANSACTION');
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
        '[]',
        i
      );
    }
    await stmt.finalize();
    await db.exec('COMMIT');
  } catch (err) {
    await db.exec('ROLLBACK');
    throw err;
  }
}

export async function deleteFolderById(
  id: string,
  customDb?: Database<sqlite3.Database, sqlite3.Statement>
): Promise<FolderItem[]> {
  const db = customDb || (await getDb());
  await db.run('DELETE FROM folders WHERE id = ?', id);
  return getAllFolders(db);
}
