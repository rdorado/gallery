import fs from 'fs';
import path from 'path';
import {
  getDb,
  runInTransaction,
  type SqliteDb,
} from '../../../src/shared/database/db.js';
import type {
  ImageCardItem,
  PaginatedImagesQuery,
  PaginatedImagesResult,
  ThumbnailStatus,
} from '../../../src/shared/types/domain.js';
import {
  SUPPORTED_IMAGE_EXTENSIONS,
  formatByteSize,
  getImagesBaseDir,
  parseQuickDimensions,
} from './fileScanner.js';
import {
  deriveSubfolderFromPaths,
  makeStableImageId,
  normalizeCanonicalPath,
  normalizeSubfolderPath,
} from '../../../src/shared/utils/pathUtils.js';

function isDefinitelyMissing(filePath: string): boolean {
  try {
    fs.statSync(filePath);
    return false;
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    return code === 'ENOENT' || code === 'ENOTDIR';
  }
}

export interface IndexedImageRow {
  id: string;
  name: string;
  folder_id: string | null;
  folder_name: string | null;
  subfolder_name: string | null;
  relative_path: string | null;
  absolute_path: string | null;
  extension: string | null;
  size_bytes: number;
  mtime_ms: number;
  width: number | null;
  height: number | null;
  dimensions: string | null;
  format: string | null;
  indexing_status: string | null;
  last_verified_at: string | null;
  is_favorite: number;
  thumb_id: string | null;
  thumb_status: string | null;
  thumb_source_size: number | null;
  thumb_source_mtime: number | null;
  thumb_cache_path: string | null;
}

function mapRowToImageCard(row: IndexedImageRow): ImageCardItem {
  const folderName = row.folder_name || 'General';
  const ext = (row.extension || path.extname(row.name) || '').toLowerCase();
  const format = row.format || ext.replace('.', '').toUpperCase() || 'PNG';
  const isLocal = row.relative_path?.startsWith('/images/');
  const src =
    row.relative_path && isLocal
      ? row.relative_path
      : row.absolute_path
        ? `media://external/${encodeURIComponent(row.absolute_path)}`
        : row.relative_path || `/images/${folderName}/${row.name}`;

  let thumbnailStatus: ThumbnailStatus = (row.thumb_status as ThumbnailStatus) || 'Missing';
  let thumbnailKey: string | undefined;
  let thumbnailUrl: string | undefined;

  if (row.thumb_id && thumbnailStatus === 'Ready') {
    const sizeMatches =
      row.size_bytes === 0 || row.thumb_source_size === row.size_bytes;
    const mtimeMatches =
      row.mtime_ms === 0 ||
      Math.abs((row.thumb_source_mtime ?? 0) - row.mtime_ms) <= 1;

    if (sizeMatches && mtimeMatches) {
      thumbnailKey = row.thumb_id;
      thumbnailUrl = `/api/thumbnails/${encodeURIComponent(row.thumb_id)}`;
    } else {
      thumbnailStatus = 'Invalidated';
    }
  }

  return {
    id: row.id,
    name: row.name,
    folderId: row.folder_id || undefined,
    folderName,
    subfolderName: row.subfolder_name || undefined,
    src,
    absolutePath: row.absolute_path || undefined,
    relativePath: row.relative_path || undefined,
    extension: ext || undefined,
    dimensions: row.dimensions || (ext === '.svg' ? 'Vector SVG' : '1920×1080'),
    width: row.width ?? undefined,
    height: row.height ?? undefined,
    format,
    sizeBytes: row.size_bytes ?? 0,
    mtimeMs: row.mtime_ms ?? 0,
    size: row.size_bytes > 0 ? formatByteSize(row.size_bytes) : undefined,
    modified: row.mtime_ms > 0 ? new Date(row.mtime_ms).toISOString() : undefined,
    indexingStatus: (row.indexing_status as ImageCardItem['indexingStatus']) || 'Indexed',
    lastVerifiedAt: row.last_verified_at || undefined,
    thumbnailUrl,
    thumbnailStatus,
    thumbnailKey,
    isFavorite: Boolean(row.is_favorite),
  };
}

