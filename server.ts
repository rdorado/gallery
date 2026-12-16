import express from 'express';
import fs from 'fs';
import path from 'path';
import {
  deleteFolderFromDisk,
  saveUploadedImages,
  scanFoldersFromDisk,
  scanImagesFromDisk,
} from './electron/main/services/fileScanner.js';
import {
  cleanDatabase,
  deleteFolderById,
  deleteGalleryById,
  getAllFavorites,
  getAllFolders,
  getAllGalleries,
  getAllImageTagRelations,
  getFavoriteImageIds,
  getGalleryImageRelations,
  getImageTags,
  removeGalleryImageRelation,
  removeImageTagRelation,
  saveAllFolders,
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
app.use('/images', express.static(path.join(process.cwd(), 'src', 'assets', 'images')));
app.use('/images', express.static(path.join(process.cwd(), 'dist', 'assets', 'images')));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', app: 'Gallery Electron App' });
});

let dbHasBeenInitialized = false;

app.get('/api/folders', async (_req, res) => {
  try {
    let folders = await getAllFolders();
    if (!dbHasBeenInitialized && folders.length === 0) {
      dbHasBeenInitialized = true;
      const diskFolders = scanFoldersFromDisk();
      if (diskFolders.length > 0) {
        await saveAllFolders(diskFolders);
        folders = diskFolders;
      }
    }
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
    dbHasBeenInitialized = true;
    await saveAllFolders(folders);
    return res.json({ success: true, folders });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: message });
  }
});

app.delete('/api/folders/:id', async (req, res) => {
  try {
    const dbFolders = await getAllFolders();
    const target = dbFolders.find((f) => f.id === req.params.id);
    if (target) {
      deleteFolderFromDisk(target.name);
    }
    const folders = await deleteFolderById(req.params.id);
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
    await cleanDatabase();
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

app.post('/api/upload-images', (req, res) => {
  try {
    const { folder, subfolder, files } = req.body;
    if (!Array.isArray(files) || files.length === 0) {
      return res.status(400).json({ success: false, error: 'No files provided' });
    }
    const uploadedImages = saveUploadedImages(folder, subfolder, files);
    return res.json({ success: true, count: uploadedImages.length, images: uploadedImages });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ success: false, error: message });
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

app.get('*', (_req, res) => {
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
