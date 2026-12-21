import express from 'express';
import fs from 'fs';
import path from 'path';
import {
  getImagesBaseDir,
  saveUploadedImages,
  scanImagesFromDisk,
} from './electron/main/services/fileScanner.js';
import { folderRegistryService } from './electron/main/services/folderRegistryService.js';
import { fileOperationsService } from './electron/main/services/fileOperationsService.js';
import { galleryDataService } from './electron/main/services/galleryDataService.js';
import { thumbnailCacheService } from './electron/main/services/thumbnailCacheService.js';
import {
  cleanDatabase,
  deleteGalleryById,
  getAllFavorites,
  getAllGalleries,
  getAllImageTagRelations,
  getFavoriteImageIds,
  getGalleryImageRelations,
  getImageTags,
  removeGalleryImageRelation,
  removeImageTagRelation,
  saveAllGalleries,
  saveFavorite,
  saveGalleryImageRelation,
  saveImageTagRelation,
} from './src/shared/database/db.js';

export const app = express();
const PORT = 3000;

const currentDir = typeof __dirname !== 'undefined' ? __dirname : process.cwd();

function resolveStaticDir(): string {
  const candidates = [
    path.join(currentDir, 'renderer'),
    path.join(process.cwd(), 'dist', 'renderer'),
    path.join(currentDir, 'dist'),
    currentDir,
    process.cwd(),
  ];

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return currentDir;
}

const staticDir = resolveStaticDir();

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

app.use(express.static(staticDir));
app.use('/images', (req, res, next) => {
  express.static(getImagesBaseDir())(req, res, next);
});
app.use('/images', express.static(path.join(process.cwd(), 'dist', 'assets', 'images')));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', app: 'Gallery Electron App' });
});

app.get('/api/folders', async (_req, res) => {
  try {
    const folders = await galleryDataService.getFolders();
    res.json({ success: true, folders });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: message });
  }
});

app.post('/api/folders', async (req, res) => {
  try {
    const { folders } = req.body;
    if (!Array.isArray(folders)) {
      return res.status(400).json({ success: false, error: 'Invalid folders array' });
    }
    const saved = await galleryDataService.saveFolders(folders);
    return res.json({ success: true, folders: saved });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: message });
  }
});

app.delete('/api/folders/:id', async (req, res) => {
  try {
    const folders = await galleryDataService.deleteFolder(req.params.id);
    res.json({ success: true, folders });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: message });
  }
});

app.get('/api/galleries', async (_req, res) => {
  try {
    const galleries = await getAllGalleries();
    res.json({ success: true, galleries });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: message });
  }
});

app.post('/api/galleries', async (req, res) => {
  try {
    const { galleries } = req.body;
    if (!Array.isArray(galleries)) {
      return res.status(400).json({ success: false, error: 'Invalid galleries array' });
    }
    await saveAllGalleries(galleries);
    return res.json({ success: true, galleries });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: message });
  }
});

app.delete('/api/galleries/:id', async (req, res) => {
  try {
    const galleries = await deleteGalleryById(req.params.id);
    res.json({ success: true, galleries });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: message });
  }
});

app.post('/api/gallery-image-relation', async (req, res) => {
  try {
    const { galleryName, image } = req.body;
    if (!galleryName || !image?.id || !image?.name) {
      return res
        .status(400)
        .json({ success: false, error: 'galleryName and valid image object required' });
    }
    const relation = await saveGalleryImageRelation(galleryName, image);
    return res.json({ success: true, relation });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: message });
  }
});

app.delete('/api/gallery-image-relation', async (req, res) => {
  try {
    const { galleryName, imageId } = req.body;
    if (!galleryName || !imageId) {
      return res
        .status(400)
        .json({ success: false, error: 'galleryName and imageId required' });
    }
    await removeGalleryImageRelation(galleryName, imageId);
    return res.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: message });
  }
});

app.get('/api/gallery-image-relations', async (_req, res) => {
  try {
    const relations = await getGalleryImageRelations();
    res.json({ success: true, relations });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: message });
  }
});

app.post('/api/image-tags', async (req, res) => {
  try {
    const { tagName, image } = req.body;
    if (!tagName || !image?.id) {
      return res
        .status(400)
        .json({ success: false, error: 'Missing tagName or valid image object' });
    }
    const relation = await saveImageTagRelation(tagName, image);
    const tags = await getImageTags(image.id);
    return res.json({ success: true, relation, tags });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: message });
  }
});

