import type { SubfolderItem } from '../types/domain.js';

/**
 * Lightweight, deterministic 32-bit FNV-1a hex hash that works identically in
 * Node.js, Electron renderer, and browsers without importing Node `crypto`.
 */
export function shortStableHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Normalizes a relative subfolder path to forward slashes with no leading or
 * trailing slashes. Returns `null` when empty.
 */
export function normalizeSubfolderPath(raw?: string | null): string | null {
  if (!raw) return null;
  const normalized = raw
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0 && seg !== '.')
    .join('/');
  return normalized || null;
}

/**
 * Normalizes a filesystem path for identity comparison across POSIX and Windows.
 */
export function normalizeCanonicalPath(
  rawPath?: string | null,
  isWindows = typeof process !== 'undefined' && process.platform === 'win32'
): string | null {
  if (!rawPath) return null;
  let normalized = rawPath.replace(/\\/g, '/').trim();
  if (!normalized) return null;
  // Collapse redundant slashes while preserving Windows UNC prefix //server/share
  const isUnc = normalized.startsWith('//');
  normalized = normalized.replace(/\/+/g, '/');
  if (isUnc && !normalized.startsWith('//')) {
    normalized = '/' + normalized;
  }
  if (normalized.length > 1 && normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1);
  }
  return isWindows ? normalized.toLowerCase() : normalized;
}

/**
 * Returns true if a folder path is a virtual placeholder (e.g. `/local/...` or `/library/...`).
 */
export function isVirtualFolderPath(rawPath?: string | null): boolean {
  if (!rawPath) return true;
  const norm = rawPath.replace(/\\/g, '/').trim();
  return !norm || norm.startsWith('/local/') || norm.startsWith('/library/');
}

/**
 * Compares whether two folders represent the same backing directory.
 * Never merges two distinct real filesystem paths that happen to share a basename.
 */
export function areFoldersSameLocation(
  a: { id?: string; name: string; path?: string },
  b: { id?: string; name: string; path?: string },
  isWindows = typeof process !== 'undefined' && process.platform === 'win32'
): boolean {
  if (a.id && b.id && a.id === b.id) return true;

  const aReal = !isVirtualFolderPath(a.path);
  const bReal = !isVirtualFolderPath(b.path);

  if (aReal && bReal) {
    return (
      normalizeCanonicalPath(a.path, isWindows) ===
      normalizeCanonicalPath(b.path, isWindows)
    );
  }

  // Never collapse a real filesystem folder with a virtual folder or vice versa unless IDs match
  if (aReal !== bReal) {
    return false;
  }

  return a.name.toLowerCase().trim() === b.name.toLowerCase().trim();
}

/**
 * Builds a collision-free deterministic ID for a subfolder node based on its
 * root identifier and exact relative path segments (so `Dir2/Dir3` and
 * `Dir2/Dir3/Dir4/Dir3` or `a-b` and `a/b` never collide).
 */
export function makeStableSubfolderId(
  rootIdOrName: string,
  relativeParts: string[]
): string {
  const cleanRel = relativeParts
    .map((p) => p.trim())
    .filter(Boolean)
    .join('/');
  const leaf = relativeParts[relativeParts.length - 1] || 'sub';
  const slug = leaf.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24) || 'sub';
  const hash = shortStableHash(`${rootIdOrName}|${cleanRel}`);
  return `sf-${slug}-${hash}`;
}

/**
 * Builds a collision-free deterministic ID for an image scoped to its folder
 * root and exact relative path.
 */
export function makeStableImageId(
  prefix: 'img' | 'img-ext',
  scopeKey: string,
  relativePath: string,
  fileName: string
): string {
  const normRel = relativePath.replace(/\\/g, '/').trim();
  const stem = fileName.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24) || 'file';
  const hash = shortStableHash(`${scopeKey}|${normRel}`);
  return `${prefix}-${stem}-${hash}`;
}

/**
 * Finds a subfolder node by unique ID anywhere in a folder's tree and returns
 * both the node and its exact normalized relative path from the root folder
 * (e.g. `Dir2/Dir3` vs `Dir2/Dir3/Dir4/Dir3`).
 */
export function findSubfolderWithPath(
  list: SubfolderItem[],
  targetId: string,
  parentParts: string[] = []
): { item: SubfolderItem; relativePath: string } | null {
  for (const item of list) {
    const nextParts = [...parentParts, item.name];
    if (item.id === targetId) {
      return {
        item,
        relativePath: normalizeSubfolderPath(nextParts.join('/')) || item.name,
      };
    }
    if (item.subfolders?.length) {
      const found = findSubfolderWithPath(item.subfolders, targetId, nextParts);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Finds a subfolder node matching an exact normalized relative path (case-insensitive).
 */
export function findSubfolderByRelativePath(
  subfolders: SubfolderItem[],
  targetRelativePath: string
): SubfolderItem | null {
  const norm = normalizeSubfolderPath(targetRelativePath);
  if (!norm) return null;
  const segs = norm.split('/').filter(Boolean);
  let current = subfolders;
  let found: SubfolderItem | null = null;
  for (const seg of segs) {
    const segLower = seg.toLowerCase();
    const match = current.find((sf) => sf.name.toLowerCase().trim() === segLower);
    if (!match) return null;
    found = match;
    current = match.subfolders || [];
  }
  return found;
}

/**
 * Returns true if `candidatePath` is inside `dirPath` (or equal when `allowSame` is true).
 * Uses canonical slash/case normalization across POSIX and Windows.
 */
export function isPathInsideDirectory(
  candidatePath: string | null | undefined,
  dirPath: string | null | undefined,
  allowSame = false,
  isWindows = typeof process !== 'undefined' && process.platform === 'win32'
): boolean {
  const normCandidate = normalizeCanonicalPath(candidatePath, isWindows);
  const normDir = normalizeCanonicalPath(dirPath, isWindows);
  if (!normCandidate || !normDir) return false;
  if (normCandidate === normDir) return allowSame;
  const prefix = normDir.endsWith('/') ? normDir : `${normDir}/`;
  return normCandidate.startsWith(prefix);
}

/**
 * Derives the normalized relative subfolder path of a file inside a folder root.
 * Returns `null` when the file is directly inside `folderRootPath`, or `undefined`
 * when `fileAbsolutePath` is not contained within `folderRootPath`.
 */
export function deriveSubfolderFromPaths(
  folderRootPath: string | null | undefined,
  fileAbsolutePath: string | null | undefined,
  isWindows = typeof process !== 'undefined' && process.platform === 'win32'
): string | null | undefined {
  if (isVirtualFolderPath(folderRootPath)) return undefined;
  if (!fileAbsolutePath || !folderRootPath) return undefined;

  const normRootRaw = folderRootPath.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/+$/, '');
  const normFileRaw = fileAbsolutePath.replace(/\\/g, '/').replace(/\/+/g, '/');
  const normRootCmp = isWindows ? normRootRaw.toLowerCase() : normRootRaw;
  const normFileCmp = isWindows ? normFileRaw.toLowerCase() : normFileRaw;
  const prefix = normRootCmp.endsWith('/') ? normRootCmp : `${normRootCmp}/`;

  if (!normFileCmp.startsWith(prefix)) return undefined;

  const relRaw = normFileRaw.slice(prefix.length);
  const parts = relRaw.split('/').filter((seg) => seg.length > 0 && seg !== '.');
  if (parts.length <= 1) {
    return null;
  }
  return normalizeSubfolderPath(parts.slice(0, -1).join('/'));
}

