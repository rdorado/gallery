import initSqlJs, { Database } from 'sql.js';
import fs from 'fs';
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

let dbInstance: Database | null = null;
let currentDbPath: string = '';

export function resetDbInstance() {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch (e) {
      // ignore
    }
  }
  dbInstance = null;
  currentDbPath = '';
}

export async function getDb(overridePath?: string): Promise<Database> {
  const targetPath = overridePath || process.env.SQLITE_DB_PATH || path.join(process.cwd(), 'gallery.sqlite');
  
  if (dbInstance && currentDbPath === targetPath) {
    return dbInstance;
  }

  const SQL = await initSqlJs();
  let db: Database;

  if (fs.existsSync(targetPath)) {
    const filebuffer = fs.readFileSync(targetPath);
    db = new SQL.Database(filebuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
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

  dbInstance = db;
  currentDbPath = targetPath;
  saveDatabaseToFile();

  return db;
}

function saveDatabaseToFile() {
  if (dbInstance && currentDbPath && currentDbPath !== ':memory:') {
    try {
      const data = dbInstance.export();
      const buffer = Buffer.from(data);
      fs.writeFileSync(currentDbPath, buffer);
    } catch (e) {
      console.warn('Failed to persist SQLite database to disk:', e);
    }
  }
}

export async function getAllFolders(customDb?: Database): Promise<FolderItem[]> {
  const db = customDb || (await getDb());
  const stmt = db.prepare('SELECT id, name, path, item_count, expanded FROM folders ORDER BY sort_order ASC');
  
  const folders: FolderItem[] = [];
  while (stmt.step()) {
    const row = stmt.getAsObject() as any;
    folders.push({
      id: row.id,
      name: row.name,
      path: row.path || undefined,
      itemCount: row.item_count,
      expanded: Boolean(row.expanded),
      subfolders: [],
    });
  }
  stmt.free();

  if (folders.length === 0) {
    await saveAllFolders(DEFAULT_FOLDERS, db);
    return DEFAULT_FOLDERS;
  }
  return folders;
}

export async function saveAllFolders(
  folders: FolderItem[],
  customDb?: Database
): Promise<void> {
  const db = customDb || (await getDb());
  
  db.run('BEGIN TRANSACTION');
  try {
    db.run('DELETE FROM folders');
    const stmt = db.prepare(
      'INSERT INTO folders (id, name, path, item_count, expanded, subfolders_json, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    
    for (let i = 0; i < folders.length; i++) {
      const f = folders[i];
      stmt.run([
        f.id,
        f.name,
        f.path || null,
        f.itemCount ?? 0,
        f.expanded ? 1 : 0,
        '[]', // Strictly do not save any subfolder info on the database. Only top-level folder.
        i,
      ]);
    }
    stmt.free();
    db.run('COMMIT');
  } catch (err) {
    db.run('ROLLBACK');
    throw err;
  }

  saveDatabaseToFile();
}

export async function deleteFolderById(
  id: string,
  customDb?: Database
): Promise<FolderItem[]> {
  const db = customDb || (await getDb());
  db.run('DELETE FROM folders WHERE id = ?', [id]);
  saveDatabaseToFile();
  return getAllFolders(db);
}