app.get('/api/image-tags', async (_req, res) => {
  try {
    const relations = await getAllImageTagRelations();
    res.json({ success: true, relations });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: message });
  }
});

app.get('/api/image-tags/:imageId', async (req, res) => {
  try {
    const tags = await getImageTags(req.params.imageId);
    res.json({ success: true, tags });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: message });
  }
});

app.delete('/api/image-tags', async (req, res) => {
  try {
    const { tagName, imageId } = req.body;
    if (!tagName || !imageId) {
      return res.status(400).json({ success: false, error: 'Missing tagName or imageId' });
    }
    await removeImageTagRelation(tagName, imageId);
    const tags = await getImageTags(imageId);
    return res.json({ success: true, tags });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: message });
  }
});

app.post('/api/reset-db', async (_req, res) => {
  try {
    await galleryDataService.shutdown();
    await cleanDatabase();
    await thumbnailCacheService.clearAll();
    res.json({ success: true, message: 'Database cleaned successfully' });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: message });
  }
});

app.get('/api/favorites', async (_req, res) => {
  try {
    const { ids, names } = await getFavoriteImageIds();
    const favorites = await getAllFavorites();
    res.json({
      success: true,
      favoriteIds: Array.from(ids),
      favoriteNames: Array.from(names),
      favorites,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: message });
  }
});

app.post('/api/favorites', async (req, res) => {
  try {
    const { imageId, isFavorite, imageName, relativePath, folderId } = req.body;
    if (!imageId) {
      return res.status(400).json({ success: false, error: 'imageId is required' });
    }
    await saveFavorite(imageId, Boolean(isFavorite), imageName, relativePath, folderId);
    const { ids, names } = await getFavoriteImageIds();
    return res.json({
      success: true,
      imageId,
      isFavorite: Boolean(isFavorite),
      favoriteIds: Array.from(ids),
      favoriteNames: Array.from(names),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: message });
  }
});

app.get('/api/images', async (req, res) => {
  try {
    const folder = req.query.folder ? String(req.query.folder) : undefined;
    const subfolder = req.query.subfolder ? String(req.query.subfolder) : undefined;
    const images = scanImagesFromDisk(folder, subfolder);
    const { ids, names } = await getFavoriteImageIds();

    const hydrated = images.map((img) => ({
      ...img,
      isFavorite: ids.has(img.id) || names.has(img.name),
    }));

    res.json({ success: true, count: hydrated.length, images: hydrated });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: message });
  }
});

app.post('/api/images/query', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await galleryDataService.queryImages({
      activeView: body.activeView || 'all',
      folderId: body.folderId ?? null,
      folderName: body.folderName ?? null,
      subfolderName: body.subfolderName ?? null,
      galleryId: body.galleryId ?? null,
      galleryName: body.galleryName ?? null,
      searchQuery: typeof body.searchQuery === 'string' ? body.searchQuery : '',
      formatFilter: typeof body.formatFilter === 'string' ? body.formatFilter : 'ALL',
      tagFilters: Array.isArray(body.tagFilters) ? body.tagFilters : [],
      tagInputFilter: typeof body.tagInputFilter === 'string' ? body.tagInputFilter : '',
      sortOption: body.sortOption || 'name-asc',
      offset: typeof body.offset === 'number' ? body.offset : 0,
      limit: typeof body.limit === 'number' ? body.limit : 100,
    });
    res.json({ success: true, ...result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: message });
  }
});

app.post('/api/reconcile', async (req, res) => {
  try {
    const folderId =
      req.body && typeof req.body.folderId === 'string' ? req.body.folderId : undefined;
    const summary = await galleryDataService.reconcile(folderId);
    res.json({ success: true, summary });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(500).json({ success: false, error: message });
  }
});

app.post('/api/thumbnails/request', async (req, res) => {
  try {
    const { items, navigationEpoch } = req.body || {};
    if (!Array.isArray(items)) {
      return res.status(400).json({ success: false, error: 'items array required' });
    }
    const response = await galleryDataService.requestThumbnails(items, navigationEpoch);
    return res.json({ success: true, ...response });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: message });
  }
});

app.post('/api/thumbnails/cancel', (req, res) => {
  const imageIds = Array.isArray(req.body?.imageIds) ? req.body.imageIds : undefined;
  const cancelled = galleryDataService.cancelThumbnailTasks(imageIds);
  res.json({ success: true, cancelled });
});

