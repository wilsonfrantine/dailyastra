import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = path.resolve(SCRIPT_DIR, '..', 'public', 'icons');
const TAURI_ICONS_DIR = path.resolve(SCRIPT_DIR, '..', 'src-tauri', 'icons');

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    c = crcTable[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function createChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const lenBuffer = Buffer.alloc(4);
  lenBuffer.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuffer, data]);
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuffer, typeBuffer, data, crcBuffer]);
}

function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function blendPixel(pixels, width, x, y, r, g, b, a) {
  if (a <= 0) return;
  const idx = (y * width + x) * 4;
  const srcA = Math.min(1, a);
  const invA = 1 - srcA;
  pixels[idx] = clampByte(r * srcA + pixels[idx] * invA);
  pixels[idx + 1] = clampByte(g * srcA + pixels[idx + 1] * invA);
  pixels[idx + 2] = clampByte(b * srcA + pixels[idx + 2] * invA);
  pixels[idx + 3] = 255;
}

function renderIconRgba(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const cos = Math.cos((28 * Math.PI) / 180);
  const sin = Math.sin((28 * Math.PI) / 180);
  const ringRx = size * 0.33;
  const ringRy = size * 0.135;
  const ringStroke = Math.max(2, size * 0.032);
  const outerCircleR = size * 0.285;
  const starR = size * 0.27;
  const dotX = size * 0.754;
  const dotY = size * 0.355;
  const dotR = size * 0.036;

  const stars = [
    [0.28, 0.28, 0.014, 0.8],
    [0.76, 0.70, 0.015, 0.75],
    [0.22, 0.72, 0.011, 0.65],
    [0.64, 0.20, 0.010, 0.6],
  ];

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);
      const normDist = Math.min(1, dist / (size * 0.68));

      // Background radial gradient: #172554 -> #070b14
      const bgR = 23 * (1 - normDist) + 7 * normDist;
      const bgG = 37 * (1 - normDist) + 11 * normDist;
      const bgB = 84 * (1 - normDist) + 20 * normDist;

      const idx = (y * size + x) * 4;
      pixels[idx] = clampByte(bgR);
      pixels[idx + 1] = clampByte(bgG);
      pixels[idx + 2] = clampByte(bgB);
      pixels[idx + 3] = 255;

      // Ambient central glow
      const glowFactor = Math.max(0, 1 - dist / (size * 0.34));
      if (glowFactor > 0) {
        blendPixel(pixels, size, x, y, 56, 189, 248, glowFactor * glowFactor * 0.38);
      }

      // Faint outer orbital circle
      const circleDelta = Math.abs(dist - outerCircleR);
      const circleStroke = Math.max(1.5, size * 0.02);
      if (circleDelta < circleStroke) {
        const alpha = (1 - circleDelta / circleStroke) * 0.26;
        blendPixel(pixels, size, x, y, 129, 140, 248, alpha);
      }

      // Small background stars
      for (const [sx, sy, sr, sa] of stars) {
        const sd = Math.hypot(x - size * sx, y - size * sy);
        const radius = size * sr;
        if (sd < radius) {
          const alpha = Math.min(1, (radius - sd) / Math.max(1, radius * 0.6)) * sa;
          blendPixel(pixels, size, x, y, 199, 210, 254, alpha);
        }
      }

      // Tilted cyan-indigo orbital ring
      const rx = dx * cos + dy * sin;
      const ry = -dx * sin + dy * cos;
      const ellipseVal = Math.hypot(rx / ringRx, ry / ringRy);
      const approxDist = Math.abs(ellipseVal - 1) * ((ringRx + ringRy) / 2);
      if (approxDist < ringStroke) {
        const t = Math.max(0, Math.min(1, (x / size + y / size) * 0.5));
        const r = 56 * (1 - t) + 129 * t;
        const g = 189 * (1 - t) + 140 * t;
        const b = 248;
        const alpha = Math.min(1, (ringStroke - approxDist) / (ringStroke * 0.45));
        blendPixel(pixels, size, x, y, r, g, b, alpha);
      }

      // Four-point star using diamond-concave metric
      const adx = Math.abs(dx) / starR;
      const ady = Math.abs(dy) / starR;
      const starMetric = Math.pow(adx, 0.56) + Math.pow(ady, 0.56);
      if (starMetric < 1.04) {
        const alpha = Math.min(1, (1.04 - starMetric) / 0.14);
        blendPixel(pixels, size, x, y, 248, 250, 252, alpha);
      }

      // Orbiting planet dot
      const dotDist = Math.hypot(x - dotX, y - dotY);
      if (dotDist < dotR + 1.5) {
        const alpha = Math.min(1, (dotR + 1.5 - dotDist) / 2);
        blendPixel(pixels, size, x, y, 56, 189, 248, alpha);
      }
    }
  }

  return pixels;
}

function encodePng(width, height, rgbaPixels) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter type None
    rgbaPixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    signature,
    createChunk('IHDR', ihdr),
    createChunk('IDAT', compressed),
    createChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeIco(pngFrames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // image type: 1 = icon
  header.writeUInt16LE(pngFrames.length, 4); // image count

  const dirEntries = [];
  let offset = 6 + pngFrames.length * 16;

  for (const frame of pngFrames) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(frame.size >= 256 ? 0 : frame.size, 0); // width (0 = 256)
    entry.writeUInt8(frame.size >= 256 ? 0 : frame.size, 1); // height (0 = 256)
    entry.writeUInt8(0, 2); // color palette
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(frame.data.length, 8); // image data size
    entry.writeUInt32LE(offset, 12); // image data offset
    dirEntries.push(entry);
    offset += frame.data.length;
  }

  return Buffer.concat([
    header,
    ...dirEntries,
    ...pngFrames.map((f) => f.data),
  ]);
}

function generateIcons() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.mkdirSync(TAURI_ICONS_DIR, { recursive: true });

  const cache = new Map();
  const getPng = (size) => {
    if (!cache.has(size)) {
      const rgba = renderIconRgba(size);
      cache.set(size, encodePng(size, size, rgba));
    }
    return cache.get(size);
  };

  const pwaTargets = [
    { file: 'icon-192.png', size: 192 },
    { file: 'icon-512.png', size: 512 },
    { file: 'apple-touch-icon.png', size: 180 },
  ];

  for (const target of pwaTargets) {
    const png = getPng(target.size);
    const outPath = path.join(OUTPUT_DIR, target.file);
    fs.writeFileSync(outPath, png);
    console.log(`Generated ${outPath} (${png.length} bytes)`);
  }

  const tauriTargets = [
    { file: '32x32.png', size: 32 },
    { file: '128x128.png', size: 128 },
    { file: '128x128@2x.png', size: 256 },
    { file: 'icon.png', size: 512 },
  ];

  for (const target of tauriTargets) {
    const png = getPng(target.size);
    const outPath = path.join(TAURI_ICONS_DIR, target.file);
    fs.writeFileSync(outPath, png);
    console.log(`Generated ${outPath} (${png.length} bytes)`);
  }

  const icoFrames = [16, 32, 48, 256].map((size) => ({
    size,
    data: getPng(size),
  }));
  const ico = encodeIco(icoFrames);
  const icoPath = path.join(TAURI_ICONS_DIR, 'icon.ico');
  fs.writeFileSync(icoPath, ico);
  console.log(`Generated ${icoPath} (${ico.length} bytes)`);
}

generateIcons();
