import fs from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import { open, type Database } from 'sqlite';
import sqlite3 from 'sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FileOperationsService } from '../electron/main/services/fileOperationsService.js';
import { ImageIndexService } from '../electron/main/services/imageIndexService.js';
import { ensureTables } from '../src/shared/database/db.js';
import type { SyncEventPayload } from '../src/shared/types/domain.js';

async function writeSamplePng(filePath: string, r = 120): Promise<void> {
  await sharp({
    create: { width: 32, height: 24, channels: 4, background: { r, g: 160, b: 220, alpha: 1 } },
  })
    .png()
    .toFile(filePath);
}

describe('FileOperationsService (Delete & Copy Consistency)', () => {
  let tmpRoot = '';
  let srcDir = '';
  let destDir = '';
  let db: Database<sqlite3.Database, sqlite3.Statement>;
  let fileOps: FileOperationsService;
  let indexService: ImageIndexService;

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-fileops-test-'));
    srcDir = path.join(tmpRoot, 'SourceFolder');
    destDir = path.join(tmpRoot, 'DestFolder');
    fs.mkdirSync(srcDir, { recursive: true });
    fs.mkdirSync(destDir, { recursive: true });

    db = await open({ filename: path.join(tmpRoot, 'ops.db'), driver: sqlite3.Database });
    await db.exec('PRAGMA foreign_keys = ON;');
    await ensureTables(db);

    indexService = new ImageIndexService();
    await indexService.ensureFolderRow({ id: 'f-src', name: 'SourceFolder', path: srcDir }, db);
    await indexService.ensureFolderRow({ id: 'f-dest', name: 'DestFolder', path: destDir }, db);

    fileOps = new FileOperationsService();
  });

  afterEach(async () => {
    await db.close();
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('moves files to Trash when available and cleans SQLite, thumbnails, and folder counts only for succeeded items', async () => {
    const fileA = path.join(srcDir, 'a.png');
    const fileMissing = path.join(srcDir, 'missing.png');
    await writeSamplePng(fileA, 50);

    const imgA = indexService.buildImageFromDisk(fileA, 'f-src', 'SourceFolder', srcDir, false)!;
    await indexService.upsertImages('f-src', [imgA], db);
    await db.run(
      `INSERT INTO thumbnails (id, image_id, variant, cache_path, status, source_size_bytes, source_mtime_ms)
       VALUES ('th-a', ?, 'grid-320', ?, 'Ready', ?, ?)`,
      imgA.id,
      path.join(tmpRoot, 'th-a.webp'),
      imgA.sizeBytes ?? 0,
      imgA.mtimeMs ?? 0
    );

    const trashed: string[] = [];
    const events: SyncEventPayload[] = [];
    const res = await fileOps.deleteImages(
      {
        items: [
          { id: imgA.id, name: imgA.name, absolutePath: fileA, folderId: 'f-src', folderName: 'SourceFolder' },
          { id: 'img-missing', name: 'missing.png', absolutePath: fileMissing, folderId: 'f-src', folderName: 'SourceFolder' },
        ],
      },
      {
        db,
        trashItem: async (p) => {
          trashed.push(p);
          fs.unlinkSync(p);
        },
        onSyncEvent: (ev) => events.push(ev),
      }
    );

    expect(trashed).toEqual([path.resolve(fileA)]);
    expect(res.succeeded).toHaveLength(1);
    expect(res.succeeded[0].method).toBe('trash');
    expect(res.failed).toHaveLength(1);
    expect(res.failed[0].errorCode).toBe('ENOENT');

    expect(await indexService.getImageById(imgA.id, db)).toBeNull();
    const thumbRow = await db.get('SELECT * FROM thumbnails WHERE image_id = ?', imgA.id);
    expect(thumbRow).toBeUndefined();
    expect(events.some((e) => e.type === 'file-deleted' && e.imageId === imgA.id)).toBe(true);
    expect(events.some((e) => e.type === 'folder-counts-updated')).toBe(true);
  });

  it('never silently falls back to permanent deletion when OS Trash is unavailable', async () => {
    const fileKeep = path.join(srcDir, 'keep_me.png');
    await writeSamplePng(fileKeep, 90);
    const imgKeep = indexService.buildImageFromDisk(fileKeep, 'f-src', 'SourceFolder', srcDir, false)!;
    await indexService.upsertImages('f-src', [imgKeep], db);

    const firstAttempt = await fileOps.deleteImages(
      {
        items: [{ id: imgKeep.id, name: imgKeep.name, absolutePath: fileKeep, folderId: 'f-src' }],
      },
      {
        db,
        trashItem: async () => {
          throw new Error('Trash daemon not available');
        },
      }
    );

    expect(firstAttempt.succeeded).toHaveLength(0);
    expect(firstAttempt.trashUnavailableCount).toBe(1);
    expect(firstAttempt.failed[0].trashUnavailable).toBe(true);
    // File and SQLite record MUST remain intact
    expect(fs.existsSync(fileKeep)).toBe(true);
    expect(await indexService.getImageById(imgKeep.id, db)).not.toBeNull();

    // Only explicit allowPermanent removes it
    const explicitAttempt = await fileOps.deleteImages(
      {
        items: [{ id: imgKeep.id, name: imgKeep.name, absolutePath: fileKeep, folderId: 'f-src' }],
        allowPermanent: true,
      },
      { db }
    );
    expect(explicitAttempt.succeeded).toHaveLength(1);
    expect(explicitAttempt.succeeded[0].method).toBe('permanent');
    expect(fs.existsSync(fileKeep)).toBe(false);
    expect(await indexService.getImageById(imgKeep.id, db)).toBeNull();
  });

  it('copies original bytes atomically, resolves conflicts (ask, skip, keep-both, replace), and indexes without duplicates', async () => {
    const file1 = path.join(srcDir, 'scene.png');
    await writeSamplePng(file1, 10);
    const originalBytes = fs.readFileSync(file1);
    const img1 = indexService.buildImageFromDisk(file1, 'f-src', 'SourceFolder', srcDir, false)!;
    await indexService.upsertImages('f-src', [img1], db);

    // 1. Clean copy into registered DestFolder
    const copyRes1 = await fileOps.copyImages(
      {
        items: [{ id: img1.id, name: img1.name, absolutePath: file1, folderId: 'f-src' }],
        destinationDir: destDir,
        conflictStrategy: 'ask',
      },
      { db }
    );
    expect(copyRes1.copied).toHaveLength(1);
    const destFile = path.join(destDir, 'scene.png');
    expect(fs.readFileSync(destFile).equals(originalBytes)).toBe(true);
    // Verify no leftover temp files
    expect(fs.readdirSync(destDir).some((n) => n.startsWith('.tmp-gallery-'))).toBe(false);
    // Indexed once in SQLite with no eager thumbnail row
    const destRows = await db.all('SELECT id FROM images WHERE folder_id = ?', 'f-dest');
    expect(destRows).toHaveLength(1);
    const thumbCount = await db.get<{ cnt: number }>(
      'SELECT COUNT(*) as cnt FROM thumbnails WHERE image_id = ?',
      destRows[0].id
    );
    expect(thumbCount?.cnt ?? 0).toBe(0);

    // 2. Ask conflict detection
    const askRes = await fileOps.copyImages(
      {
        items: [{ id: img1.id, name: img1.name, absolutePath: file1 }],
        destinationDir: destDir,
        conflictStrategy: 'ask',
      },
      { db }
    );
    expect(askRes.conflicts).toHaveLength(1);
    expect(askRes.copied).toHaveLength(0);

    // 3. Skip conflict
    const skipRes = await fileOps.copyImages(
      {
        items: [{ id: img1.id, name: img1.name, absolutePath: file1 }],
        destinationDir: destDir,
        conflictStrategy: 'skip',
      },
      { db }
    );
    expect(skipRes.skipped).toHaveLength(1);

    // 4. Keep both creates scene (1).png
    const keepBothRes = await fileOps.copyImages(
      {
        items: [{ id: img1.id, name: img1.name, absolutePath: file1 }],
        destinationDir: destDir,
        conflictStrategy: 'keep-both',
      },
      { db }
    );
    expect(keepBothRes.copied).toHaveLength(1);
    expect(fs.existsSync(path.join(destDir, 'scene (1).png'))).toBe(true);

    // 5. Replace overwrites without duplicating SQLite row
    await writeSamplePng(file1, 240);
    const updatedBytes = fs.readFileSync(file1);
    const replaceRes = await fileOps.copyImages(
      {
        items: [{ id: img1.id, name: img1.name, absolutePath: file1 }],
        destinationDir: destDir,
        conflictStrategy: 'replace',
      },
      { db }
    );
    expect(replaceRes.copied).toHaveLength(1);
    expect(fs.readFileSync(destFile).equals(updatedBytes)).toBe(true);
    const finalDestRows = await db.all('SELECT name FROM images WHERE folder_id = ?', 'f-dest');
    expect(finalDestRows.map((r) => r.name).sort()).toEqual(['scene (1).png', 'scene.png']);

    // 6. Same-path replace fails safely without corrupting original
    const sameRes = await fileOps.copyImages(
      {
        items: [{ id: img1.id, name: img1.name, absolutePath: file1 }],
        destinationDir: srcDir,
        conflictStrategy: 'replace',
      },
      { db }
    );
    expect(sameRes.failed).toHaveLength(1);
    expect(sameRes.failed[0].errorCode).toBe('SAME_PATH');
    expect(fs.existsSync(file1)).toBe(true);
  });

  it('supports operation cancellation and reports invalid destination folders cleanly', async () => {
    const file1 = path.join(srcDir, 'cancel_me.png');
    await writeSamplePng(file1, 100);

    fileOps.cancelOperation('op-123');
    const cancelledRes = await fileOps.copyImages(
      {
        items: [{ id: 'c1', name: 'cancel_me.png', absolutePath: file1 }],
        destinationDir: destDir,
        conflictStrategy: 'ask',
        operationId: 'op-123',
      },
      { db }
    );
    expect(cancelledRes.cancelled).toBe(true);
    expect(cancelledRes.copied).toHaveLength(0);

    const badDestRes = await fileOps.copyImages(
      {
        items: [{ id: 'c1', name: 'cancel_me.png', absolutePath: file1 }],
        destinationDir: path.join(tmpRoot, 'does-not-exist'),
        conflictStrategy: 'ask',
      },
      { db }
    );
    expect(badDestRes.failed).toHaveLength(1);
    expect(badDestRes.failed[0].errorCode).toBe('ENOENT');
  });
});
