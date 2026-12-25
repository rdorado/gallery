import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

/**
 * Determine whether a version/tag represents a prerelease (e.g., 0.9.0-beta.1, 1.0.0-rc.1).
 */
export function isPrereleaseVersion(version) {
  const clean = String(version).trim().replace(/^v/, '');
  return /^\d+\.\d+\.\d+-.+/.test(clean);
}

/**
 * Convert a SemVer string into a 4-part numeric Windows VIProductVersion string.
 */
export function toFourPartVersion(version) {
  const clean = String(version).trim().replace(/^v/, '').split('-')[0].split('+')[0];
  const parts = clean.split('.').map((part) => {
    const parsed = Number.parseInt(part, 10);
    return Number.isFinite(parsed) && parsed >= 0 && parsed <= 65535 ? parsed : 0;
  });
  while (parts.length < 4) parts.push(0);
  return parts.slice(0, 4).join('.');
}

/**
 * Compute canonical release artifact filenames for a given application version.
 */
export function getExpectedArtifactNames(version) {
  const v = String(version).trim().replace(/^v/, '');
  return {
    windowsInstaller: `Gallery-${v}-Setup.exe`,
    windowsPortable: `Gallery-${v}-Portable.exe`,
    ubuntuDeb: `Gallery-${v}-amd64.deb`,
    ubuntuSnap: `Gallery-${v}-amd64.snap`,
    linuxAppImage: `Gallery-${v}-x86_64.AppImage`,
  };
}

/**
 * Extract the declared version from snap/snapcraft.yaml content.
 */
export function extractSnapcraftVersion(yamlContent) {
  const match = String(yamlContent).match(/^version:\s*['"]?([^'"\r\n]+)['"]?\s*$/m);
  return match ? match[1].trim() : null;
}

/**
 * Validate version consistency across package.json, snap/snapcraft.yaml, and optional Git tag.
 */
export function validateReleaseVersion({ packageVersion, snapVersion, tag }) {
  const errors = [];
  if (!packageVersion || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(packageVersion)) {
    errors.push(`Invalid package.json version: ${packageVersion}`);
  }
  if (snapVersion && snapVersion !== packageVersion) {
    errors.push(`snap/snapcraft.yaml version (${snapVersion}) does not match package.json (${packageVersion})`);
  }
  if (tag) {
    const expectedTag = `v${packageVersion}`;
    if (tag !== expectedTag) {
      errors.push(`Release tag (${tag}) does not match package.json version (expected ${expectedTag})`);
    }
  }
  return {
    ok: errors.length === 0,
    errors,
    version: packageVersion,
    isPrerelease: isPrereleaseVersion(packageVersion),
    viVersion: toFourPartVersion(packageVersion),
    artifacts: getExpectedArtifactNames(packageVersion),
  };
}

function findFilesRecursive(dir, predicate, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findFilesRecursive(full, predicate, results);
    } else if (predicate(entry.name, full)) {
      results.push(full);
    }
  }
  return results;
}

/**
 * Validate built production bundles in dist/ before packaging.
 */
