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

// 1. Validate package.json scripts & dependencies
const pkgRaw = readText('package.json');
let pkg = null;
if (pkgRaw) {
  pkg = JSON.parse(pkgRaw);
  check(Boolean(pkg.scripts?.['build:win']), 'Missing package.json script: build:win');
  check(Boolean(pkg.scripts?.['build:win:portable']), 'Missing package.json script: build:win:portable');
  check(Boolean(pkg.scripts?.['win:validate']), 'Missing package.json script: win:validate');
  check(Boolean(pkg.scripts?.['win:icon']), 'Missing package.json script: win:icon');
  check(
    Boolean(pkg.devDependencies?.['@electron-forge/maker-squirrel']),
    'Missing devDependency: @electron-forge/maker-squirrel'
  );
  check(
    Boolean(pkg.devDependencies?.['@electron-forge/maker-zip']),
    'Missing devDependency: @electron-forge/maker-zip'
  );
}

// 2. Validate forge.config.cjs Windows makers & native DLL unpacking
const forgeRaw = readText('forge.config.cjs');
if (forgeRaw) {
  check(forgeRaw.includes('@electron-forge/maker-squirrel'), 'forge.config.cjs must configure @electron-forge/maker-squirrel');
  check(forgeRaw.includes('@electron-forge/maker-zip'), 'forge.config.cjs must configure @electron-forge/maker-zip');
  check(forgeRaw.includes("'win32'"), 'forge.config.cjs maker-zip must include win32 platform');
  check(forgeRaw.includes('dll'), 'forge.config.cjs asar.unpack must unpack Windows .dll native binaries');
  check(forgeRaw.includes('resources/gallery.ico'), 'forge.config.cjs must reference resources/gallery.ico');
  check(forgeRaw.includes('node_modules/sqlite3'), 'forge.config.cjs must unpack sqlite3');
  check(forgeRaw.includes('node_modules/sharp'), 'forge.config.cjs must unpack sharp');
  check(forgeRaw.includes('node_modules/@img'), 'forge.config.cjs must unpack @img');
}

// 3. Validate Windows ICO binary format
const icoPath = path.join(root, 'resources', 'gallery.ico');
if (!fs.existsSync(icoPath)) {
  errors.push('Missing Windows icon: resources/gallery.ico (run npm run win:icon)');
} else {
  const buf = fs.readFileSync(icoPath);
  check(buf.length >= 22, 'resources/gallery.ico is too small to be a valid ICO file');
  if (buf.length >= 22) {
    const reserved = buf.readUInt16LE(0);
    const type = buf.readUInt16LE(2);
    const count = buf.readUInt16LE(4);
    check(reserved === 0 && type === 1, 'resources/gallery.ico has invalid ICO header');
    check(count >= 3, `resources/gallery.ico should contain multiple icon sizes (got ${count})`);
  }
}

if (errors.length > 0) {
  console.error('Windows build configuration validation FAILED:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('Windows build configuration validation PASSED.');
console.log(`  Package: ${pkg.name} v${pkg.version} (win32 x64 / arm64)`);
console.log('  Makers: Squirrel.Windows (.exe installer) + ZIP (portable)');
console.log('  Icon: resources/gallery.ico (valid multi-size ICO)');
