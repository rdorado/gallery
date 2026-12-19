import type { Database } from 'sqlite';
import type sqlite3 from 'sqlite3';
import {
  ensureUniqueAbsPathIndex,
  repairImageOwnershipAndDuplicates,
} from './repairImageOwnership.js';

export type SqliteDb = Database<sqlite3.Database, sqlite3.Statement>;

interface MigrationStep {
  version: number;
  name: string;
  up: (db: SqliteDb) => Promise<void>;
}

async function addColumnIfMissing(
  db: SqliteDb,
  table: string,
  column: string,
  definition: string
): Promise<void> {
  const columns = await db.all<Array<{ name: string }>>(`PRAGMA table_info(${table})`);
  if (!columns.some((col) => col.name === column)) {
    await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

const MIGRATIONS: MigrationStep[] = [
  {
    version: 1,
    name: '001_extend_images_and_add_thumbnails',
    up: async (db) => {
      await addColumnIfMissing(db, 'images', 'absolute_path', 'TEXT');
      await addColumnIfMissing(db, 'images', 'extension', 'TEXT');
      await addColumnIfMissing(db, 'images', 'size_bytes', 'INTEGER DEFAULT 0');
      await addColumnIfMissing(db, 'images', 'mtime_ms', 'REAL DEFAULT 0');
      await addColumnIfMissing(db, 'images', 'width', 'INTEGER');
      await addColumnIfMissing(db, 'images', 'height', 'INTEGER');
      await addColumnIfMissing(db, 'images', 'dimensions', "TEXT DEFAULT '1920×1080'");
      await addColumnIfMissing(db, 'images', 'format', "TEXT DEFAULT 'PNG'");
      await addColumnIfMissing(db, 'images', 'subfolder_name', 'TEXT');
      await addColumnIfMissing(db, 'images', 'indexing_status', "TEXT DEFAULT 'Indexed'");
      await addColumnIfMissing(db, 'images', 'last_verified_at', 'DATETIME');

      await db.exec(`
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

        CREATE INDEX IF NOT EXISTS idx_images_folder_sub ON images (folder_id, subfolder_name);
        CREATE INDEX IF NOT EXISTS idx_images_abs_path ON images (absolute_path);
        CREATE INDEX IF NOT EXISTS idx_images_rel_path ON images (relative_path);
        CREATE INDEX IF NOT EXISTS idx_images_name_nocase ON images (name COLLATE NOCASE);
        CREATE INDEX IF NOT EXISTS idx_images_format ON images (format);
        CREATE INDEX IF NOT EXISTS idx_images_mtime ON images (mtime_ms);
        CREATE INDEX IF NOT EXISTS idx_images_sig ON images (size_bytes, mtime_ms);
        CREATE INDEX IF NOT EXISTS idx_thumbnails_image_variant ON thumbnails (image_id, variant);
        CREATE INDEX IF NOT EXISTS idx_thumbnails_status_access ON thumbnails (status, last_accessed_at);
        CREATE INDEX IF NOT EXISTS idx_gallery_image_gallery ON gallery_image (gallery_id, image_id);
        CREATE INDEX IF NOT EXISTS idx_image_tags_tag ON image_tags (tag_id, image_id);
      `);
    },
  },
  {
    version: 2,
    name: '002_clear_transient_thumbnail_queue_states',
    up: async (db) => {
      await db.run(
        `UPDATE thumbnails SET status = 'Missing' WHERE status IN ('Queued', 'Processing')`
      );
    },
  },
  {
    version: 3,
    name: '003_add_folder_path_and_deterministic_indexes',
    up: async (db) => {
      await db.exec(`
        CREATE INDEX IF NOT EXISTS idx_folders_path ON folders (path);
        CREATE INDEX IF NOT EXISTS idx_images_folder_name_nocase ON images (folder_id, name COLLATE NOCASE, id);
      `);
    },
  },
  {
    version: 4,
    name: '004_repair_image_ownership_and_dedupe_paths',
    up: async (db) => {
      await repairImageOwnershipAndDuplicates(db);
      await ensureUniqueAbsPathIndex(db);
    },
  },
];

const migratedDbs = new WeakSet<SqliteDb>();

/**
 * Applies idempotent schema migrations without dropping or resetting existing user data.
 */
export async function runMigrations(db: SqliteDb): Promise<void> {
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

  for (const step of MIGRATIONS) {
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