export function validateDistBundles(rootDir = process.cwd()) {
  const errors = [];
  const requiredFiles = [
    'dist/renderer/index.html',
    'dist/renderer/bundle.js',
    'dist/electron/main/index.cjs',
    'dist/electron/preload/index.cjs',
    'dist/electron/main/workers/imageProcessor.worker.cjs',
  ];

  for (const rel of requiredFiles) {
    const full = path.join(rootDir, rel);
    if (!fs.existsSync(full)) {
      errors.push(`Missing built production file: ${rel}`);
    } else if (fs.statSync(full).size === 0) {
      errors.push(`Built production file is empty: ${rel}`);
    }
  }

  const mainBundlePath = path.join(rootDir, 'dist/electron/main/index.cjs');
  if (fs.existsSync(mainBundlePath)) {
    const mainBundle = fs.readFileSync(mainBundlePath, 'utf8');
    if (!mainBundle.includes('CREATE TABLE IF NOT EXISTS')) {
      errors.push('dist/electron/main/index.cjs does not appear to bundle SQLite schema migrations');
    }
    if (mainBundle.includes('http://localhost:3000') || mainBundle.includes('http://127.0.0.1:3000')) {
      errors.push('dist/electron/main/index.cjs must not hardcode a port 3000 dev server URL');
    }
    if (!mainBundle.includes('loadFile(')) {
      errors.push('dist/electron/main/index.cjs must load packaged renderer HTML via loadFile()');
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Validate an Electron Forge packaged app directory (out/Gallery-win32-x64 or out/Gallery-linux-x64).
 */
export function validatePackagedDir(packagedDir) {
  const errors = [];
  if (!fs.existsSync(packagedDir)) {
    return { ok: false, errors: [`Packaged directory does not exist: ${packagedDir}`] };
  }

  const isWin = path.basename(packagedDir).includes('win32');
  const exeName = isWin ? 'gallery.exe' : 'gallery';
  const exePath = path.join(packagedDir, exeName);
  if (!fs.existsSync(exePath) || fs.statSync(exePath).size === 0) {
    errors.push(`Missing or empty executable: ${exePath}`);
  }

  const asarPath = path.join(packagedDir, 'resources', 'app.asar');
  if (!fs.existsSync(asarPath) || fs.statSync(asarPath).size === 0) {
    errors.push(`Missing or empty resources/app.asar in ${packagedDir}`);
  }

  const unpackedDir = path.join(packagedDir, 'resources', 'app.asar.unpacked');
  const workerPath = path.join(
    unpackedDir,
    'dist',
    'electron',
    'main',
    'workers',
    'imageProcessor.worker.cjs'
  );
  if (!fs.existsSync(workerPath) || fs.statSync(workerPath).size === 0) {
    errors.push(`Missing unpacked worker script: ${workerPath}`);
  }

  const sqliteNodes = findFilesRecursive(
    path.join(unpackedDir, 'node_modules', 'sqlite3'),
    (name) => name.endsWith('.node')
  );
  if (sqliteNodes.length === 0) {
    errors.push(`Missing unpacked SQLite native binary (.node) under ${unpackedDir}/node_modules/sqlite3`);
  }

  const sharpNodes = findFilesRecursive(
    path.join(unpackedDir, 'node_modules', '@img'),
    (name) => name.endsWith('.node')
  );
  if (sharpNodes.length === 0) {
    errors.push(`Missing unpacked sharp/@img native binary (.node) under ${unpackedDir}/node_modules/@img`);
  }

  const assetsDir = path.join(unpackedDir, 'dist', 'assets');
  if (!fs.existsSync(assetsDir)) {
    errors.push(`Missing unpacked assets directory: ${assetsDir}`);
  }

  const leakedDbs = findFilesRecursive(
    path.join(packagedDir, 'resources'),
    (name) => /^gallery\.db(-wal|-shm)?$/i.test(name)
  );
  if (leakedDbs.length > 0) {
    errors.push(`Packaged app contains leaked database files: ${leakedDbs.join(', ')}`);
  }

  return { ok: errors.length === 0, errors, sqliteNodes, sharpNodes };
}

/**
 * Validate final versioned release artifacts exist and are non-empty.
 */
export function validateReleaseArtifacts({ dir, version, platform = 'all' }) {
  const names = getExpectedArtifactNames(version);
  const expected = [];
  if (platform === 'win' || platform === 'all') {
    expected.push(names.windowsInstaller, names.windowsPortable);
  }
  if (platform === 'linux' || platform === 'all') {
    expected.push(names.ubuntuDeb, names.ubuntuSnap, names.linuxAppImage);
  }

  const errors = [];
  const found = [];
  for (const fileName of expected) {
    const full = path.join(dir, fileName);
    if (!fs.existsSync(full)) {
      errors.push(`Missing release artifact: ${fileName}`);
      continue;
    }
    const stat = fs.statSync(full);
    if (stat.size < 1024) {
      errors.push(`Release artifact appears invalid or too small (${stat.size} bytes): ${fileName}`);
      continue;
    }
    found.push({ fileName, sizeBytes: stat.size });
  }

  return { ok: errors.length === 0, errors, found, expected };
}

function runCli() {
  const args = process.argv.slice(2);
  const rootDir = process.cwd();
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const snapYamlPath = path.join(rootDir, 'snap', 'snapcraft.yaml');
  const snapVersion = fs.existsSync(snapYamlPath)
    ? extractSnapcraftVersion(fs.readFileSync(snapYamlPath, 'utf8'))
    : null;

  const checkVersion = args.includes('--check-version');
  const checkDist = args.includes('--check-dist');
  const packagedArg = args.find((a) => a.startsWith('--check-packaged='))?.split('=')[1];
  const artifactsArg = args.find((a) => a.startsWith('--check-artifacts='))?.split('=')[1];
  const platformArg = args.find((a) => a.startsWith('--platform='))?.split('=')[1] || 'all';
  const tagArg = args.find((a) => a.startsWith('--tag='))?.split('=')[1] || process.env.RELEASE_TAG || '';
  const writeGithubOutput = args.includes('--github-output');

  const errors = [];

  if (checkVersion || (!checkDist && !packagedArg && !artifactsArg)) {
    const result = validateReleaseVersion({
      packageVersion: pkg.version,
      snapVersion,
      tag: tagArg || undefined,
    });
    if (!result.ok) {
      errors.push(...result.errors);
    } else {
      console.log(`Version check PASSED: v${result.version} (prerelease=${result.isPrerelease}, vi=${result.viVersion})`);
      if (writeGithubOutput && process.env.GITHUB_OUTPUT) {
        const lines = [
          `version=${result.version}`,
          `tag=v${result.version}`,
          `is_prerelease=${result.isPrerelease}`,
          `vi_version=${result.viVersion}`,
          `windows_installer=${result.artifacts.windowsInstaller}`,
          `windows_portable=${result.artifacts.windowsPortable}`,
          `ubuntu_deb=${result.artifacts.ubuntuDeb}`,
          `ubuntu_snap=${result.artifacts.ubuntuSnap}`,
          `linux_appimage=${result.artifacts.linuxAppImage}`,
        ];
        fs.appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
      }
    }
  }

  if (checkDist) {
    const result = validateDistBundles(rootDir);
    if (!result.ok) {
      errors.push(...result.errors);
    } else {
      console.log('Production dist/ validation PASSED.');
    }
  }

  if (packagedArg) {
    const result = validatePackagedDir(path.resolve(rootDir, packagedArg));
    if (!result.ok) {
      errors.push(...result.errors);
    } else {
      console.log(
        `Packaged directory validation PASSED (${packagedArg}): sqlite3=${result.sqliteNodes.length} binary, @img=${result.sharpNodes.length} binary`
      );
    }
  }

  if (artifactsArg) {
    const result = validateReleaseArtifacts({
      dir: path.resolve(rootDir, artifactsArg),
      version: pkg.version,
      platform: platformArg,
    });
    if (!result.ok) {
      errors.push(...result.errors);
    } else {
      console.log(`Release artifacts validation PASSED (${platformArg}):`);
      for (const item of result.found) {
        console.log(`  - ${item.fileName} (${(item.sizeBytes / (1024 * 1024)).toFixed(2)} MB)`);
      }
    }
  }

  if (errors.length > 0) {
    console.error('CI packaging validation FAILED:');
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
}

const isMainModule =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  runCli();
}
