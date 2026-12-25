import fs from 'fs';
import os from 'os';
import path from 'path';
import { open } from 'sqlite';
import sqlite3 from 'sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { ImageIndexService } from '../electron/main/services/imageIndexService.js';
import { ensureTables, saveAllFolders, type SqliteDb } from '../src/shared/database/db.js';
import {
  CURRENT_SCHEMA_VERSION,
  MIGRATIONS,
  runMigrations,
  type MigrationStep,
} from '../src/shared/database/migrations.js';

function tempDbPath(name: string): string {
  return path.join(
    os.tmpdir(),
    `gallery-mig-${name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.db`
  );
}

interface NormalizedSchema {
  tables: Record<
    string,
    {
      columns: Array<{
        cid: number;
        name: string;
        type: string;
        notnull: number;
        dflt_value: string | null;
        pk: number;
      }>;
      foreignKeys: Array<{
        table: string;
        from: string;
        to: string;
        on_update: string;
        on_delete: string;
        match: string;
      }>;
      uniqueConstraints: string[][];
    }
  >;
  indexes: Array<{
    name: string;
    table: string;
    unique: number;
    partial: number;
    whereClause: string | null;
    columns: Array<{ name: string | null; coll: string; desc: number }>;
  }>;
  triggers: Array<{ name: string; tbl_name: string; sql: string | null }>;
}

/**
 * Extracts a deterministic, order-normalized structural snapshot of a SQLite database
 * so we can assert exact equivalence between the legacy v1-v4 chain and consolidated v1.
 */
async function introspectSchema(db: SqliteDb): Promise<NormalizedSchema> {
  const tableRows = await db.all<Array<{ name: string }>>(
    `SELECT name FROM sqlite_master
     WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
     ORDER BY name ASC`
  );

  const tables: NormalizedSchema['tables'] = {};
  const indexes: NormalizedSchema['indexes'] = [];

  for (const { name } of tableRows) {
    const columns = await db.all<NormalizedSchema['tables'][string]['columns']>(
      `PRAGMA table_info(${name})`
    );
    const rawFks = await db.all<
      Array<{
        table: string;
        from: string;
        to: string;
        on_update: string;
        on_delete: string;
        match: string;
      }>
    >(`PRAGMA foreign_key_list(${name})`);
    const foreignKeys = rawFks
      .map(({ table, from, to, on_update, on_delete, match }) => ({
        table,
        from,
        to,
        on_update,
        on_delete,
        match,
      }))
      .sort((a, b) => `${a.from}:${a.table}:${a.to}`.localeCompare(`${b.from}:${b.table}:${b.to}`));

    const rawIdxs = await db.all<
      Array<{ name: string; unique: number; origin: string; partial: number }>
    >(`PRAGMA index_list(${name})`);

    const uniqueConstraints: string[][] = [];

    for (const idx of rawIdxs) {
      const xinfo = await db.all<
        Array<{ seqno: number; name: string | null; coll: string; desc: number; key: number }>
      >(`PRAGMA index_xinfo(${idx.name})`);
      const keyCols = xinfo
        .filter((c) => c.key === 1)
        .sort((a, b) => a.seqno - b.seqno)
        .map((c) => ({ name: c.name, coll: c.coll, desc: c.desc }));

      if (idx.origin === 'u') {
        uniqueConstraints.push(keyCols.map((c) => c.name || ''));
      } else if (idx.origin === 'c') {
        const masterRow = await db.get<{ sql: string | null }>(
          `SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?`,
          idx.name
        );
        const whereMatch = masterRow?.sql?.match(/\bWHERE\s+(.+)$/is);
        indexes.push({
          name: idx.name,
          table: name,
          unique: idx.unique,
          partial: idx.partial,
          whereClause: whereMatch ? whereMatch[1].replace(/\s+/g, ' ').trim() : null,
          columns: keyCols,
        });
      }
    }

    uniqueConstraints.sort((a, b) => a.join(',').localeCompare(b.join(',')));
    tables[name] = { columns, foreignKeys, uniqueConstraints };
  }

  indexes.sort((a, b) => a.name.localeCompare(b.name));
  const triggers = await db.all<NormalizedSchema['triggers']>(
    `SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name ASC`
  );

  return { tables, indexes, triggers };
}

