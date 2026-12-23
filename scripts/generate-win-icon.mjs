import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

const ROOT = process.cwd();
const SOURCE_PNG = path.join(ROOT, 'snap', 'gui', 'gallery.png');
const OUT_ICO = path.join(ROOT, 'resources', 'gallery.ico');
const SIZES = [16, 32, 48, 64, 256];

/**
 * Packs PNG buffers into a standard multi-size Windows ICO file (PNG-in-ICO format,
 * supported natively by Windows Vista/7/10/11, Electron, and Squirrel.Windows).
 */
export function buildIcoBuffer(entries) {
  const count = entries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // image type: 1 = icon
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let offset = 6 + count * 16;

  for (const { size, data } of entries) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0); // width (0 means 256)
    entry.writeUInt8(size >= 256 ? 0 : size, 1); // height (0 means 256)
    entry.writeUInt8(0, 2); // color palette count
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(data.length, 8); // image data length
    entry.writeUInt32LE(offset, 12); // image data offset
    dirEntries.push(entry);
    offset += data.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.data)]);
}

async function main() {
  if (!fs.existsSync(SOURCE_PNG)) {
    console.error(`Source PNG not found: ${SOURCE_PNG}`);
    process.exit(1);
  }

  const entries = await Promise.all(
    SIZES.map(async (size) => {
      const data = await sharp(SOURCE_PNG)
        .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer();
      return { size, data };
    })
  );

  const icoBuffer = buildIcoBuffer(entries);
  fs.mkdirSync(path.dirname(OUT_ICO), { recursive: true });
  fs.writeFileSync(OUT_ICO, icoBuffer);
  console.log(`Generated Windows icon: ${path.relative(ROOT, OUT_ICO)} (${icoBuffer.length} bytes, sizes: ${SIZES.join(', ')})`);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('generate-win-icon.mjs')) {
  main().catch((err) => {
    console.error('Failed to generate Windows icon:', err);
    process.exit(1);
  });
}
