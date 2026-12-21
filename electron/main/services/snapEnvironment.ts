import fs from 'fs';
import path from 'path';

export const SNAP_PACKAGE_NAME = 'gallery';
export const LEGACY_SNAP_PACKAGE_NAMES = ['hello-world-electron'] as const;

export interface ResolvedAppPaths {
  isSnap: boolean;
  dataDir: string;
  dbPath: string;
  thumbCacheDir: string;
  imagesBaseDir: string;
}

export interface LegacyMigrationResult {
  migratedDb: boolean;
  migratedThumbFiles: number;
  migratedImageFiles?: number;
  sourceDbPath?: string;
}

export interface FilesystemAccessDiagnosis {
  isPermissionDenied: boolean;
  isMissing: boolean;
  code?: string;
  suggestedCommand?: string;
  message: string;
}

export function isRunningInSnap(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.SNAP?.trim() || env.SNAP_NAME?.trim());
}

/**
 * Resolves Chromium launch switches required under strict Snap confinement
 * where the setuid chrome-sandbox helper is unusable on nosuid squashfs mounts.
 */
export function resolveSnapLaunchFlags(env: NodeJS.ProcessEnv = process.env): string[] {
  if (!isRunningInSnap(env)) return [];
  return ['no-sandbox', 'disable-dev-shm-usage'];
}

/**
 * Resolves persistent, writable directories for SQLite, thumbnail cache, and managed local images.
 * Under Snap, SNAP_USER_COMMON is shared across revisions so updates do not duplicate or lose data.
 */
export function resolveAppPaths(params: {
  userDataDir: string;
  isPackaged: boolean;
  appRootDir?: string;
  env?: NodeJS.ProcessEnv;
}): ResolvedAppPaths {
  const env = params.env || process.env;
  const inSnap = isRunningInSnap(env);
  const snapCommon = env.SNAP_USER_COMMON?.trim();
  const appRoot = params.appRootDir || process.cwd();

  const dataDir = inSnap && snapCommon ? path.resolve(snapCommon) : path.resolve(params.userDataDir);
  const dbPath = env.SQLITE_DB_PATH?.trim()
    ? path.resolve(env.SQLITE_DB_PATH.trim())
    : path.join(dataDir, 'gallery.db');
  const thumbCacheDir = env.THUMBNAIL_CACHE_DIR?.trim()
    ? path.resolve(env.THUMBNAIL_CACHE_DIR.trim())
    : path.join(dataDir, 'thumb-cache');

  const imagesBaseDir = env.IMAGES_BASE_DIR?.trim()
    ? path.resolve(env.IMAGES_BASE_DIR.trim())
    : inSnap || params.isPackaged
      ? path.join(dataDir, 'images')
      : path.resolve(appRoot, 'src', 'assets', 'images');

  return {
    isSnap: inSnap,
    dataDir,
    dbPath,
    thumbCacheDir,
    imagesBaseDir,
  };
}

function copyFileIfReadable(src: string, dest: string): boolean {
  try {
    if (!fs.existsSync(src)) return false;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    return true;
  } catch {
    return false;
  }
}

function copyDirectoryMissingFiles(srcDir: string, destDir: string): number {
  let copied = 0;
  try {
    if (!fs.existsSync(srcDir) || !fs.statSync(srcDir).isDirectory()) return 0;
    fs.mkdirSync(destDir, { recursive: true });
    const entries = fs.readdirSync(srcDir, { withFileTypes: true });
    for (const entry of entries) {
      const srcPath = path.join(srcDir, entry.name);
      const destPath = path.join(destDir, entry.name);
      if (entry.isDirectory()) {
        copied += copyDirectoryMissingFiles(srcPath, destPath);
      } else if (entry.isFile() && !fs.existsSync(destPath)) {
        if (copyFileIfReadable(srcPath, destPath)) {
          copied++;
        }
      }
    }
  } catch {
    // Ignore unreadable legacy directories; never block startup
  }
  return copied;
}

/**
 * Safely migrates existing Linux SQLite records and thumbnail cache into the
 * persistent Snap data directory using non-destructive copies.
 */
