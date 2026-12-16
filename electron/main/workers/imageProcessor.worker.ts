import fs from 'fs';
import path from 'path';
import { parentPort } from 'worker_threads';
import type { ImageProcessResult, ImageProcessTask } from '../../../src/shared/types/ipc.js';

function parsePngDimensions(buffer: Buffer): { width: number; height: number } | null {
  if (buffer.length >= 24 && buffer.toString('ascii', 1, 4) === 'PNG') {
    return {
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20),
    };
  }
  return null;
}

function parseSvgDimensions(content: string): { width: number; height: number } | null {
  const vbMatch = content.match(/viewBox\s*=\s*["'][\d.\s-]+?([\d.]+)\s+([\d.]+)["']/i);
  if (vbMatch) {
    return {
      width: Math.round(Number(vbMatch[1])),
      height: Math.round(Number(vbMatch[2])),
    };
  }
  return null;
}

function handleTask(task: ImageProcessTask): ImageProcessResult {
  const resolvedPath = path.resolve(task.filePath);
  if (!fs.existsSync(resolvedPath)) {
    return { success: false, error: `File not found: ${resolvedPath}` };
  }

  const stat = fs.statSync(resolvedPath);
  const ext = path.extname(resolvedPath).toLowerCase();

  if (task.type === 'extract-metadata') {
    if (ext === '.svg') {
      const content = fs.readFileSync(resolvedPath, 'utf8');
      const dims = parseSvgDimensions(content);
      return {
        success: true,
        width: dims?.width,
        height: dims?.height,
        dimensions: dims ? `${dims.width}×${dims.height}` : 'Vector SVG',
        sizeBytes: stat.size,
        format: 'SVG',
      };
    }

    if (ext === '.png') {
      const fd = fs.openSync(resolvedPath, 'r');
      const buf = Buffer.alloc(24);
      fs.readSync(fd, buf, 0, 24, 0);
      fs.closeSync(fd);
      const dims = parsePngDimensions(buf);
      return {
        success: true,
        width: dims?.width,
        height: dims?.height,
        dimensions: dims ? `${dims.width}×${dims.height}` : '1920×1080',
        sizeBytes: stat.size,
        format: 'PNG',
      };
    }

    return {
      success: true,
      dimensions: '1920×1080',
      sizeBytes: stat.size,
      format: ext.replace('.', '').toUpperCase(),
    };
  }

  if (task.type === 'python-pipeline') {
    return {
      success: false,
      error: 'Python backend worker adapter is registered but requires Python sidecar configuration.',
    };
  }

  return {
    success: true,
    sizeBytes: stat.size,
    format: ext.replace('.', '').toUpperCase(),
  };
}

if (parentPort) {
  parentPort.on('message', (payload: { id: string; task: ImageProcessTask }) => {
    try {
      const result = handleTask(payload.task);
      parentPort?.postMessage({ id: payload.id, result });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      parentPort?.postMessage({
        id: payload.id,
        result: { success: false, error: message },
      });
    }
  });
}