/**
 * Rebuilds the exact pre-consolidation schema (legacy db.ts CREATE TABLEs + migrations 001-004)
 * for automated equivalence verification.
 */
async function buildLegacyPreConsolidationSchema(db: SqliteDb): Promise<void> {
  await db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE folders (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      path TEXT,
      item_count INTEGER DEFAULT 0,
      expanded INTEGER DEFAULT 1,
      subfolders_json TEXT DEFAULT '[]',
      sort_order INTEGER DEFAULT 0
    );
    CREATE TABLE galleries (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      item_count INTEGER DEFAULT 0,
      color_class TEXT DEFAULT 'text-indigo-400',
      sort_order INTEGER DEFAULT 0
    );
    CREATE TABLE images (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      relative_path TEXT,
      folder_id TEXT,
      FOREIGN KEY (folder_id) REFERENCES folders (id) ON DELETE CASCADE
    );
    CREATE TABLE gallery_image (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      gallery_id TEXT NOT NULL,
      image_id TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (gallery_id) REFERENCES galleries (id) ON DELETE CASCADE,
      FOREIGN KEY (image_id) REFERENCES images (id) ON DELETE CASCADE,
      UNIQUE(gallery_id, image_id)
    );
    CREATE TABLE tags (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE image_tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tag_id TEXT NOT NULL,
      image_id TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (tag_id) REFERENCES tags (id) ON DELETE CASCADE,
      FOREIGN KEY (image_id) REFERENCES images (id) ON DELETE CASCADE,
      UNIQUE(tag_id, image_id)
    );
    CREATE TABLE favorites (
      image_id TEXT PRIMARY KEY,
      image_name TEXT,
      relative_path TEXT,
      folder_id TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Migration 001
    ALTER TABLE images ADD COLUMN absolute_path TEXT;
    ALTER TABLE images ADD COLUMN extension TEXT;
    ALTER TABLE images ADD COLUMN size_bytes INTEGER DEFAULT 0;
    ALTER TABLE images ADD COLUMN mtime_ms REAL DEFAULT 0;
    ALTER TABLE images ADD COLUMN width INTEGER;
    ALTER TABLE images ADD COLUMN height INTEGER;
    ALTER TABLE images ADD COLUMN dimensions TEXT DEFAULT '1920×1080';
    ALTER TABLE images ADD COLUMN format TEXT DEFAULT 'PNG';
    ALTER TABLE images ADD COLUMN subfolder_name TEXT;
    ALTER TABLE images ADD COLUMN indexing_status TEXT DEFAULT 'Indexed';
    ALTER TABLE images ADD COLUMN last_verified_at DATETIME;

    CREATE TABLE thumbnails (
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
    CREATE INDEX idx_images_folder_sub ON images (folder_id, subfolder_name);
    CREATE INDEX idx_images_abs_path ON images (absolute_path);
    CREATE INDEX idx_images_rel_path ON images (relative_path);
    CREATE INDEX idx_images_name_nocase ON images (name COLLATE NOCASE);
    CREATE INDEX idx_images_format ON images (format);
    CREATE INDEX idx_images_mtime ON images (mtime_ms);
    CREATE INDEX idx_images_sig ON images (size_bytes, mtime_ms);
    CREATE INDEX idx_thumbnails_image_variant ON thumbnails (image_id, variant);
    CREATE INDEX idx_thumbnails_status_access ON thumbnails (status, last_accessed_at);
    CREATE INDEX idx_gallery_image_gallery ON gallery_image (gallery_id, image_id);
    CREATE INDEX idx_image_tags_tag ON image_tags (tag_id, image_id);

    -- Migration 003
    CREATE INDEX idx_folders_path ON folders (path);
    CREATE INDEX idx_images_folder_name_nocase ON images (folder_id, name COLLATE NOCASE, id);

    -- Migration 004
    CREATE UNIQUE INDEX idx_images_unique_abs_path
      ON images (absolute_path)
      WHERE absolute_path IS NOT NULL AND TRIM(absolute_path) != '';
  `);
}

describe('SQLite Consolidated v1 Migration & Schema Equivalence', () => {
  const createdFiles: string[] = [];

  afterEach(() => {
    for (const f of createdFiles.splice(0, createdFiles.length)) {
      for (const suffix of ['', '-wal', '-shm']) {
        if (fs.existsSync(f + suffix)) {
          try {
            fs.unlinkSync(f + suffix);
          } catch {
            // Ignore cleanup errors
          }
        }
      }
    }
  });

  it('produces a schema 100% equivalent to the legacy v1-v4 migration chain and records version 1', async () => {
    const legacyDb = await open({ filename: ':memory:', driver: sqlite3.Database });
    const consolidatedPath = tempDbPath('v1-fresh');
    createdFiles.push(consolidatedPath);
    const freshDb = await open({ filename: consolidatedPath, driver: sqlite3.Database });

    await buildLegacyPreConsolidationSchema(legacyDb);
    await ensureTables(freshDb);

    const legacySchema = await introspectSchema(legacyDb);
    const freshSchema = await introspectSchema(freshDb);

    expect(freshSchema).toEqual(legacySchema);
    expect(freshSchema.triggers).toHaveLength(0);
    expect(freshSchema.indexes).toHaveLength(14);
    expect(Object.keys(freshSchema.tables).sort()).toEqual([
      'favorites',
      'folders',
      'galleries',
      'gallery_image',
      'image_tags',
      'images',
      'schema_migrations',
      'tags',
      'thumbnails',
    ]);

    const applied = await freshDb.all<Array<{ version: number; name: string }>>(
      'SELECT version, name FROM schema_migrations ORDER BY version'
    );
    expect(applied).toEqual([{ version: CURRENT_SCHEMA_VERSION, name: '001_initial_schema' }]);
    expect(MIGRATIONS).toHaveLength(1);

    // Confirm AUTOINCREMENT sequence table is present for gallery_image / image_tags
    const seqRow = await freshDb.get<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_sequence'`
    );
    expect(seqRow?.name).toBe('sqlite_sequence');

    // Database integrity and FK checks pass
    expect(await freshDb.get('PRAGMA integrity_check')).toEqual({ integrity_check: 'ok' });
    expect(await freshDb.all('PRAGMA foreign_key_check')).toEqual([]);

    await legacyDb.close();
    await freshDb.close();
  });

  it('preserves existing v1-v4 databases intact and resets transient thumbnail states on reopen', async () => {
    const dbPath = tempDbPath('existing-v4');
    createdFiles.push(dbPath);

    const db = await open({ filename: dbPath, driver: sqlite3.Database });
    await buildLegacyPreConsolidationSchema(db);
    await db.exec(`
      INSERT INTO schema_migrations (version, name) VALUES
        (1, '001_extend_images_and_add_thumbnails'),
        (2, '002_clear_transient_thumbnail_queue_states'),
        (3, '003_add_folder_path_and_deterministic_indexes'),
        (4, '004_repair_image_ownership_and_dedupe_paths');
    `);

    await db.run(
      `INSERT INTO folders (id, name, path, item_count) VALUES ('f-1', 'Landscapes', '/photos/landscapes', 1)`
    );
    await db.run(
      `INSERT INTO images (id, name, relative_path, folder_id, absolute_path)
       VALUES ('img-1', 'sunset.png', '/images/Landscapes/sunset.png', 'f-1', '/photos/landscapes/sunset.png')`
    );
    await db.run(`INSERT INTO galleries (id, name, item_count) VALUES ('g-1', 'Best Shots', 1)`);
    await db.run(`INSERT INTO gallery_image (gallery_id, image_id) VALUES ('g-1', 'img-1')`);
    await db.run(`INSERT INTO tags (id, name) VALUES ('t-1', 'sunset')`);
    await db.run(`INSERT INTO image_tags (tag_id, image_id) VALUES ('t-1', 'img-1')`);
    await db.run(
      `INSERT INTO favorites (image_id, image_name, folder_id) VALUES ('img-1', 'sunset.png', 'f-1')`
    );
    await db.run(
      `INSERT INTO thumbnails (id, image_id, variant, cache_path, status)
       VALUES ('th-1', 'img-1', 'grid-320', '/tmp/th-1.webp', 'Processing')`
    );

    // Opening with consolidated runner must preserve all data and schema_migrations history
    await ensureTables(db);
    await runMigrations(db);

    expect(await db.all('SELECT * FROM folders')).toHaveLength(1);
    expect(await db.all('SELECT * FROM images')).toHaveLength(1);
    expect(await db.all('SELECT * FROM favorites')).toHaveLength(1);
    expect(await db.all('SELECT * FROM gallery_image')).toHaveLength(1);
    expect(await db.all('SELECT * FROM image_tags')).toHaveLength(1);
    const migHistory = await db.all<Array<{ version: number }>>(
      'SELECT version FROM schema_migrations ORDER BY version'
    );
    expect(migHistory.map((m) => m.version)).toEqual([1, 2, 3, 4]);

    // Transient thumbnail status must be normalized back to Missing
    const thumbRow = await db.get<{ status: string }>(
      `SELECT status FROM thumbnails WHERE id = 'th-1'`
    );
    expect(thumbRow?.status).toBe('Missing');

    // Reopening connection resets newly stuck Queued status cleanly
    await db.run(`UPDATE thumbnails SET status = 'Queued' WHERE id = 'th-1'`);
    const dbReopen = await open({ filename: dbPath, driver: sqlite3.Database });
    await ensureTables(dbReopen);
    const reopenedThumb = await dbReopen.get<{ status: string }>(
      `SELECT status FROM thumbnails WHERE id = 'th-1'`
    );
    expect(reopenedThumb?.status).toBe('Missing');
    expect(await dbReopen.get('PRAGMA integrity_check')).toEqual({ integrity_check: 'ok' });

    await dbReopen.close();
    await db.close();
  });

  it('rolls back failed migrations atomically without leaving partial state or recording the failed version', async () => {
    const dbPath = tempDbPath('rollback');
    createdFiles.push(dbPath);

    const db = await open({ filename: dbPath, driver: sqlite3.Database });
    await ensureTables(db);

    const failingStep: MigrationStep = {
      version: 2,
      name: '002_simulated_failure',
      up: async (conn) => {
        await conn.exec(`CREATE TABLE temp_should_rollback (id TEXT PRIMARY KEY)`);
        await conn.run(`INSERT INTO folders (id, name, path) VALUES ('f-bad', 'ShouldRollback', '/bad')`);
        throw new Error('Simulated migration failure');
      },
    };

    await expect(runMigrations(db, [...MIGRATIONS, failingStep])).rejects.toThrow(
      'Simulated migration failure'
    );

    const applied = await db.all<Array<{ version: number }>>(
      'SELECT version FROM schema_migrations ORDER BY version'
    );
    expect(applied.map((r) => r.version)).toEqual([1]);

    const leakedTable = await db.get(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'temp_should_rollback'`
    );
    expect(leakedTable).toBeUndefined();
    expect(await db.get('SELECT id FROM folders WHERE id = ?', 'f-bad')).toBeUndefined();
    expect(await db.get('PRAGMA integrity_check')).toEqual({ integrity_check: 'ok' });

    await db.close();
  });

  it('supports folder registration, image indexing, thumbnail caching, and cascade deletes on fresh v1 DB', async () => {
    const dbPath = tempDbPath('workflow');
    createdFiles.push(dbPath);

    const db = await open({ filename: dbPath, driver: sqlite3.Database });
    await ensureTables(db);

    // 1. Folder registration
    await saveAllFolders(
      [{ id: 'f-1', name: 'Photos', path: '/library/photos', itemCount: 0, expanded: true }],
      db
    );

    // 2. Image indexing & unique abs path constraint
    const indexService = new ImageIndexService();
    await indexService.upsertImages(
      'f-1',
      [
        {
          id: 'img-1',
          name: 'mountain.jpg',
          folderId: 'f-1',
          folderName: 'Photos',
          src: '/images/Photos/mountain.jpg',
          absolutePath: '/library/photos/mountain.jpg',
          relativePath: '/images/Photos/mountain.jpg',
          extension: '.jpg',
          dimensions: '1920×1080',
          width: 1920,
          height: 1080,
          format: 'JPG',
          sizeBytes: 204800,
          mtimeMs: 1700000000000,
        },
      ],
      db
    );

    await expect(
      db.run(
        `INSERT INTO images (id, name, folder_id, absolute_path)
         VALUES ('img-dup', 'mountain.jpg', 'f-1', '/library/photos/mountain.jpg')`
      )
    ).rejects.toThrow();

    // 3. Thumbnail caching
    await db.run(
      `INSERT INTO thumbnails (id, image_id, variant, cache_path, status, source_size_bytes, source_mtime_ms)
       VALUES ('th-1', 'img-1', 'grid-320', '/cache/th-1.webp', 'Ready', 204800, 1700000000000)`
    );

    const page = await indexService.queryImagesPage(
      { activeView: 'folder', folderId: 'f-1', folderName: 'Photos', limit: 20 },
      db
    );
    expect(page.totalCount).toBe(1);
    expect(page.items[0].thumbnailStatus).toBe('Ready');
    expect(page.items[0].thumbnailKey).toBe('th-1');

    // 4. Cascade delete integrity
    await db.run('DELETE FROM folders WHERE id = ?', 'f-1');
    expect(await db.all('SELECT id FROM images')).toHaveLength(0);
    expect(await db.all('SELECT id FROM thumbnails')).toHaveLength(0);
    expect(await db.get('PRAGMA integrity_check')).toEqual({ integrity_check: 'ok' });
    expect(await db.all('PRAGMA foreign_key_check')).toEqual([]);

    await db.close();
  });

  it('saveAllFolders preserves indexed images and thumbnails for retained folders via upsert', async () => {
    const dbPath = tempDbPath('upsert');
    createdFiles.push(dbPath);

    const db = await open({ filename: dbPath, driver: sqlite3.Database });
    await db.exec('PRAGMA foreign_keys = ON;');
    await ensureTables(db);

    await saveAllFolders(
      [
        { id: 'f-keep', name: 'KeepFolder', path: '/keep', itemCount: 1, expanded: true },
        { id: 'f-drop', name: 'DropFolder', path: '/drop', itemCount: 0, expanded: true },
      ],
      db
    );

    await db.run(
      `INSERT INTO images (id, name, folder_id) VALUES ('img-keep', 'keep.png', 'f-keep')`
    );
    await db.run(
      `INSERT INTO images (id, name, folder_id) VALUES ('img-drop', 'drop.png', 'f-drop')`
    );

    // Re-save with f-keep retained (updated count) and f-drop removed
    await saveAllFolders(
      [{ id: 'f-keep', name: 'KeepFolder', path: '/keep', itemCount: 5, expanded: false }],
      db
    );

    const keptImg = await db.get('SELECT * FROM images WHERE id = ?', 'img-keep');
    const droppedImg = await db.get('SELECT * FROM images WHERE id = ?', 'img-drop');
    const keptFolder = await db.get<{ item_count: number; expanded: number }>(
      'SELECT item_count, expanded FROM folders WHERE id = ?',
      'f-keep'
    );

    expect(keptImg).toBeDefined();
    expect(droppedImg).toBeUndefined();
    expect(keptFolder?.item_count).toBe(5);
    expect(keptFolder?.expanded).toBe(0);

    await db.close();
  });
});