export class ImageIndexService {
  /**
   * Builds a normalized ImageCardItem from a verified filesystem file without duplicating images.
   */
  public buildImageFromDisk(
    fullPath: string,
    folderId: string,
    folderName: string,
    folderRootDir: string,
    isLocalMediaRoot: boolean
  ): ImageCardItem | null {
    const resolved = path.resolve(fullPath);
    if (!fs.existsSync(resolved)) return null;

    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolved);
    } catch {
      return null;
    }
    if (!stat.isFile()) return null;

    const ext = path.extname(resolved).toLowerCase();
    if (!SUPPORTED_IMAGE_EXTENSIONS.has(ext)) return null;

    const relFromFolder = path.relative(folderRootDir, resolved);
    const parts = relFromFolder.split(path.sep).filter(Boolean);
    if (parts.length === 0) return null;

    const fileName = parts[parts.length - 1];
    const subfolderParts = parts.slice(0, -1);
    const subfolderName =
      subfolderParts.length > 0
        ? normalizeSubfolderPath(subfolderParts.join('/')) || undefined
        : undefined;
    const parsedDims = parseQuickDimensions(resolved, ext);

    const relativeUrlPath = isLocalMediaRoot
      ? `/${['images', folderName, ...parts].join('/')}`
      : parts.join('/');

    const id = isLocalMediaRoot
      ? makeStableImageId('img', folderId, parts.join('/'), fileName)
      : makeStableImageId('img-ext', folderRootDir, parts.join('/'), fileName);
    const src = isLocalMediaRoot
      ? relativeUrlPath
      : `media://external/${encodeURIComponent(resolved)}`;

    return {
      id,
      name: fileName,
      folderId,
      folderName,
      subfolderName,
      src,
      absolutePath: resolved,
      relativePath: relativeUrlPath,
      extension: ext,
      dimensions: parsedDims.dimensions,
      width: parsedDims.width,
      height: parsedDims.height,
      format: ext.replace('.', '').toUpperCase(),
      sizeBytes: stat.size,
      mtimeMs: stat.mtimeMs,
      size: stat.size > 0 ? formatByteSize(stat.size) : undefined,
      modified: stat.mtime.toISOString(),
      indexingStatus: 'Indexed',
      lastVerifiedAt: new Date().toISOString(),
      isFavorite: false,
    };
  }

  public async ensureFolderRow(
    folder: { id: string; name: string; path?: string },
    customDb?: SqliteDb
  ): Promise<void> {
    const db = customDb || (await getDb());
    await db.run(
      `INSERT INTO folders (id, name, path, item_count, expanded, subfolders_json, sort_order)
       VALUES (?, ?, ?, 0, 1, '[]', 0)
       ON CONFLICT(id) DO NOTHING`,
      folder.id,
      folder.name,
      folder.path || `/local/${folder.name}`
    );
  }

  public async upsertImages(
    folderId: string,
    images: ImageCardItem[],
    customDb?: SqliteDb
  ): Promise<void> {
    if (images.length === 0) return;
    const db = customDb || (await getDb());

    await runInTransaction(db, async () => {
      const folderRow = await db.get<{ path: string | null }>(
        'SELECT path FROM folders WHERE id = ?',
        folderId
      );

      // Deduplicate within the incoming batch by canonical absolute path or id (last write wins)
      const dedupedBatch: ImageCardItem[] = [];
      const seenByAbs = new Map<string, number>();
      const seenById = new Map<string, number>();
      for (const img of images) {
        const canonAbs = img.absolutePath
          ? normalizeCanonicalPath(path.resolve(img.absolutePath))
          : null;
        const prevIdx =
          (canonAbs ? seenByAbs.get(canonAbs) : undefined) ?? seenById.get(img.id);
        if (prevIdx !== undefined) {
          dedupedBatch[prevIdx] = img;
        } else {
          const nextIdx = dedupedBatch.length;
          dedupedBatch.push(img);
          if (canonAbs) seenByAbs.set(canonAbs, nextIdx);
          seenById.set(img.id, nextIdx);
        }
      }

      const stmt = await db.prepare(`
        INSERT INTO images (
          id, name, relative_path, folder_id, absolute_path, extension,
          size_bytes, mtime_ms, width, height, dimensions, format,
          subfolder_name, indexing_status, last_verified_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Indexed', CURRENT_TIMESTAMP)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          relative_path = excluded.relative_path,
          folder_id = excluded.folder_id,
          absolute_path = excluded.absolute_path,
          extension = excluded.extension,
          size_bytes = excluded.size_bytes,
          mtime_ms = excluded.mtime_ms,
          width = COALESCE(excluded.width, images.width),
          height = COALESCE(excluded.height, images.height),
          dimensions = COALESCE(excluded.dimensions, images.dimensions),
          format = excluded.format,
          subfolder_name = excluded.subfolder_name,
          indexing_status = 'Indexed',
          last_verified_at = CURRENT_TIMESTAMP
      `);

      try {
        const findByAbsSql =
          process.platform === 'win32'
            ? 'SELECT id FROM images WHERE LOWER(absolute_path) = LOWER(?)'
            : 'SELECT id FROM images WHERE absolute_path = ?';

        for (const img of dedupedBatch) {
          const resolvedAbs = img.absolutePath ? path.resolve(img.absolutePath) : null;
          const derivedSub = resolvedAbs
            ? deriveSubfolderFromPaths(folderRow?.path, resolvedAbs)
            : undefined;
          const normalizedSub =
            derivedSub !== undefined
              ? derivedSub
              : normalizeSubfolderPath(img.subfolderName);

          // If this physical path is already indexed under a different ID (e.g. legacy upload ID),
          // update the existing canonical row instead of inserting a duplicate record.
          let targetId = img.id;
          if (resolvedAbs) {
            const existingByPath = await db.get<{ id: string }>(findByAbsSql, resolvedAbs);
            if (existingByPath) {
              targetId = existingByPath.id;
            }
          }

          await stmt.run(
            targetId,
            img.name,
            img.relativePath || img.src,
            folderId,
            resolvedAbs,
            img.extension || path.extname(img.name).toLowerCase(),
            img.sizeBytes ?? 0,
            img.mtimeMs ?? 0,
            img.width ?? null,
            img.height ?? null,
            img.dimensions || null,
            img.format,
            normalizedSub
          );
        }
      } finally {
        await stmt.finalize();
      }
    });
  }

  public async updateImageDimensions(
    imageId: string,
    width: number,
    height: number,
    customDb?: SqliteDb
  ): Promise<void> {
    if (!width || !height) return;
    const db = customDb || (await getDb());
    await db.run(
      `UPDATE images SET width = ?, height = ?, dimensions = ? WHERE id = ?`,
      width,
      height,
      `${width}×${height}`,
      imageId
    );
  }

  public async deleteImageById(imageId: string, customDb?: SqliteDb): Promise<void> {
    const db = customDb || (await getDb());
    await db.run('DELETE FROM images WHERE id = ?', imageId);
  }

  public async deleteImageByPath(
    absolutePath: string,
    customDb?: SqliteDb
  ): Promise<string | null> {
    const db = customDb || (await getDb());
    const resolved = path.resolve(absolutePath);
    const existing =
      process.platform === 'win32'
        ? await db.get<{ id: string }>(
            'SELECT id FROM images WHERE LOWER(absolute_path) = LOWER(?)',
            resolved
          )
        : await db.get<{ id: string }>(
            'SELECT id FROM images WHERE absolute_path = ?',
            resolved
          );
    if (!existing) return null;
    await db.run('DELETE FROM images WHERE id = ?', existing.id);
    return existing.id;
  }

  public async findRenameCandidate(
    folderId: string,
    sizeBytes: number,
    mtimeMs: number,
    excludePath: string,
    customDb?: SqliteDb
  ): Promise<IndexedImageRow | null> {
    if (sizeBytes <= 0 || mtimeMs <= 0) return null;
    const db = customDb || (await getDb());
    const candidates = await db.all<IndexedImageRow[]>(
      `SELECT i.*, NULL as folder_name, 0 as is_favorite,
              NULL as thumb_id, NULL as thumb_status,
              NULL as thumb_source_size, NULL as thumb_source_mtime, NULL as thumb_cache_path
       FROM images i
       WHERE i.folder_id = ?
         AND i.size_bytes = ?
         AND ABS(i.mtime_ms - ?) <= 5
         AND (i.absolute_path IS NULL OR i.absolute_path != ?)`,
      folderId,
      sizeBytes,
      mtimeMs,
      path.resolve(excludePath)
    );

    const missingOnDisk = (candidates || []).filter(
      (c) => !c.absolute_path || isDefinitelyMissing(c.absolute_path)
    );
    return missingOnDisk.length === 1 ? missingOnDisk[0] : null;
  }

  public async applyRenamePreservingIdentity(
    existingImageId: string,
    updated: ImageCardItem,
    customDb?: SqliteDb
  ): Promise<ImageCardItem | null> {
    const db = customDb || (await getDb());
    const resolvedAbs = updated.absolutePath ? path.resolve(updated.absolutePath) : null;
    const normalizedSub = normalizeSubfolderPath(updated.subfolderName);
    await db.run(
      `UPDATE images
       SET name = ?,
           relative_path = ?,
           absolute_path = ?,
           subfolder_name = ?,
           extension = ?,
           size_bytes = ?,
           mtime_ms = ?,
           indexing_status = 'Indexed',
           last_verified_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      updated.name,
      updated.relativePath || updated.src,
      resolvedAbs,
      normalizedSub,
      updated.extension || path.extname(updated.name).toLowerCase(),
      updated.sizeBytes ?? 0,
      updated.mtimeMs ?? 0,
      existingImageId
    );
    return this.getImageById(existingImageId, db);
  }

  public async getImageById(
    imageId: string,
    customDb?: SqliteDb
  ): Promise<ImageCardItem | null> {
    const db = customDb || (await getDb());
    const row = await db.get<IndexedImageRow>(
      `SELECT i.*,
              fl.name AS folder_name,
              CASE WHEN EXISTS (
                SELECT 1 FROM favorites fav
                WHERE fav.image_id = i.id
              ) THEN 1 ELSE 0 END AS is_favorite,
              t.id AS thumb_id,
              t.status AS thumb_status,
              t.source_size_bytes AS thumb_source_size,
              t.source_mtime_ms AS thumb_source_mtime,
              t.cache_path AS thumb_cache_path
       FROM images i
       LEFT JOIN folders fl ON fl.id = i.folder_id
       LEFT JOIN thumbnails t ON t.image_id = i.id AND t.variant = 'grid-320'
       WHERE i.id = ?`,
      imageId
    );
    return row ? mapRowToImageCard(row) : null;
  }

  public async getImageByPath(
    absolutePath: string,
    customDb?: SqliteDb
  ): Promise<ImageCardItem | null> {
    const db = customDb || (await getDb());
    const whereClause =
      process.platform === 'win32'
        ? 'WHERE LOWER(i.absolute_path) = LOWER(?)'
        : 'WHERE i.absolute_path = ?';
    const row = await db.get<IndexedImageRow>(
      `SELECT i.*,
              fl.name AS folder_name,
              CASE WHEN EXISTS (
                SELECT 1 FROM favorites fav
                WHERE fav.image_id = i.id
              ) THEN 1 ELSE 0 END AS is_favorite,
              t.id AS thumb_id,
              t.status AS thumb_status,
              t.source_size_bytes AS thumb_source_size,
              t.source_mtime_ms AS thumb_source_mtime,
              t.cache_path AS thumb_cache_path
       FROM images i
       LEFT JOIN folders fl ON fl.id = i.folder_id
       LEFT JOIN thumbnails t ON t.image_id = i.id AND t.variant = 'grid-320'
       ${whereClause}`,
      path.resolve(absolutePath)
    );
    return row ? mapRowToImageCard(row) : null;
  }

  public async getIndexedRowsForFolder(
    folderId: string,
    customDb?: SqliteDb
  ): Promise<IndexedImageRow[]> {
    const db = customDb || (await getDb());
    const rows = await db.all<IndexedImageRow[]>(
      `SELECT i.*,
              fl.name AS folder_name,
              0 AS is_favorite,
              t.id AS thumb_id,
              t.status AS thumb_status,
              t.source_size_bytes AS thumb_source_size,
              t.source_mtime_ms AS thumb_source_mtime,
              t.cache_path AS thumb_cache_path
       FROM images i
       LEFT JOIN folders fl ON fl.id = i.folder_id
       LEFT JOIN thumbnails t ON t.image_id = i.id AND t.variant = 'grid-320'
       WHERE i.folder_id = ?`,
      folderId
    );
    return rows || [];
  }

  /**
   * Executes globally sorted and filtered paginated/windowed SQLite queries.
   */
  public async queryImagesPage(
    query: PaginatedImagesQuery,
    customDb?: SqliteDb
  ): Promise<PaginatedImagesResult> {
    const db = customDb || (await getDb());
    const offset = Math.max(0, Math.floor(query.offset ?? 0));
    const limit = Math.max(1, Math.min(500, Math.floor(query.limit ?? 100)));

    const whereClauses: string[] = [];
    const params: unknown[] = [];

    if (query.activeView === 'favorites') {
      whereClauses.push(
        `EXISTS (SELECT 1 FROM favorites fav WHERE fav.image_id = i.id)`
      );
    } else if (
      query.activeView === 'gallery' &&
      (query.galleryName || query.galleryId)
    ) {
      whereClauses.push(
        `EXISTS (
           SELECT 1 FROM gallery_image gi
           LEFT JOIN galleries g ON g.id = gi.gallery_id
           WHERE gi.image_id = i.id
             AND (gi.gallery_id = ? OR LOWER(g.name) = ?)
         )`
      );
      params.push(
        query.galleryId || '',
        (query.galleryName || query.galleryId || '').toLowerCase().trim()
      );
    } else if (query.activeView === 'folder' && (query.folderId || query.folderName)) {
      if (query.folderId) {
        whereClauses.push(`i.folder_id = ?`);
        params.push(query.folderId);
      } else {
        whereClauses.push(`LOWER(fl.name) = ?`);
        params.push((query.folderName || '').toLowerCase().trim());
      }

      const normSub = normalizeSubfolderPath(query.subfolderName);
      if (normSub) {
        whereClauses.push(
          `TRIM(REPLACE(LOWER(COALESCE(i.subfolder_name, '')), '\\', '/'), '/') = ?`
        );
        params.push(normSub.toLowerCase());
      } else {
        whereClauses.push(
          `TRIM(REPLACE(COALESCE(i.subfolder_name, ''), '\\', '/'), '/') IN ('', '.')`
        );
      }
    }

    if (query.formatFilter && query.formatFilter !== 'ALL') {
      const fmt = query.formatFilter.toUpperCase();
      if (fmt === 'JPG') {
        whereClauses.push(`UPPER(COALESCE(i.format, '')) IN ('JPG', 'JPEG', 'JFIF')`);
      } else {
        whereClauses.push(`UPPER(COALESCE(i.format, '')) = ?`);
        params.push(fmt);
      }
    }

    if (query.searchQuery && query.searchQuery.trim()) {
      const pattern = `%${query.searchQuery.toLowerCase().trim()}%`;
      whereClauses.push(
        `(LOWER(i.name) LIKE ? OR LOWER(COALESCE(fl.name, '')) LIKE ? OR LOWER(COALESCE(i.subfolder_name, '')) LIKE ? OR LOWER(COALESCE(i.format, '')) LIKE ? OR LOWER(COALESCE(i.dimensions, '')) LIKE ?)`
      );
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    const activeTags = [...(query.tagFilters || [])];
    if (activeTags.length === 0 && query.tagInputFilter?.trim()) {
      activeTags.push(query.tagInputFilter.trim().toLowerCase().replace(/^#/, ''));
    }

    if (activeTags.length > 0) {
      const tagSubClauses: string[] = [];
      for (const tf of activeTags) {
        const normTag = tf.toLowerCase().trim().replace(/^#/, '');
        if (!normTag) continue;
        const likePattern = `%${normTag}%`;
        tagSubClauses.push(
          `EXISTS (
             SELECT 1 FROM image_tags it
             JOIN tags tg ON tg.id = it.tag_id
             WHERE it.image_id = i.id AND LOWER(tg.name) LIKE ?
           ) OR LOWER(i.name) LIKE ?
             OR REPLACE(LOWER(COALESCE(fl.name, '')), ' ', '') LIKE ?
             OR REPLACE(LOWER(COALESCE(i.subfolder_name, '')), ' ', '') LIKE ?
             OR LOWER(COALESCE(i.format, '')) = ?`
        );
        params.push(likePattern, likePattern, likePattern, likePattern, normTag);
      }
      if (tagSubClauses.length > 0) {
        whereClauses.push(`(${tagSubClauses.join(' OR ')})`);
      }
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    let orderSql = 'i.name COLLATE NOCASE ASC, i.id ASC';
    switch (query.sortOption) {
      case 'name-desc':
        orderSql = 'i.name COLLATE NOCASE DESC, i.id ASC';
        break;
      case 'format':
        orderSql = 'i.format COLLATE NOCASE ASC, i.name COLLATE NOCASE ASC, i.id ASC';
        break;
      case 'dimensions':
        orderSql =
          '(COALESCE(i.width, 0) * COALESCE(i.height, 0)) DESC, COALESCE(i.dimensions, "") ASC, i.name COLLATE NOCASE ASC, i.id ASC';
        break;
      case 'name-asc':
      default:
        orderSql = 'i.name COLLATE NOCASE ASC, i.id ASC';
        break;
    }

    const countRow = await db.get<{ totalCount: number; totalSizeBytes: number | null }>(
      `SELECT COUNT(*) AS totalCount, SUM(COALESCE(i.size_bytes, 0)) AS totalSizeBytes
       FROM images i
       LEFT JOIN folders fl ON fl.id = i.folder_id
       ${whereSql}`,
      ...params
    );

    const rows = await db.all<IndexedImageRow[]>(
      `SELECT i.*,
              fl.name AS folder_name,
              CASE WHEN EXISTS (
                SELECT 1 FROM favorites fav
                WHERE fav.image_id = i.id
              ) THEN 1 ELSE 0 END AS is_favorite,
              t.id AS thumb_id,
              t.status AS thumb_status,
              t.source_size_bytes AS thumb_source_size,
              t.source_mtime_ms AS thumb_source_mtime,
              t.cache_path AS thumb_cache_path
       FROM images i
       LEFT JOIN folders fl ON fl.id = i.folder_id
       LEFT JOIN thumbnails t ON t.image_id = i.id AND t.variant = 'grid-320'
       ${whereSql}
       ORDER BY ${orderSql}
       LIMIT ? OFFSET ?`,
      ...params,
      limit,
      offset
    );

    const totalCount = countRow?.totalCount ?? 0;
    const items = (rows || []).map(mapRowToImageCard);

    return {
      items,
      totalCount,
      totalSizeBytes: countRow?.totalSizeBytes ?? 0,
      offset,
      limit,
      hasMore: offset + items.length < totalCount,
    };
  }
}

export const imageIndexService = new ImageIndexService();
