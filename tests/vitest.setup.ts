import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterAll } from 'vitest';

const workerTmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-vitest-worker-'));

if (!process.env.SQLITE_DB_PATH) {
  process.env.SQLITE_DB_PATH = path.join(workerTmpRoot, 'gallery.test.db');
}
if (!process.env.IMAGES_BASE_DIR) {
  process.env.IMAGES_BASE_DIR = path.join(workerTmpRoot, 'images');
  fs.mkdirSync(process.env.IMAGES_BASE_DIR, { recursive: true });
}
if (!process.env.THUMBNAIL_CACHE_DIR) {
  process.env.THUMBNAIL_CACHE_DIR = path.join(workerTmpRoot, 'thumb-cache');
  fs.mkdirSync(process.env.THUMBNAIL_CACHE_DIR, { recursive: true });
}

if (typeof globalThis.fetch === 'function' && typeof window !== 'undefined') {
  const safeOfflineFetch = async () =>
    ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({
        success: true,
        folders: [],
        galleries: [],
        relations: [],
        images: [],
        items: [],
        totalCount: 0,
        totalSizeBytes: 0,
        hasMore: false,
        favoriteIds: [],
        favoriteNames: [],
        favorites: [],
        tags: [],
        results: [],
      }),
    }) as unknown as Response;

  globalThis.fetch = safeOfflineFetch as unknown as typeof fetch;
  window.fetch = safeOfflineFetch as unknown as typeof fetch;
}

afterAll(() => {
  try {
    fs.rmSync(workerTmpRoot, { recursive: true, force: true });
  } catch {
    // Ignore cleanup race errors on Windows/CI
  }
});
