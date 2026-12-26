import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// Precomputed CRC32 table for fallback PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function roundedRectSignedDistance(
  px: number,
  py: number,
  cx: number,
  cy: number,
  hx: number,
  hy: number,
  radius: number
): number {
  const qx = Math.abs(px - cx) - (hx - radius);
  const qy = Math.abs(py - cy) - (hy - radius);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - radius;
}

const PNG_MAGIC_HEX = '89504e470d0a1a0a';

function resolveIconFile(filename: string): Buffer | null {
  const candidates = [
    path.resolve(process.cwd(), 'public', 'icons', filename),
    path.resolve(process.cwd(), 'dist', 'icons', filename),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        const buf = fs.readFileSync(filePath);
        if (buf.length > 32) return buf;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function pickBundledPngFilename(size: number): string {
  if (size <= 32) return 'icon-32.png';
  if (size <= 48) return 'icon-48.png';
  if (size <= 64) return 'icon-64.png';
  if (size <= 192) return 'icon-192.png';
  if (size <= 256) return 'icon-256.png';
  return 'icon-512.png';
}

function generateFallbackPng(size: number): Buffer {
  const s = Math.max(16, Math.min(512, Math.round(size)));
  const raw = Buffer.alloc((s * 4 + 1) * s);

  const half = s / 2;
  const tileHalf = s * 0.455;
  const tileRadius = s * 0.21;

  for (let y = 0; y < s; y++) {
    const rowStart = y * (s * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < s; x++) {
      const px = x + 0.5;
      const py = y + 0.5;

      const tileDist = roundedRectSignedDistance(px, py, half, half, tileHalf, tileHalf, tileRadius);
      const tileAlpha = Math.max(0, Math.min(1, 0.5 - tileDist));
      if (tileAlpha <= 0) continue;

      const t = Math.max(0, Math.min(1, (x + y) / (2 * s)));
      let r = Math.round(14 * (1 - t) + 0 * t);
      let g = Math.round(165 * (1 - t) + 119 * t);
      let b = Math.round(233 * (1 - t) + 182 * t);

      const bar1 = roundedRectSignedDistance(px, py, s * 0.5, s * 0.38, s * 0.24, s * 0.068, s * 0.045);
      const bar2 = roundedRectSignedDistance(px, py, s * 0.435, s * 0.59, s * 0.175, s * 0.068, s * 0.045);
      const dot = Math.hypot(px - s * 0.69, py - s * 0.59) - s * 0.068;

      const glyphDist = Math.min(bar1, bar2, dot);
      const glyphAlpha = Math.max(0, Math.min(1, 0.5 - glyphDist));
      if (glyphAlpha > 0) {
        r = Math.round(r * (1 - glyphAlpha) + 255 * glyphAlpha);
        g = Math.round(g * (1 - glyphAlpha) + 255 * glyphAlpha);
        b = Math.round(b * (1 - glyphAlpha) + 255 * glyphAlpha);
      }

      const idx = rowStart + 1 + x * 4;
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = Math.round(tileAlpha * 255);
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(s, 0);
  ihdr.writeUInt32BE(s, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Returns the custom RelayNAS application icon PNG at the closest available bundled resolution
 * (falling back to a procedural PNG only if public/icons is missing).
 */
export function generateRelayNasIconPng(size: number): Buffer {
  const s = Math.max(16, Math.min(512, Math.round(size)));
  const diskBuf = resolveIconFile(pickBundledPngFilename(s));
  if (diskBuf && diskBuf.subarray(0, 8).toString('hex') === PNG_MAGIC_HEX) {
    return diskBuf;
  }
  return generateFallbackPng(s);
}

/**
 * Returns the multi-resolution Windows .ICO binary (32x32, 48x48, 256x256)
 * sourced from the custom application icon, or builds a standards-compliant ICO wrapper
 * around the 48x48 and 256x256 PNGs.
 */
export function generateRelayNasIco(): Buffer {
  const diskIco = resolveIconFile('favicon.ico');
  if (
    diskIco &&
    diskIco.length > 64 &&
    diskIco.readUInt16LE(0) === 0 &&
    diskIco.readUInt16LE(2) === 1 &&
    diskIco.readUInt16LE(4) >= 1
  ) {
    return diskIco;
  }

  const sizes = [48, 256];
  const images = sizes.map((size) => ({
    size,
    png: generateRelayNasIconPng(size),
  }));

  const headerSize = 6;
  const entrySize = 16;
  let offset = headerSize + entrySize * images.length;

  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  const entries: Buffer[] = [];
  for (const img of images) {
    const entry = Buffer.alloc(entrySize);
    entry[0] = img.size >= 256 ? 0 : img.size;
    entry[1] = img.size >= 256 ? 0 : img.size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(img.png.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += img.png.length;
    entries.push(entry);
  }

  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)]);
}

function buildEmbeddedIconSvg(): string {
  const png256 = generateRelayNasIconPng(256);
  const b64 = png256.toString('base64');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <clipPath id="rn-clip">
      <rect x="0" y="0" width="256" height="256" rx="44" />
    </clipPath>
  </defs>
  <image href="data:image/png;base64,${b64}" width="256" height="256" preserveAspectRatio="xMidYMid slice" clip-path="url(#rn-clip)" />
</svg>
`;
}

export const RELAYNAS_ICON_SVG = buildEmbeddedIconSvg();
