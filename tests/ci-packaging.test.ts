import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  extractSnapcraftVersion,
  getExpectedArtifactNames,
  isPrereleaseVersion,
  toFourPartVersion,
  validateDistBundles,
  validatePackagedDir,
  validateReleaseArtifacts,
  validateReleaseVersion,
} from '../scripts/validate-ci-artifacts.mjs';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('CI packaging and release validation', () => {
  it('detects prerelease versions and converts SemVer to 4-part Windows VIProductVersion', () => {
    expect(isPrereleaseVersion('1.0.0')).toBe(false);
    expect(isPrereleaseVersion('v1.0.0')).toBe(false);
    expect(isPrereleaseVersion('0.9.0-beta.1')).toBe(true);
    expect(isPrereleaseVersion('v1.2.0-rc.2')).toBe(true);

    expect(toFourPartVersion('1.0.0')).toBe('1.0.0.0');
    expect(toFourPartVersion('v0.9.0-beta.1')).toBe('0.9.0.0');
    expect(toFourPartVersion('2.4.12-alpha.3+build.9')).toBe('2.4.12.0');
  });

  it('builds canonical versioned artifact filenames for Windows and Ubuntu/Linux', () => {
    expect(getExpectedArtifactNames('0.9.0-beta.1')).toEqual({
      windowsInstaller: 'Gallery-0.9.0-beta.1-Setup.exe',
      windowsPortable: 'Gallery-0.9.0-beta.1-Portable.exe',
      ubuntuDeb: 'Gallery-0.9.0-beta.1-amd64.deb',
      ubuntuSnap: 'Gallery-0.9.0-beta.1-amd64.snap',
      linuxAppImage: 'Gallery-0.9.0-beta.1-x86_64.AppImage',
    });
  });

  it('extracts snapcraft version and enforces version/tag alignment', () => {
    expect(extractSnapcraftVersion("name: gallery\nversion: '1.0.0'\nbase: core22\n")).toBe('1.0.0');
    expect(extractSnapcraftVersion('name: gallery\nversion: "0.9.0-beta.1"\n')).toBe('0.9.0-beta.1');

    const ok = validateReleaseVersion({
      packageVersion: '0.9.0-beta.1',
      snapVersion: '0.9.0-beta.1',
      tag: 'v0.9.0-beta.1',
    });
    expect(ok.ok).toBe(true);
    expect(ok.isPrerelease).toBe(true);

    const mismatch = validateReleaseVersion({
      packageVersion: '1.0.0',
      snapVersion: '0.9.9',
      tag: 'v1.0.1',
    });
    expect(mismatch.ok).toBe(false);
    expect(mismatch.errors).toHaveLength(2);
  });

  it('validates packaged app directory native modules and rejects leaked gallery.db files', () => {
    const dir = makeTempDir('gallery-pkg-linux-x64-');
    const write = (rel: string, content = 'stub') => {
      const full = path.join(dir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content);
    };

    write('gallery', 'binary');
    write('resources/app.asar', 'asar');
    write('resources/app.asar.unpacked/dist/electron/main/workers/imageProcessor.worker.cjs', 'worker');
    write('resources/app.asar.unpacked/dist/assets/images/placeholder.txt', 'asset');
    write('resources/app.asar.unpacked/node_modules/sqlite3/build/Release/node_sqlite3.node', 'sqlite');
    write('resources/app.asar.unpacked/node_modules/@img/sharp-linux-x64/lib/sharp.node', 'sharp');

    expect(validatePackagedDir(dir).ok).toBe(true);

    // Leak a local gallery.db into packaged resources and verify validator rejects it
    write('resources/gallery.db', 'leaked-db');
    const leaked = validatePackagedDir(dir);
    expect(leaked.ok).toBe(false);
    expect(leaked.errors.some((e) => e.includes('leaked database'))).toBe(true);
  });

  it('validates required versioned release artifacts exist and are non-empty', () => {
    const dir = makeTempDir('gallery-release-');
    const version = '0.9.0-beta.1';
    const names = getExpectedArtifactNames(version);
    const payload = Buffer.alloc(2048, 1);

    for (const fileName of Object.values(names)) {
      fs.writeFileSync(path.join(dir, fileName), payload);
    }

    expect(validateReleaseArtifacts({ dir, version, platform: 'all' }).ok).toBe(true);

    fs.rmSync(path.join(dir, names.ubuntuSnap));
    const missing = validateReleaseArtifacts({ dir, version, platform: 'linux' });
    expect(missing.ok).toBe(false);
    expect(missing.errors[0]).toContain(names.ubuntuSnap);
  });

  it('rejects dist/ bundles missing required files or hardcoding localhost:3000 in Electron main', () => {
    const dir = makeTempDir('gallery-dist-');
    const write = (rel: string, content: string) => {
      const full = path.join(dir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content);
    };

    write('dist/renderer/index.html', '<html></html>');
    write('dist/renderer/bundle.js', 'console.log(1);');
    write('dist/electron/preload/index.cjs', 'module.exports = {};');
    write('dist/electron/main/workers/imageProcessor.worker.cjs', 'module.exports = {};');
    write(
      'dist/electron/main/index.cjs',
      'const sql = "CREATE TABLE IF NOT EXISTS images (id TEXT)"; mainWindow.loadFile(htmlPath);'
    );

    expect(validateDistBundles(dir).ok).toBe(true);

    write('dist/electron/main/index.cjs', 'mainWindow.loadURL("http://localhost:3000");');
    const bad = validateDistBundles(dir);
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBeGreaterThanOrEqual(2);
  });
});
