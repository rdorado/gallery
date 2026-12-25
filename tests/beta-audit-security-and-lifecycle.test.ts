import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isTrustedIpcSenderUrl } from '../electron/main/ipc/security.js';
import {
  resolveAllowedExternalMediaPath,
  resolveAllowedLocalMediaPath,
} from '../electron/main/services/mediaProtocolSecurity.js';
import {
  backupCorruptDatabaseFiles,
  closeDb,
  configureDbPath,
  getDb,
  resetDbInstance,
  saveAllFolders,
} from '../src/shared/database/db.js';
import { FolderRegistryService } from '../electron/main/services/folderRegistryService.js';
import {
  configureImagesBaseDir,
  scanExternalDirectory,
} from '../electron/main/services/fileScanner.js';
import {
  configureThumbnailCacheDir,
  ThumbnailCacheService,
} from '../electron/main/services/thumbnailCacheService.js';

describe('Beta audit security and lifecycle safeguards', () => {
  let tmpDir: string;
  let registeredDir: string;
  let outsideDir: string;
  let localImagesDir: string;
  let thumbCacheDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-audit-test-'));
    registeredDir = path.join(tmpDir, 'registered');
    outsideDir = path.join(tmpDir, 'outside');
    localImagesDir = path.join(tmpDir, 'local-images');
    thumbCacheDir = path.join(tmpDir, 'thumb-cache');
    fs.mkdirSync(registeredDir, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.mkdirSync(localImagesDir, { recursive: true });
    fs.mkdirSync(thumbCacheDir, { recursive: true });
    configureImagesBaseDir(localImagesDir);
    configureThumbnailCacheDir(thumbCacheDir);
  });

  afterEach(async () => {
    await closeDb();
    resetDbInstance();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('blocks media://external requests outside registered folders, non-images, and symlinks', () => {
    const validImg = path.join(registeredDir, 'photo.png');
    const nonImg = path.join(registeredDir, 'notes.txt');
    const outsideImg = path.join(outsideDir, 'secret.png');
    const symlinkToOutside = path.join(registeredDir, 'escape.png');

    fs.writeFileSync(validImg, Buffer.from('fake-png'));
    fs.writeFileSync(nonImg, 'secret text');
    fs.writeFileSync(outsideImg, Buffer.from('outside-png'));
    try {
      fs.symlinkSync(outsideImg, symlinkToOutside);
    } catch {
      // Skip symlink creation on restricted environments
    }

    const ok = resolveAllowedExternalMediaPath(
      `/${encodeURIComponent(validImg)}`,
      [registeredDir],
      localImagesDir
    );
    expect(ok.allowed).toBe(true);
    expect(ok.resolvedPath).toBe(fs.realpathSync(validImg));

    const blockedOutside = resolveAllowedExternalMediaPath(
      `/${encodeURIComponent(outsideImg)}`,
      [registeredDir],
      localImagesDir
    );
    expect(blockedOutside.allowed).toBe(false);

    const blockedNonImg = resolveAllowedExternalMediaPath(
      `/${encodeURIComponent(nonImg)}`,
      [registeredDir],
      localImagesDir
    );
    expect(blockedNonImg.allowed).toBe(false);

    if (fs.existsSync(symlinkToOutside)) {
      const blockedSymlink = resolveAllowedExternalMediaPath(
        `/${encodeURIComponent(symlinkToOutside)}`,
        [registeredDir],
        localImagesDir
      );
      expect(blockedSymlink.allowed).toBe(false);
    }

    const blockedNullByte = resolveAllowedExternalMediaPath(
      `/${encodeURIComponent(validImg)}%00.png`,
      [registeredDir],
      localImagesDir
    );
    expect(blockedNullByte.allowed).toBe(false);

    const blockedDir = resolveAllowedExternalMediaPath(
      `/${encodeURIComponent(registeredDir)}`,
      [registeredDir],
      localImagesDir
    );
    expect(blockedDir.allowed).toBe(false);
  });

  it('blocks media://local traversal, symlinks escaping root, and non-image extensions', () => {
    const folderDir = path.join(localImagesDir, 'Nature');
    fs.mkdirSync(folderDir, { recursive: true });
    const validLocal = path.join(folderDir, 'sky.png');
    const localNonImg = path.join(folderDir, 'config.json');
    const outsideImg = path.join(outsideDir, 'private.png');
    const escapeLink = path.join(folderDir, 'link.png');

    fs.writeFileSync(validLocal, Buffer.from('ok'));
    fs.writeFileSync(localNonImg, '{}');
    fs.writeFileSync(outsideImg, Buffer.from('private'));
    try {
      fs.symlinkSync(outsideImg, escapeLink);
    } catch {
      // Skip symlink creation if unsupported
    }

    expect(resolveAllowedLocalMediaPath(localImagesDir, ['Nature', 'sky.png']).allowed).toBe(true);
    expect(resolveAllowedLocalMediaPath(localImagesDir, ['..', 'outside', 'private.png']).allowed).toBe(false);
    expect(resolveAllowedLocalMediaPath(localImagesDir, ['Nature', 'config.json']).allowed).toBe(false);

    if (fs.existsSync(escapeLink)) {
      expect(resolveAllowedLocalMediaPath(localImagesDir, ['Nature', 'link.png']).allowed).toBe(false);
    }
  });

  it('validates IPC sender origins strictly', () => {
    expect(isTrustedIpcSenderUrl('file:///app/dist/renderer/index.html', undefined)).toBe(true);
    expect(isTrustedIpcSenderUrl('http://localhost:3000/', 'http://localhost:3000')).toBe(true);
    expect(isTrustedIpcSenderUrl('https://evil.example.com/', 'http://localhost:3000')).toBe(false);
    expect(isTrustedIpcSenderUrl('http://localhost:3000/', undefined)).toBe(false);
    expect(isTrustedIpcSenderUrl('javascript:alert(1)', 'http://localhost:3000')).toBe(false);
    expect(isTrustedIpcSenderUrl('', 'http://localhost:3000')).toBe(false);
    expect(isTrustedIpcSenderUrl(undefined, 'http://localhost:3000')).toBe(false);
  });

  it('backs up corrupt SQLite DB and WAL/SHM sidecars without deleting user data', async () => {
    const dbPath = path.join(tmpDir, 'corrupt-test.db');
    fs.writeFileSync(dbPath, 'NOT A VALID SQLITE FILE');
    fs.writeFileSync(`${dbPath}-wal`, 'wal-bytes');
    fs.writeFileSync(`${dbPath}-shm`, 'shm-bytes');

    const backups = backupCorruptDatabaseFiles(dbPath);
    expect(backups.length).toBe(3);
    for (const backupPath of backups) {
      expect(fs.existsSync(backupPath)).toBe(true);
    }
    expect(fs.existsSync(dbPath)).toBe(false);
    expect(fs.existsSync(`${dbPath}-wal`)).toBe(false);
    expect(fs.existsSync(`${dbPath}-shm`)).toBe(false);

    configureDbPath(dbPath);
    const db = await getDb();
    const row = await db.get<{ ok: number }>('SELECT 1 as ok');
    expect(row?.ok).toBe(1);
    await closeDb();
  });

  it('recovers and preserves valid data across closeDb() and reopen', async () => {
    const dbPath = path.join(tmpDir, 'lifecycle.db');
    configureDbPath(dbPath);
    const db1 = await getDb();
    await saveAllFolders([
      {
        id: 'f-ext-1',
        name: 'Photos',
        path: registeredDir,
        itemCount: 0,
        expanded: true,
        subfolders: [],
      },
    ], db1);
    await closeDb();

    configureDbPath(dbPath);
    const db2 = await getDb();
    const check = await db2.get<{ integrity_check: string }>('PRAGMA integrity_check');
    expect(check?.integrity_check).toBe('ok');
    const folders = await db2.all<Array<{ id: string }>>('SELECT id FROM folders');
    expect(folders.map((f) => f.id)).toEqual(['f-ext-1']);
    await closeDb();
  });

  it('never deletes a source image outside thumb-cache during thumbnail invalidation or removal', async () => {
    const dbPath = path.join(tmpDir, 'thumb-safety.db');
    const db = await getDb(dbPath);
    try {
      const sourceFile = path.join(outsideDir, 'precious-source.png');
      fs.writeFileSync(sourceFile, Buffer.from('source-image-data'));

      await db.run(
        `INSERT INTO folders (id, name, path, item_count, expanded, subfolders_json, sort_order)
         VALUES ('f-1', 'Outside', ?, 1, 1, '[]', 0)`,
        outsideDir
      );
      await db.run(
        `INSERT INTO images (id, name, folder_id, absolute_path, size_bytes, mtime_ms, format)
         VALUES ('img-1', 'precious-source.png', 'f-1', ?, 17, 1000, 'PNG')`,
        sourceFile
      );
      // Simulate tampered/stale cache_path pointing at the source image outside thumb-cache
      await db.run(
        `INSERT INTO thumbnails (id, image_id, variant, cache_path, source_size_bytes, source_mtime_ms, generator_version, status, format, byte_size)
         VALUES ('t-1', 'img-1', 'grid-320', ?, 17, 1000, 1, 'Ready', 'webp', 17)`,
        sourceFile
      );

      const cacheService = new ThumbnailCacheService();
      cacheService.configure({ cacheDir: thumbCacheDir, maxDiskBytes: 1 });
      await cacheService.invalidateImage('img-1', db);
      expect(fs.existsSync(sourceFile)).toBe(true);

      await db.run(`UPDATE thumbnails SET status = 'Ready' WHERE id = 't-1'`);
      await cacheService.evictIfNeeded(db);
      expect(fs.existsSync(sourceFile)).toBe(true);

      await db.run(
        `INSERT OR REPLACE INTO thumbnails (id, image_id, variant, cache_path, source_size_bytes, source_mtime_ms, generator_version, status, format, byte_size)
         VALUES ('t-2', 'img-1', 'grid-320', ?, 17, 1000, 1, 'Ready', 'webp', 17)`,
        sourceFile
      );
      await cacheService.removeImageCacheEntries('img-1', db);
      expect(fs.existsSync(sourceFile)).toBe(true);
    } finally {
      await db.close();
    }
  });

  it('does not delete a managed local folder when unregistering an external folder sharing the same name', async () => {
    const dbPath = path.join(tmpDir, 'unregister-safety.db');
    const db = await getDb(dbPath);
    try {
      const localSameNameDir = path.join(localImagesDir, 'Pictures');
      fs.mkdirSync(localSameNameDir, { recursive: true });
      const localFile = path.join(localSameNameDir, 'keep.png');
      fs.writeFileSync(localFile, Buffer.from('keep'));

      const extSameNameDir = path.join(outsideDir, 'Pictures');
      fs.mkdirSync(extSameNameDir, { recursive: true });

      await saveAllFolders(
        [
          {
            id: 'f-ext-pictures',
            name: 'Pictures',
            path: extSameNameDir,
            itemCount: 0,
            expanded: true,
            subfolders: [],
          },
        ],
        db
      );

      const registry = new FolderRegistryService();
      await registry.unregisterFolder('f-ext-pictures', true, db);

      expect(fs.existsSync(localFile)).toBe(true);
      expect(fs.existsSync(extSameNameDir)).toBe(true);
    } finally {
      await db.close();
    }
  });

  it('skips broken symlinks without crashing scanExternalDirectory', () => {
    const validFile = path.join(registeredDir, 'ok.png');
    fs.writeFileSync(validFile, Buffer.from('ok'));
    try {
      fs.symlinkSync(path.join(registeredDir, 'does-not-exist.png'), path.join(registeredDir, 'broken.png'));
    } catch {
      // Skip symlink creation if unsupported
    }

    const res = scanExternalDirectory(registeredDir);
    expect(res.images.some((i) => i.name === 'ok.png')).toBe(true);
  });
});
