import fs from 'fs';
import os from 'os';
import path from 'path';
import { open } from 'sqlite';
import sqlite3 from 'sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { ensureTables, saveAllFolders } from '../src/shared/database/db.js';
import { runMigrations } from '../src/shared/database/migrations.js';

function tempDbPath(name: string): string {
  return path.join(
    os.tmpdir(),
    `gallery-mig-${name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.db`
  );
}

describe('SQLite Migrations & Non-Destructive Folder Persistence', () => {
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

  it('migrates an existing v0 database safely without losing folders, images, galleries, tags, or favorites', async () => {
    const dbPath = tempDbPath('v0');
    createdFiles.push(dbPath);

    const db = await open({ filename: dbPath, driver: sqlite3.Database });
    await db.exec('PRAGMA foreign_keys = ON;');

    // Create legacy v0 schema before indexing/thumbnail columns existed
    await db.exec(`
      CREATE TABLE folders (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        path TEXT,
        item_count INTEGER DEFAULT 0,
        expanded INTEGER DEFAULT 1,
        subfolders_json TEXT DEFAULT '[]',
        sort_order INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE images (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        relative_path TEXT,
        folder_id TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (folder_id) REFERENCES folders (id) ON DELETE CASCADE
      );
      CREATE TABLE galleries (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        item_count INTEGER DEFAULT 0,
        color_class TEXT DEFAULT 'text-indigo-400',
        sort_order INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE TABLE gallery_image (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        gallery_id TEXT NOT NULL,
        image_id TEXT NOT NULL,
        image_name TEXT,
        relative_path TEXT,
        folder_id TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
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
        image_name TEXT,
        relative_path TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(tag_id, image_id)
      );
      CREATE TABLE favorites (
        image_id TEXT PRIMARY KEY,
        image_name TEXT,
        relative_path TEXT,
        folder_id TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await db.run(
      `INSERT INTO folders (id, name, path, item_count) VALUES ('f-1', 'Landscapes', '/photos/landscapes', 1)`
    );
    await db.run(
      `INSERT INTO images (id, name, relative_path, folder_id) VALUES ('img-1', 'sunset.png', '/images/Landscapes/sunset.png', 'f-1')`
    );
    await db.run(
      `INSERT INTO galleries (id, name, item_count) VALUES ('g-1', 'Best Shots', 1)`
    );
    await db.run(
      `INSERT INTO gallery_image (gallery_id, image_id, image_name) VALUES ('g-1', 'img-1', 'sunset.png')`
    );
    await db.run(`INSERT INTO tags (id, name) VALUES ('t-1', 'sunset')`);
    await db.run(`INSERT INTO image_tags (tag_id, image_id) VALUES ('t-1', 'img-1')`);
    await db.run(
      `INSERT INTO favorites (image_id, image_name, folder_id) VALUES ('img-1', 'sunset.png', 'f-1')`
    );

    await ensureTables(db);
    // Repeat execution should be safely idempotent
    await runMigrations(db);

    const folders = await db.all('SELECT * FROM folders');
    const images = await db.all('SELECT * FROM images');
    const favs = await db.all('SELECT * FROM favorites');
    const galRel = await db.all('SELECT * FROM gallery_image');
    const tagRel = await db.all('SELECT * FROM image_tags');

    expect(folders).toHaveLength(1);
    expect(images).toHaveLength(1);
    expect(images[0].id).toBe('img-1');
    expect(images[0]).toHaveProperty('indexing_status', 'Indexed');
    expect(images[0]).toHaveProperty('mtime_ms', 0);
    expect(favs).toHaveLength(1);
    expect(galRel).toHaveLength(1);
    expect(tagRel).toHaveLength(1);

    // Check thumbnails table and transient state cleanup
    await db.run(
      `INSERT INTO thumbnails (id, image_id, variant, cache_path, status)
       VALUES ('th-1', 'img-1', 'grid-320', '/tmp/th-1.webp', 'Processing')`
    );
    // Simulate reopening connection with transient worker state
    const dbReopen = await open({ filename: dbPath, driver: sqlite3.Database });
    await runMigrations(dbReopen);
    const thumbRow = await dbReopen.get<{ status: string }>(
      `SELECT status FROM thumbnails WHERE id = 'th-1'`
    );
    expect(thumbRow?.status).toBe('Missing');

    await dbReopen.close();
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
