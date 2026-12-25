import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const args = process.argv.slice(2);
const packageOnly = args.includes('--package-only');
const archArg = args.find((a) => a.startsWith('--arch='))?.split('=')[1];
const targetArch = archArg || 'x64';

if (targetArch !== 'x64' && targetArch !== 'arm64') {
  console.error(`Invalid --arch value: ${targetArch} (expected x64 or arm64)`);
  process.exit(1);
}

function run(cmd, cmdArgs) {
  const isWin = process.platform === 'win32';
  const result = spawnSync(cmd, cmdArgs, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: isWin,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function commandExists(cmd) {
  const checker = process.platform === 'win32' ? 'where' : 'which';
  const res = spawnSync(checker, [cmd], { stdio: 'ignore' });
  return res.status === 0;
}

console.log(`==> Building Gallery bundles for Windows (${targetArch})...`);
run('npm', ['run', 'build']);

if (!fs.existsSync(path.join(ROOT, 'resources', 'gallery.ico'))) {
  console.log('==> Generating Windows icon (resources/gallery.ico)...');
  run('node', ['scripts/generate-win-icon.mjs']);
}

console.log('==> Validating Windows packaging configuration...');
run('node', ['scripts/validate-windows.mjs']);

if (process.platform !== 'win32' && !commandExists('wine')) {
  console.warn(
    [
      '',
      'NOTE: Building Windows .exe installers / embedding .ico metadata from Linux/macOS requires Wine and Mono.',
      'Skipping cross-platform Squirrel/rcedit step in this environment.',
      'To build on Windows (recommended):',
      '  npm install',
      packageOnly ? '  npm run build:win:portable' : '  npm run build:win',
      'Outputs will be placed in: out/make/squirrel.windows/' + targetArch + '/ and out/make/zip/win32/' + targetArch + '/',
    ].join('\n')
  );
  process.exit(0);
}

if (packageOnly) {
  console.log(`==> Packaging portable Windows app (win32/${targetArch})...`);
  run('node', ['node_modules/@electron-forge/cli/dist/electron-forge.js', 'package', '--platform=win32', `--arch=${targetArch}`]);
  console.log(`==> Portable Windows app ready in out/Gallery-win32-${targetArch}/`);
} else {
  console.log(`==> Building Windows distributables (Squirrel installer + ZIP) for win32/${targetArch}...`);
  run('node', ['node_modules/@electron-forge/cli/dist/electron-forge.js', 'make', '--platform=win32', `--arch=${targetArch}`]);
  console.log(`==> Windows build artifacts ready in out/make/`);
}