app.get('/api/thumbnails/:cacheKey', async (req, res) => {
  try {
    const buf = await thumbnailCacheService.getCachedThumbnailBuffer(req.params.cacheKey);
    if (!buf) {
      return res.status(404).send('Thumbnail not found');
    }
    res.set('Content-Type', 'image/webp');
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    return res.send(buf);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: message });
  }
});

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(': connected\n\n');

  const unsub = galleryDataService.subscribeSyncEvents((payload) => {
    res.write(`event: sync\ndata: ${JSON.stringify(payload)}\n\n`);
  });

  req.on('close', () => {
    unsub();
  });
});

app.post('/api/upload-images', async (req, res) => {
  try {
    const { folder, folderId, subfolder, files } = req.body;
    if (!Array.isArray(files) || files.length === 0) {
      return res.status(400).json({ success: false, error: 'No files provided' });
    }
    const uploadedImages = saveUploadedImages(folder, subfolder, files);
    const ingested = await galleryDataService.ingestUploadedImages(
      typeof folder === 'string' && folder.trim() ? folder.trim() : 'General',
      uploadedImages,
      undefined,
      typeof folderId === 'string' && folderId.trim() ? folderId.trim() : undefined
    );
    return res.json({
      success: true,
      count: ingested.images.length,
      folder: ingested.folder,
      images: ingested.images,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: message });
  }
});

// File operations, real image format inspection & Save As (web preview / API parity)
app.post('/api/fileops/delete', async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const allowPermanent = Boolean(req.body?.allowPermanent);
    const result = await fileOperationsService.deleteImages(
      { items, allowPermanent },
      { onSyncEvent: (ev) => galleryDataService.emitSyncEvent(ev) }
    );
    return res.json({ success: true, ...result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: message });
  }
});

app.post('/api/fileops/copy', async (req, res) => {
  try {
    const { items, destinationDir, conflictStrategy, operationId, perFileDecisions } =
      req.body || {};
    if (!Array.isArray(items) || typeof destinationDir !== 'string') {
      return res.status(400).json({ success: false, error: 'items and destinationDir required' });
    }
    const result = await fileOperationsService.copyImages(
      {
        items,
        destinationDir,
        conflictStrategy: conflictStrategy || 'ask',
        operationId,
        perFileDecisions,
      },
      { onSyncEvent: (ev) => galleryDataService.emitSyncEvent(ev) }
    );
    return res.json({ success: true, ...result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: message });
  }
});

app.post('/api/fileops/cancel', (req, res) => {
  const operationId = typeof req.body?.operationId === 'string' ? req.body.operationId : '';
  if (operationId) {
    fileOperationsService.cancelOperation(operationId);
  }
  res.json({ success: true });
});

app.post('/api/fileops/detect-format', async (req, res) => {
  try {
    const result = await fileOperationsService.detectRealImageFormat(req.body || {});
    return res.json({ success: true, ...result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: message });
  }
});

app.get('/api/fileops/supported-formats', (_req, res) => {
  const formats = fileOperationsService.getSupportedSaveFormats();
  res.json({ success: true, formats });
});

app.post('/api/fileops/save-as', async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.sourceImage || typeof body.destinationDir !== 'string') {
      return res
        .status(400)
        .json({ success: false, error: 'sourceImage and destinationDir required' });
    }
    const result = await fileOperationsService.saveImageAs(body, {
      onSyncEvent: (ev) => galleryDataService.emitSyncEvent(ev),
    });
    return res.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, warnings: [], errorMessage: message });
  }
});

// Web preview fallback endpoints for window controls
app.post('/api/window/minimize', (_req, res) => {
  res.json({ success: true, action: 'minimize', mode: 'web' });
});

app.post('/api/window/maximize', (_req, res) => {
  res.json({ success: true, action: 'maximize', mode: 'web' });
});

app.post('/api/window/close', (_req, res) => {
  res.json({ success: true, action: 'close', mode: 'web' });
});

app.get('/api/window/status', (_req, res) => {
  res.json({ isElectron: false, isMaximized: false });
});

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/') || req.path.startsWith('/images/')) {
    return res.status(404).json({ success: false, error: 'Not found' });
  }
  const indexPath = path.join(staticDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    return res.sendFile(indexPath);
  }
  const rootIndex = path.join(process.cwd(), 'index.html');
  if (fs.existsSync(rootIndex)) {
    return res.sendFile(rootIndex);
  }
  return res.status(404).send('index.html not found');
});

if (process.env.NODE_ENV !== 'test') {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Gallery web preview server running on http://0.0.0.0:${PORT}`);
  });
}