export function migrateLegacySnapData(params: {
  targetDbPath: string;
  targetThumbCacheDir: string;
  targetImagesDir?: string;
  legacyDataDirs: string[];
}): LegacyMigrationResult {
  let migratedDb = false;
  let migratedThumbFiles = 0;
  let migratedImageFiles = 0;
  let sourceDbPath: string | undefined;

  if (!fs.existsSync(params.targetDbPath)) {
    for (const dir of params.legacyDataDirs) {
      if (!dir) continue;
      const candidateDb = path.resolve(dir, 'gallery.db');
      if (candidateDb === path.resolve(params.targetDbPath)) continue;
      if (!copyFileIfReadable(candidateDb, params.targetDbPath)) {
        continue;
      }
      // Preserve WAL/SHM sidecar files if present so uncheckpointed writes survive migration
      for (const suffix of ['-wal', '-shm']) {
        const sidecarSrc = `${candidateDb}${suffix}`;
        const sidecarDest = `${params.targetDbPath}${suffix}`;
        if (fs.existsSync(sidecarSrc) && !fs.existsSync(sidecarDest)) {
          copyFileIfReadable(sidecarSrc, sidecarDest);
        }
      }
      migratedDb = true;
      sourceDbPath = candidateDb;
      break;
    }
  }

  for (const dir of params.legacyDataDirs) {
    if (!dir) continue;
    const candidateThumbDir = path.resolve(dir, 'thumb-cache');
    if (candidateThumbDir === path.resolve(params.targetThumbCacheDir)) continue;
    if (fs.existsSync(candidateThumbDir)) {
      migratedThumbFiles += copyDirectoryMissingFiles(
        candidateThumbDir,
        params.targetThumbCacheDir
      );
      if (migratedThumbFiles > 0) break;
    }
  }

  if (params.targetImagesDir) {
    for (const dir of params.legacyDataDirs) {
      if (!dir) continue;
      const candidateImagesDir = path.resolve(dir, 'images');
      if (candidateImagesDir === path.resolve(params.targetImagesDir)) continue;
      if (fs.existsSync(candidateImagesDir)) {
        migratedImageFiles += copyDirectoryMissingFiles(
          candidateImagesDir,
          params.targetImagesDir
        );
        if (migratedImageFiles > 0) break;
      }
    }
  }

  return { migratedDb, migratedThumbFiles, migratedImageFiles, sourceDbPath };
}

export function getLegacyLinuxDataDirs(
  userDataDir: string,
  env: NodeJS.ProcessEnv = process.env
): string[] {
  const resolvedUserData = path.resolve(userDataDir);
  const candidates: string[] = [];

  if (isRunningInSnap(env)) {
    candidates.push(resolvedUserData);
  }

  const parentDir = path.dirname(resolvedUserData);
  for (const legacyName of LEGACY_SNAP_PACKAGE_NAMES) {
    candidates.push(path.join(parentDir, legacyName));
  }

  const homeCandidates = [env.SNAP_REAL_HOME?.trim(), env.HOME?.trim()].filter(
    (h): h is string => Boolean(h)
  );
  for (const homeDir of homeCandidates) {
    for (const legacyName of LEGACY_SNAP_PACKAGE_NAMES) {
      candidates.push(path.join(homeDir, 'snap', legacyName, 'common'));
      candidates.push(path.join(homeDir, '.config', legacyName));
    }
    candidates.push(path.join(homeDir, '.config', SNAP_PACKAGE_NAME));
  }

  const xdgConfig = env.XDG_CONFIG_HOME?.trim();
  if (xdgConfig) {
    for (const legacyName of LEGACY_SNAP_PACKAGE_NAMES) {
      candidates.push(path.join(xdgConfig, legacyName));
    }
  }

  // Always retain userDataDir itself as a fallback candidate for Snap tests expecting it
  if (!candidates.includes(resolvedUserData)) {
    candidates.push(resolvedUserData);
  }

  return Array.from(new Set(candidates));
}

function isRemovableMountPath(targetPath: string): boolean {
  const normalized = path.posix.normalize(targetPath.replace(/\\/g, '/'));
  return (
    normalized === '/media' ||
    normalized.startsWith('/media/') ||
    normalized === '/run/media' ||
    normalized.startsWith('/run/media/') ||
    normalized === '/mnt' ||
    normalized.startsWith('/mnt/')
  );
}

/**
 * Diagnoses filesystem errors so Snap confinement denials produce clear,
 * actionable guidance instead of silent empty folders or false deletions.
 */
export function classifyFilesystemError(
  targetPath: string,
  err: unknown,
  env: NodeJS.ProcessEnv = process.env
): FilesystemAccessDiagnosis {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  const inSnap = isRunningInSnap(env);
  const snapName = env.SNAP_INSTANCE_NAME?.trim() || env.SNAP_NAME?.trim() || SNAP_PACKAGE_NAME;

  if (code === 'EACCES' || code === 'EPERM') {
    if (inSnap && isRemovableMountPath(targetPath)) {
      const suggestedCommand = `sudo snap connect ${snapName}:removable-media`;
      return {
        isPermissionDenied: true,
        isMissing: false,
        code,
        suggestedCommand,
        message: `Access denied to removable drive path "${targetPath}". Grant Snap permission by running: ${suggestedCommand}`,
      };
    }
    if (inSnap) {
      const suggestedCommand = `sudo snap connect ${snapName}:home`;
      return {
        isPermissionDenied: true,
        isMissing: false,
        code,
        suggestedCommand,
        message: `Access denied to "${targetPath}" under Snap confinement. Ensure home access is enabled (${suggestedCommand}) or choose a permitted directory.`,
      };
    }
    return {
      isPermissionDenied: true,
      isMissing: false,
      code,
      message: `Permission denied accessing "${targetPath}". Check your user permissions for this folder.`,
    };
  }

  if (code === 'ENOENT' || code === 'ENOTDIR') {
    return {
      isPermissionDenied: false,
      isMissing: true,
      code,
      message: `Folder not found or temporarily disconnected: "${targetPath}".`,
    };
  }

  const detail = err instanceof Error ? err.message : String(err);
  return {
    isPermissionDenied: false,
    isMissing: false,
    code,
    message: `Unable to access "${targetPath}": ${detail}`,
  };
}
