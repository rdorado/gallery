import type { Database } from 'sqlite';
import type sqlite3 from 'sqlite3';

export type SqliteDb = Database<sqlite3.Database, sqlite3.Statement>;

export interface MigrationStep {
  version: number;
  name: string;
  up: (db: SqliteDb) => Promise<void>;
}

export const CURRENT_SCHEMA_VERSION = 1;

/**
 * Consolidated baseline schema (version 1) reproducing the exact final structure
 * previously produced by db.ts + migrations 001 through 004.
 */
export const INITIAL_SCHEMA_SQL = `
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
    absolute_path TEXT,
    extension TEXT,
    size_bytes INTEGER DEFAULT 0,
    mtime_ms REAL DEFAULT 0,
    width INTEGER,
    height INTEGER,
    dimensions TEXT DEFAULT '1920×1080',
    format TEXT DEFAULT 'PNG',
    subfolder_name TEXT,
    indexing_status TEXT DEFAULT 'Indexed',
    last_verified_at DATETIME,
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
  CREATE TABLE IF NOT EXISTS thumbnails (
    id TEXT PRIMARY KEY,
    image_id TEXT NOT NULL,
    variant TEXT NOT NULL DEFAULT 'grid-320',
    cache_path TEXT NOT NULL,
    source_size_bytes INTEGER DEFAULT 0,
    source_mtime_ms REAL DEFAULT 0,
    generator_version INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'Missing',
    format TEXT NOT NULL DEFAULT 'webp',
    width INTEGER,
    height INTEGER,
    byte_size INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_accessed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    error_message TEXT,
    FOREIGN KEY (image_id) REFERENCES images (id) ON DELETE CASCADE,
    UNIQUE(image_id, variant)
  );

  CREATE INDEX IF NOT EXISTS idx_folders_path ON folders (path);
  CREATE INDEX IF NOT EXISTS idx_images_folder_sub ON images (folder_id, subfolder_name);
  CREATE INDEX IF NOT EXISTS idx_images_abs_path ON images (absolute_path);
  CREATE INDEX IF NOT EXISTS idx_images_rel_path ON images (relative_path);
  CREATE INDEX IF NOT EXISTS idx_images_name_nocase ON images (name COLLATE NOCASE);
  CREATE INDEX IF NOT EXISTS idx_images_folder_name_nocase ON images (folder_id, name COLLATE NOCASE, id);
  CREATE INDEX IF NOT EXISTS idx_images_format ON images (format);
  CREATE INDEX IF NOT EXISTS idx_images_mtime ON images (mtime_ms);
  CREATE INDEX IF NOT EXISTS idx_images_sig ON images (size_bytes, mtime_ms);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_images_unique_abs_path
    ON images (absolute_path)
    WHERE absolute_path IS NOT NULL AND TRIM(absolute_path) != '';
  CREATE INDEX IF NOT EXISTS idx_thumbnails_image_variant ON thumbnails (image_id, variant);
  CREATE INDEX IF NOT EXISTS idx_thumbnails_status_access ON thumbnails (status, last_accessed_at);
  CREATE INDEX IF NOT EXISTS idx_gallery_image_gallery ON gallery_image (gallery_id, image_id);
  CREATE INDEX IF NOT EXISTS idx_image_tags_tag ON image_tags (tag_id, image_id);
`;

export const MIGRATIONS: MigrationStep[] = [
  {
    version: CURRENT_SCHEMA_VERSION,
    name: '001_initial_schema',
    up: async (db) => {
      await db.exec(INITIAL_SCHEMA_SQL);
    },
  },
];

const migratedDbs = new WeakSet<SqliteDb>();

/**
 * Applies idempotent versioned schema migrations transactionally without
 * dropping or resetting existing user data.
 */
export async function runMigrations(
  db: SqliteDb,
  steps: MigrationStep[] = MIGRATIONS
): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const appliedRows = await db.all<Array<{ version: number }>>(
    'SELECT version FROM schema_migrations'
  );
  const appliedVersions = new Set((appliedRows || []).map((r) => r.version));

  for (const step of steps) {
    if (appliedVersions.has(step.version)) continue;

    await db.exec('BEGIN TRANSACTION');
    try {
      await step.up(db);
      await db.run(
        'INSERT INTO schema_migrations (version, name) VALUES (?, ?)',
        step.version,
        step.name
      );
      await db.exec('COMMIT');
    } catch (err) {
      try {
        await db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure
      }
      throw err;
    }
  }

  // Normalize any leftover transient worker states once per opened DB connection
  if (!migratedDbs.has(db)) {
    migratedDbs.add(db);
    await db.run(
      `UPDATE thumbnails SET status = 'Missing' WHERE status IN ('Queued', 'Processing')`
    );
  }
}
