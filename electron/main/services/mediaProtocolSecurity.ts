import fs from 'fs';
import path from 'path';
import { SUPPORTED_IMAGE_EXTENSIONS, resolveSafePath } from './fileScanner.js';
import { isPathInsideDirectory, isVirtualFolderPath } from '../../../src/shared/utils/pathUtils.js';

export interface MediaPathValidationResult {
  allowed: boolean;
  resolvedPath?: string;
  reason?: string;
}

function realpathSafe(targetPath: string): string | null {
  try {
    return fs.realpathSync(targetPath);
  } catch {
    return null;
  }
}

function hasAllowedImageExtension(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return SUPPORTED_IMAGE_EXTENSIONS.has(ext);
}

/**
 * Validates a `media://local/...` request path against the configured images root,
 * rejecting path traversal, symlinks escaping the root, directories, and non-image files.
 */
export function resolveAllowedLocalMediaPath(
  baseDir: string,
  relativeSegments: string[]
): MediaPathValidationResult {
  let candidate: string;
  try {
    candidate = resolveSafePath(baseDir, ...relativeSegments);
  } catch {
    return { allowed: false, reason: 'Path escapes local media root' };
  }

  const realBase = realpathSafe(baseDir);
  const realTarget = realpathSafe(candidate);
  if (!realBase || !realTarget) {
    return { allowed: false, reason: 'Media file not found' };
  }

  if (!isPathInsideDirectory(realTarget, realBase, false)) {
    return { allowed: false, reason: 'Resolved symlink escapes local media root' };
  }

  if (!hasAllowedImageExtension(realTarget)) {
    return { allowed: false, reason: 'Unsupported media file extension' };
  }

  try {
    if (!fs.statSync(realTarget).isFile()) {
      return { allowed: false, reason: 'Target is not a regular file' };
    }
  } catch {
    return { allowed: false, reason: 'Target is unreadable' };
  }

  return { allowed: true, resolvedPath: realTarget };
}

/**
 * Validates a `media://external/...` request path against registered non-virtual
 * folder roots (and optionally the local images base dir). Follows symlinks via
 * realpathSync so symlink escapes cannot leak arbitrary filesystem files.
 */
export function resolveAllowedExternalMediaPath(
  rawPathname: string,
  registeredFolderPaths: Array<string | null | undefined>,
  localBaseDir?: string
): MediaPathValidationResult {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return { allowed: false, reason: 'Invalid URL encoding' };
  }

  if (decoded.includes('\0')) {
    return { allowed: false, reason: 'Null byte rejected' };
  }

  if (/^\/+[A-Za-z]:/.test(decoded)) {
    decoded = decoded.replace(/^\/+/, '');
  } else if (decoded.startsWith('//')) {
    decoded = decoded.replace(/^\/+/, '/');
  }

  const candidate = path.resolve(decoded);
  const realTarget = realpathSafe(candidate);
  if (!realTarget) {
    return { allowed: false, reason: 'External media file not found' };
  }

  if (!hasAllowedImageExtension(realTarget)) {
    return { allowed: false, reason: 'Unsupported media file extension' };
  }

  try {
    if (!fs.statSync(realTarget).isFile()) {
      return { allowed: false, reason: 'Target is not a regular file' };
    }
  } catch {
    return { allowed: false, reason: 'Target is unreadable' };
  }

  const allowedRoots: string[] = [];
  for (const folderPath of registeredFolderPaths) {
    if (!folderPath || isVirtualFolderPath(folderPath)) continue;
    const realRoot = realpathSafe(path.resolve(folderPath));
    if (realRoot) allowedRoots.push(realRoot);
  }
  if (localBaseDir) {
    const realLocal = realpathSafe(path.resolve(localBaseDir));
    if (realLocal) allowedRoots.push(realLocal);
  }

  const insideAllowedRoot = allowedRoots.some((root) =>
    isPathInsideDirectory(realTarget, root, false)
  );
  if (!insideAllowedRoot) {
    return { allowed: false, reason: 'Path is outside registered folders' };
  }

  return { allowed: true, resolvedPath: realTarget };
}
