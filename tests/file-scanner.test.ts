import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  resolveSafePath,
  sanitizeFileName,
  scanFoldersFromDisk,
  scanImagesFromDisk,
  scanExternalDirectory,
} from '../electron/main/services/fileScanner.js';

describe('FileScanner Security & Disk Scanning', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-scanner-test-'));
    const abstractDir = path.join(tmpRoot, 'Abstract');
    const subDir = path.join(abstractDir, 'Renders');
    fs.mkdirSync(subDir, { recursive: true });

    fs.writeFileSync(
      path.join(abstractDir, 'banner.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"></svg>'
    );

    // 1x1 PNG header buffer (IHDR width=1, height=1)
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    fs.writeFileSync(path.join(subDir, 'pixel.png'), Buffer.from(pngBase64, 'base64'));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('rejects path traversal and sibling directory prefix escapes', () => {
    expect(() => resolveSafePath(tmpRoot, '..', 'etc', 'passwd')).toThrow(/Access denied/);
    expect(() => resolveSafePath(tmpRoot, '../sibling-dir')).toThrow(/Access denied/);
    expect(resolveSafePath(tmpRoot, 'Abstract', 'banner.svg')).toBe(
      path.join(tmpRoot, 'Abstract', 'banner.svg')
    );
  });

  it('sanitizes uploaded filenames and strips POSIX or Windows directory prefixes', () => {
    expect(sanitizeFileName('../../evil/photo.png')).toBe('photo.png');
    expect(sanitizeFileName('C:\\Users\\Alice\\Pictures\\sunset.jpg')).toBe('sunset.jpg');
    expect(() => sanitizeFileName('..')).toThrow(/Invalid file name/);
    expect(() => sanitizeFileName('')).toThrow(/Invalid file name/);
  });

  it('scans folder trees and reads SVG viewBox + PNG IHDR dimensions', () => {
    const folders = scanFoldersFromDisk(tmpRoot);
    expect(folders).toHaveLength(1);
    expect(folders[0].name).toBe('Abstract');
    expect(folders[0].itemCount).toBe(2);
    expect(folders[0].subfolders?.[0].name).toBe('Renders');

    const rootImages = scanImagesFromDisk('Abstract', undefined, tmpRoot);
    expect(rootImages).toHaveLength(1);
    expect(rootImages[0].dimensions).toBe('800×600');
    expect(rootImages[0].format).toBe('SVG');

    const subImages = scanImagesFromDisk('Abstract', 'Renders', tmpRoot);
    expect(subImages).toHaveLength(1);
    expect(subImages[0].dimensions).toBe('1×1');
    expect(subImages[0].format).toBe('PNG');
  });

  it('scans external Electron directory with media://external URLs', () => {
    const externalResult = scanExternalDirectory(path.join(tmpRoot, 'Abstract'));
    expect(externalResult.folderName).toBe('Abstract');
    expect(externalResult.directFileCount).toBe(1);
    expect(externalResult.images).toHaveLength(2);
    expect(externalResult.images.every((img) => img.src.startsWith('media://external/'))).toBe(true);
  });
});
