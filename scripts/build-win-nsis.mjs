import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = process.env.RELEASE_VERSION || pkg.version;

function toFourPartVersion(semver) {
  const clean = String(semver).replace(/^v/, '').split('-')[0].split('+')[0];
  const parts = clean.split('.').map((n) => {
    const parsed = Number.parseInt(n, 10);
    return Number.isFinite(parsed) && parsed >= 0 && parsed <= 65535 ? parsed : 0;
  });
  while (parts.length < 4) parts.push(0);
  return parts.slice(0, 4).join('.');
}

function findMakensis() {
  const checker = process.platform === 'win32' ? 'where' : 'which';
  const found = spawnSync(checker, ['makensis'], { encoding: 'utf8' });
  if (found.status === 0 && found.stdout?.trim()) {
    return found.stdout.trim().split(/\r?\n/)[0];
  }
  const winDefaults = [
    'C:\\Program Files (x86)\\NSIS\\makensis.exe',
    'C:\\Program Files\\NSIS\\makensis.exe',
  ];
  for (const candidate of winDefaults) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

const args = process.argv.slice(2);
const archArg = args.find((a) => a.startsWith('--arch='))?.split('=')[1] || 'x64';
const stageDir = path.resolve(
  ROOT,
  args.find((a) => a.startsWith('--stage-dir='))?.split('=')[1] || `out/Gallery-win32-${archArg}`
);
const outDir = path.resolve(
  ROOT,
  args.find((a) => a.startsWith('--out-dir='))?.split('=')[1] || 'out/release'
);
const iconFile = path.resolve(ROOT, 'resources', 'gallery.ico');
const installerScript = path.resolve(ROOT, 'packaging', 'windows', 'installer.nsi');
const portableScript = path.resolve(ROOT, 'packaging', 'windows', 'portable.nsi');

if (!fs.existsSync(stageDir)) {
  console.error(`ERROR: Packaged Windows directory not found: ${stageDir}`);
  console.error(`Run: node node_modules/@electron-forge/cli/dist/electron-forge.js package --platform=win32 --arch=${archArg}`);
  process.exit(1);
}
if (!fs.existsSync(iconFile)) {
  console.error(`ERROR: Missing Windows icon: ${iconFile}`);
  process.exit(1);
}

const makensis = findMakensis();
if (!makensis) {
  console.error('ERROR: NSIS compiler (makensis) not found.');
  console.error('On Windows, install NSIS with: choco install nsis -y');
  console.error('On Ubuntu/Debian, install with: sudo apt-get install nsis');
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });
const viVersion = toFourPartVersion(version);
const installerOut = path.join(outDir, `Gallery-${version}-Setup.exe`);
const portableOut = path.join(outDir, `Gallery-${version}-Portable.exe`);

function compileNsis(label, scriptPath, outFile) {
  console.log(`==> Building ${label}: ${outFile}`);
  const defineArgs = [
    '-V3',
    `-DAPP_VERSION=${version}`,
    `-DAPP_VI_VERSION=${viVersion}`,
    `-DSTAGE_DIR=${stageDir}`,
    `-DOUT_FILE=${outFile}`,
    `-DICON_FILE=${iconFile}`,
    scriptPath,
  ];
  const res = spawnSync(makensis, defineArgs, {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (res.error) {
    throw res.error;
  }
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
  const stat = fs.statSync(outFile);
  if (stat.size <= 0) {
    console.error(`ERROR: Generated artifact is empty: ${outFile}`);
    process.exit(1);
  }
  console.log(`    OK (${(stat.size / (1024 * 1024)).toFixed(2)} MB)`);
}

compileNsis('Windows NSIS installer', installerScript, installerOut);
compileNsis('Windows portable executable', portableScript, portableOut);

console.log('==> Windows NSIS artifacts ready in:', outDir);
