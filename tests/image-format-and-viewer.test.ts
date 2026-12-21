import fs from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import { open, type Database } from 'sqlite';
import sqlite3 from 'sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileOperationsService } from '../electron/main/services/fileOperationsService.js';
import { ImageIndexService } from '../electron/main/services/imageIndexService.js';
import '../src/renderer/features/inspector/ImageInspector.js';
import { ImageInspector } from '../src/renderer/features/inspector/ImageInspector.js';
import { platformBridge } from '../src/renderer/services/bridge.js';
import { galleryStore } from '../src/renderer/stores/galleryStore.js';
import { inspectorStore } from '../src/renderer/stores/inspectorStore.js';
import { libraryStore } from '../src/renderer/stores/libraryStore.js';
import { uiStore } from '../src/renderer/stores/uiStore.js';
import { ensureTables } from '../src/shared/database/db.js';
import type { ImageCardItem } from '../src/shared/types/domain.js';

async function flushInspector(el: ImageInspector) {
  await el.updateComplete;
  const lightbox = el.querySelector('lightbox-modal') as { updateComplete?: Promise<boolean> } | null;
  if (lightbox?.updateComplete) {
    await lightbox.updateComplete;
  }
}

describe('Real Image Format Detection, Save As & Full Page Mode Actions', () => {
  let tmpRoot = '';
  let folderDir = '';
  let db: Database<sqlite3.Database, sqlite3.Statement>;
  let fileOps: FileOperationsService;
  let indexService: ImageIndexService;

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-fmt-test-'));
    folderDir = path.join(tmpRoot, 'Media');
    fs.mkdirSync(folderDir, { recursive: true });

    db = await open({ filename: path.join(tmpRoot, 'fmt.db'), driver: sqlite3.Database });
    await db.exec('PRAGMA foreign_keys = ON;');
    await ensureTables(db);

    indexService = new ImageIndexService();
    await indexService.ensureFolderRow({ id: 'f-media', name: 'Media', path: folderDir }, db);
    fileOps = new FileOperationsService();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.close();
    if (tmpRoot && fs.existsSync(tmpRoot)) {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('detects actual format from magic bytes even when file extension is misleading', async () => {
    const baseImg = sharp({
      create: { width: 16, height: 16, channels: 4, background: { r: 20, g: 120, b: 240, alpha: 0.5 } },
    });

    const pngAsJpg = path.join(folderDir, 'actually_png.jpg');
    const jpgAsPng = path.join(folderDir, 'actually_jpeg.png');
    const webpPath = path.join(folderDir, 'sample.webp');
    const gifPath = path.join(folderDir, 'sample.gif');
    const tiffPath = path.join(folderDir, 'sample.tiff');
    const avifPath = path.join(folderDir, 'sample.avif');
    const svgPath = path.join(folderDir, 'vector.svg');
    const bmpPath = path.join(folderDir, 'bitmap.bmp');
    const corruptPath = path.join(folderDir, 'corrupt.jpg');

    await baseImg.clone().png().toFile(pngAsJpg);
    await baseImg.clone().jpeg().toFile(jpgAsPng);
    await baseImg.clone().webp().toFile(webpPath);
    await baseImg.clone().gif().toFile(gifPath);
    await baseImg.clone().tiff().toFile(tiffPath);
    await baseImg.clone().avif().toFile(avifPath);
    fs.writeFileSync(svgPath, '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>');
    // Minimal BMP magic header
    fs.writeFileSync(bmpPath, Buffer.from([0x42, 0x4d, 0x36, 0x00, 0x00, 0x00]));
    fs.writeFileSync(corruptPath, Buffer.from('not really an image file'));

    expect((await fileOps.detectRealImageFormat(pngAsJpg)).format).toBe('PNG');
    expect((await fileOps.detectRealImageFormat(pngAsJpg)).hasAlpha).toBe(true);
    expect((await fileOps.detectRealImageFormat(jpgAsPng)).format).toBe('JPEG');
    expect((await fileOps.detectRealImageFormat(webpPath)).format).toBe('WebP');
    expect((await fileOps.detectRealImageFormat(gifPath)).format).toBe('GIF');
    expect((await fileOps.detectRealImageFormat(tiffPath)).format).toBe('TIFF');
    expect((await fileOps.detectRealImageFormat(avifPath)).format).toBe('AVIF');
    expect((await fileOps.detectRealImageFormat(svgPath)).format).toBe('SVG');
    expect((await fileOps.detectRealImageFormat(bmpPath)).format).toBe('BMP');
    expect((await fileOps.detectRealImageFormat(corruptPath)).format).toBe('Unknown');
  });

  it('probes supported Save As formats dynamically and converts/warns/guards overwrites safely', async () => {
    const supported = fileOps.getSupportedSaveFormats();
    expect(supported.some((f) => f.id === 'original' && f.available)).toBe(true);
    expect(supported.some((f) => f.id === 'jpeg' && f.available)).toBe(true);
    expect(supported.some((f) => f.id === 'png' && f.available)).toBe(true);
    expect(supported.some((f) => f.id === 'webp' && f.available)).toBe(true);

    const srcPng = path.join(folderDir, 'alpha_art.png');
    await sharp({
      create: { width: 48, height: 32, channels: 4, background: { r: 200, g: 50, b: 80, alpha: 0.4 } },
    })
      .png()
      .toFile(srcPng);

    // 1. Refuse silent overwrite of original file
    const owGuard = await fileOps.saveImageAs(
      {
        sourceImage: { id: 'src-1', name: 'alpha_art.png', absolutePath: srcPng, folderId: 'f-media' },
        destinationDir: folderDir,
        fileName: 'alpha_art.png',
        outputFormat: 'original',
      },
      { db }
    );
    expect(owGuard.success).toBe(false);
    expect(owGuard.requiresOverwriteConfirmation).toBe(true);
    expect(owGuard.isOriginalFile).toBe(true);

    // 2. Convert PNG with alpha -> JPEG with warnings and verify real output format + SQLite indexing
    const jpgOut = await fileOps.saveImageAs(
      {
        sourceImage: { id: 'src-1', name: 'alpha_art.png', absolutePath: srcPng, folderId: 'f-media' },
        destinationDir: folderDir,
        fileName: 'converted_export',
        outputFormat: 'jpeg',
        quality: 82,
      },
      { db }
    );
    expect(jpgOut.success).toBe(true);
    expect(jpgOut.outputFormat).toBe('JPEG');
    expect(jpgOut.warnings.some((w) => w.toLowerCase().includes('transparency'))).toBe(true);
    expect(jpgOut.warnings.some((w) => w.toLowerCase().includes('lossy'))).toBe(true);
    expect(fs.existsSync(jpgOut.destinationPath!)).toBe(true);
    expect((await fileOps.detectRealImageFormat(jpgOut.destinationPath!)).format).toBe('JPEG');
    expect(jpgOut.indexedImage?.name).toBe('converted_export.jpg');

    // 3. Save lossless WebP / AVIF if supported
    const webpOut = await fileOps.saveImageAs(
      {
        sourceImage: { id: 'src-1', name: 'alpha_art.png', absolutePath: srcPng, folderId: 'f-media' },
        destinationDir: folderDir,
        fileName: 'export_webp',
        outputFormat: 'webp',
        quality: 85,
      },
      { db }
    );
    expect(webpOut.success).toBe(true);
    expect((await fileOps.detectRealImageFormat(webpOut.destinationPath!)).format).toBe('WebP');
  });

  it('displays real detected format in Details panel and supports Favorite, Save As, and Delete in Full Page Mode', async () => {
    document.body.innerHTML = '';
    uiStore.getState().resetUi();
    libraryStore.getState().resetLibrary();
    galleryStore.getState().resetGalleries();
    inspectorStore.getState().resetInspector();

    const detectSpy = vi
      .spyOn(platformBridge, 'detectImageFormat')
      .mockResolvedValue({ format: 'WebP', source: 'magic-bytes', hasAlpha: false, isAnimated: false });
    const favSpy = vi
      .spyOn(platformBridge, 'setFavorite')
      .mockResolvedValue({ success: true, favoriteIds: ['fp-1'], favoriteNames: ['one.jpg'] });
    const deleteSpy = vi.spyOn(platformBridge, 'deleteImages').mockResolvedValue({
      succeeded: [{ id: 'fp-1', name: 'one.jpg', success: true, method: 'trash' }],
      failed: [],
      trashUnavailableCount: 0,
    });
    const formatsSpy = vi.spyOn(platformBridge, 'getSupportedSaveFormats').mockResolvedValue([
      {
        id: 'original',
        label: 'Original Format (Lossless Copy)',
        extension: '',
        lossy: false,
        supportsAlpha: true,
        supportsAnimation: true,
        available: true,
      },
    ]);

    const el = document.createElement('image-inspector') as ImageInspector;
    document.body.appendChild(el);
    await flushInspector(el);

    const images: ImageCardItem[] = [
      { id: 'fp-1', name: 'one.jpg', folderName: 'Media', src: '/one.jpg', dimensions: '100×100', format: 'JPG', isFavorite: false },
      { id: 'fp-2', name: 'two.png', folderName: 'Media', src: '/two.png', dimensions: '100×100', format: 'PNG', isFavorite: false },
    ];
    libraryStore.getState().setAllImages(images);
    inspectorStore.getState().selectImage(images[0], true);
    await flushInspector(el);
    await new Promise((r) => setTimeout(r, 20));
    await flushInspector(el);

    // Real format shown in Details panel overrides misleading extension
    expect(detectSpy).toHaveBeenCalled();
    expect(el.querySelector('#inspector-real-format')?.textContent?.trim()).toBe('WebP');

    // Open Full Page Mode
    inspectorStore.getState().openFullPage();
    await flushInspector(el);

    // Favorite toggle in Full Page Mode
    const favBtn = el.querySelector('#full-favorite-btn') as HTMLButtonElement;
    expect(favBtn).not.toBeNull();
    favBtn.click();
    await new Promise((r) => setTimeout(r, 20));
    await flushInspector(el);
    expect(favSpy).toHaveBeenCalled();
    expect(inspectorStore.getState().selectedImage?.isFavorite).toBe(true);

    // Save As dialog opens cleanly
    const saveAsBtn = el.querySelector('#full-save-as-btn') as HTMLButtonElement;
    expect(saveAsBtn).not.toBeNull();
    saveAsBtn.click();
    await new Promise((r) => setTimeout(r, 20));
    await flushInspector(el);
    expect(formatsSpy).toHaveBeenCalled();
    expect(el.querySelector('#save-as-dialog')).not.toBeNull();
    (el.querySelector('#saveas-cancel-btn') as HTMLButtonElement).click();
    await flushInspector(el);

    // Delete in Full Page Mode asks confirmation and navigates to next image (fp-2)
    const delBtn = el.querySelector('#full-delete-btn') as HTMLButtonElement;
    expect(delBtn).not.toBeNull();
    delBtn.click();
    await flushInspector(el);
    expect(el.querySelector('#delete-confirm-dialog')).not.toBeNull();
    (el.querySelector('#fileops-delete-confirm-btn') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 20));
    await flushInspector(el);

    expect(deleteSpy).toHaveBeenCalledTimes(1);
    expect(inspectorStore.getState().selectedImage?.id).toBe('fp-2');
    expect(inspectorStore.getState().isFullPageOpen).toBe(true);

    // Deleting the last remaining image closes Full Page Mode
    deleteSpy.mockResolvedValueOnce({
      succeeded: [{ id: 'fp-2', name: 'two.png', success: true, method: 'trash' }],
      failed: [],
      trashUnavailableCount: 0,
    });
    (el.querySelector('#full-delete-btn') as HTMLButtonElement).click();
    await flushInspector(el);
    (el.querySelector('#fileops-delete-confirm-btn') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 20));
    await flushInspector(el);

    expect(inspectorStore.getState().isFullPageOpen).toBe(false);
    expect(inspectorStore.getState().selectedImage).toBeNull();

    el.remove();
  });
});
