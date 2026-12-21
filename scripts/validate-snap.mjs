import fs from 'fs';
import path from 'path';

const root = process.cwd();
const errors = [];

function check(condition, message) {
  if (!condition) {
    errors.push(message);
  }
}

function readText(relPath) {
  const full = path.join(root, relPath);
  if (!fs.existsSync(full)) {
    errors.push(`Missing required file: ${relPath}`);
    return null;
  }
  return fs.readFileSync(full, 'utf8');
}

// 1. Validate package.json
const pkgRaw = readText('package.json');
let pkg = null;
if (pkgRaw) {
  pkg = JSON.parse(pkgRaw);
  check(Boolean(pkg.scripts?.['build:snap']), 'Missing package.json script: build:snap');
  check(Boolean(pkg.scripts?.['snap:validate']), 'Missing package.json script: snap:validate');
  check(Boolean(pkg.scripts?.build), 'Existing script "build" must remain intact');
  check(Boolean(pkg.scripts?.make), 'Existing script "make" must remain intact');
}

// 2. Validate snap/snapcraft.yaml
const yamlRaw = readText('snap/snapcraft.yaml');
if (yamlRaw && pkg) {
  check(yamlRaw.includes(`name: ${pkg.name}`), `snapcraft.yaml name must match package.json (${pkg.name})`);
  check(
    yamlRaw.includes(`version: '${pkg.version}'`) || yamlRaw.includes(`version: "${pkg.version}"`),
    `snapcraft.yaml version must match package.json (${pkg.version})`
  );
  check(/confinement:\s*strict\b/.test(yamlRaw), 'snapcraft.yaml must use strict confinement');
  check(!/confinement:\s*classic\b/.test(yamlRaw), 'snapcraft.yaml must not use classic confinement');
  check(/base:\s*core22\b/.test(yamlRaw), 'snapcraft.yaml should target supported base core22');
  check(yamlRaw.includes('build-on: amd64'), 'snapcraft.yaml must support amd64 architecture');
  check(yamlRaw.includes('build-on: arm64'), 'snapcraft.yaml must support arm64 architecture');
  for (const iface of ['home', 'removable-media', 'desktop', 'wayland', 'x11', 'opengl']) {
    check(yamlRaw.includes(`- ${iface}`), `snapcraft.yaml missing required interface plug: ${iface}`);
  }
  check(!yamlRaw.includes('- system-files'), 'snapcraft.yaml must not request unrestricted system-files');
  check(yamlRaw.includes('icon: snap/gui/gallery.png'), 'snapcraft.yaml must reference snap/gui/gallery.png');
}

// 3. Validate PNG icon integrity
const iconPath = path.join(root, 'snap/gui/gallery.png');
if (!fs.existsSync(iconPath)) {
  errors.push('Missing Snap icon: snap/gui/gallery.png');
} else {
  const buf = fs.readFileSync(iconPath);
  const pngMagic = '89504e470d0a1a0a';
  check(buf.length >= 24 && buf.subarray(0, 8).toString('hex') === pngMagic, 'snap/gui/gallery.png is not a valid PNG file');
  if (buf.length >= 24 && buf.subarray(0, 8).toString('hex') === pngMagic) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    check(width >= 256 && height >= 256, `snap/gui/gallery.png should be at least 256x256 (got ${width}x${height})`);
  }
}

// 4. Validate desktop entry
const desktopRaw = readText('snap/gui/gallery.desktop');
if (desktopRaw) {
  check(desktopRaw.includes('[Desktop Entry]'), 'gallery.desktop missing [Desktop Entry] header');
  check(desktopRaw.includes('Name=Gallery'), 'gallery.desktop missing Name=Gallery');
  check(desktopRaw.includes('Exec=hello-world-electron'), 'gallery.desktop missing Exec=hello-world-electron');
  check(desktopRaw.includes('Icon=${SNAP}/meta/gui/icon.png'), 'gallery.desktop missing Icon=${SNAP}/meta/gui/icon.png');
  check(desktopRaw.includes('Terminal=false'), 'gallery.desktop must set Terminal=false');
  check(desktopRaw.includes('Categories=Graphics;'), 'gallery.desktop must declare Graphics category');
}

// 5. Validate launcher script
const launcherPath = path.join(root, 'snap/local/launch-gallery.sh');
const launcherRaw = readText('snap/local/launch-gallery.sh');
if (launcherRaw) {
  check(launcherRaw.startsWith('#!/bin/sh'), 'launch-gallery.sh must start with #!/bin/sh');
  check(launcherRaw.includes('--no-sandbox'), 'launch-gallery.sh must pass --no-sandbox for strict Snap Electron');
  check(launcherRaw.includes('SNAP_USER_COMMON'), 'launch-gallery.sh must prepare SNAP_USER_COMMON directories');
  const mode = fs.statSync(launcherPath).mode;
  const isExecutable = (mode & 0o111) !== 0;
  const snapEnforcesExec = Boolean(
    yamlRaw && yamlRaw.includes('chmod +x "$CRAFT_PRIME/bin/launch-gallery"')
  );
  check(
    isExecutable || snapEnforcesExec,
    'snap/local/launch-gallery.sh must be executable (or chmod +x in snap/snapcraft.yaml)'
  );
  if (!isExecutable && snapEnforcesExec) {
    console.warn(
      'Warning: snap/local/launch-gallery.sh lacks local +x bit; snapcraft.yaml will apply chmod +x during priming.'
    );
  }
}

// 6. Validate forge.config.cjs ASAR unpacking for native modules
const forgeRaw = readText('forge.config.cjs');
if (forgeRaw) {
  check(forgeRaw.includes('node_modules/sqlite3'), 'forge.config.cjs must unpack sqlite3 native addon');
  check(forgeRaw.includes('node_modules/sharp'), 'forge.config.cjs must unpack sharp module');
  check(forgeRaw.includes('node_modules/@img'), 'forge.config.cjs must unpack @img native libvips binaries');
  check(forgeRaw.includes('dist/electron/main/workers'), 'forge.config.cjs must unpack worker thread scripts');
  check(forgeRaw.includes('node,so'), 'forge.config.cjs must unpack native .node and .so binaries');
}

if (errors.length > 0) {
  console.error('Snap validation FAILED:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('Snap packaging configuration validation PASSED.');
console.log(`  Package: ${pkg.name} v${pkg.version} (strict, core22, amd64 + arm64)`);
console.log(`  Icon: snap/gui/gallery.png (valid PNG)`);
console.log(`  Desktop entry: snap/gui/gallery.desktop`);
console.log(`  Launcher: snap/local/launch-gallery.sh`);
