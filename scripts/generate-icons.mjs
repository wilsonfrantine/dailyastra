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

function blendRgbaOver(dst, dstIdx, r, g, b, a) {
  if (a <= 0) return;
  const srcA = Math.min(1, a);
  const dstA = dst[dstIdx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) {
    dst[dstIdx] = 0;
    dst[dstIdx + 1] = 0;
    dst[dstIdx + 2] = 0;
    dst[dstIdx + 3] = 0;
    return;
  }
  const srcR = r / 255;
  const srcG = g / 255;
  const srcB = b / 255;
  const dstR = dst[dstIdx] / 255;
  const dstG = dst[dstIdx + 1] / 255;
  const dstB = dst[dstIdx + 2] / 255;
  dst[dstIdx] = clampByte(((srcR * srcA + dstR * dstA * (1 - srcA)) / outA) * 255);
  dst[dstIdx + 1] = clampByte(((srcG * srcA + dstG * dstA * (1 - srcA)) / outA) * 255);
  dst[dstIdx + 2] = clampByte(((srcB * srcA + dstB * dstA * (1 - srcA)) / outA) * 255);
  dst[dstIdx + 3] = clampByte(outA * 255);
}

function pointInPolygon(px, py, vertices) {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i, i += 1) {
    const [xi, yi] = vertices[i];
    const [xj, yj] = vertices[j];
    const intersects =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const apx = px - ax;
  const apy = py - ay;
  const abLenSq = abx * abx + aby * aby;
  const t = abLenSq > 0 ? Math.max(0, Math.min(1, (apx * abx + apy * aby) / abLenSq)) : 0;
  return Math.hypot(px - (ax + t * abx), py - (ay + t * aby));
}

function signedDistanceToPolygon(px, py, vertices) {
  let minDist = Infinity;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i, i += 1) {
    const [ax, ay] = vertices[j];
    const [bx, by] = vertices[i];
    const d = distanceToSegment(px, py, ax, ay, bx, by);
    if (d < minDist) minDist = d;
  }
  return pointInPolygon(px, py, vertices) ? -minDist : minDist;
}

// Accurate distance from point (px, py) to axis-aligned ellipse with radii (a, b)
function distanceToEllipse(px, py, a, b) {
  const ax = Math.abs(px);
  const ay = Math.abs(py);
  // First-order gradient approximation refined with a few Newton steps on closest point
  let t = Math.atan2(a * ay, b * ax);
  for (let i = 0; i < 4; i += 1) {
    const ct = Math.cos(t);
    const st = Math.sin(t);
    const ex = a * ct;
    const ey = b * st;
    const rx = ex - ax;
    const ry = ey - ay;
    const fx = -a * st;
    const fy = b * ct;
    const f = rx * fx + ry * fy;
    const df = fx * fx + fy * fy + rx * (-a * ct) + ry * (-b * st);
    if (Math.abs(df) < 1e-9) break;
    t -= f / df;
    t = Math.max(0, Math.min(Math.PI / 2, t));
  }
  const cx = a * Math.cos(t);
  const cy = b * Math.sin(t);
  return Math.hypot(ax - cx, ay - cy);
}

// Circular, splash-aligned Windows/Tauri icon with transparent corners
function renderWindowsIconRgba(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const center = size / 2;

  // Map the splash SVG's 120x120 viewBox inside a circular badge
  const badgeRadius = size * 0.465;
  const scale = (size * 0.90) / 120;
  const aaWidth = Math.max(1.0, size * 0.004);
  const isSmall = size <= 48;

  // Exact -28 deg rotation (counter-clockwise in screen space, matching index.html)
  const angle = (28 * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  // Splash geometry in 120x120 units relative to (60, 60)
  const outerCircleR = 38 * scale;
  const outerCircleHalfStroke = Math.max(size <= 24 ? 0.5 : 0.65, 0.85 * scale);

  const ringRx = 46 * scale;
  const ringRy = 17 * scale;
  const ringHalfStroke = Math.max(isSmall ? 0.8 : 1.0, 1.45 * scale);

  const waist = isSmall ? 7.2 : 5.8;
  const starVertices = [
    [0, -32],
    [waist, -waist],
    [32, 0],
    [waist, waist],
    [0, 32],
    [-waist, waist],
    [-32, 0],
    [-waist, -waist],
  ].map(([vx, vy]) => [vx * scale, vy * scale]);

  const moonX = 35 * scale;
  const moonY = -20 * scale;
  const moonR = Math.max(isSmall ? 1.5 : 2.0, 4.2 * scale);

  const rimHalfStroke = Math.max(0.55, 0.75 * scale);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = x + 0.5 - center;
      const dy = y + 0.5 - center;
      const dist = Math.hypot(dx, dy);

      // Circular badge alpha mask (anti-aliased)
      const badgeCoverage = Math.max(
        0,
        Math.min(1, (badgeRadius + aaWidth * 0.5 - dist) / aaWidth),
      );
      if (badgeCoverage <= 0) continue;

      const idx = (y * size + x) * 4;

      // Obsidian background with subtle warm champagne glow centered slightly high (matches .app-splash)
      const auraDist = Math.hypot(dx, dy + size * 0.04);
      const normDist = Math.min(1, auraDist / (badgeRadius * 1.1));
      const warmMix = Math.pow(1 - normDist, 2.2);

      // #09090b base tinted toward rgba(217, 185, 124, 0.16) at center
      const bgR = 9 + warmMix * 33;
      const bgG = 9 + warmMix * 28;
      const bgB = 11 + warmMix * 16;

      blendRgbaOver(pixels, idx, bgR, bgG, bgB, badgeCoverage);

      // Inner soft radial aura behind the star (matches .splash-aura)
      const starAura = Math.max(0, 1 - dist / (badgeRadius * 0.72));
      if (starAura > 0) {
        blendRgbaOver(
          pixels,
          idx,
          217,
          185,
          124,
          starAura * starAura * 0.22 * badgeCoverage,
        );
      }

      // Outer faint champagne orbital circle
      const outerDelta = Math.abs(dist - outerCircleR);
      const outerAlpha = Math.max(
        0,
        Math.min(1, (outerCircleHalfStroke + aaWidth * 0.5 - outerDelta) / aaWidth),
      );
      if (outerAlpha > 0) {
        blendRgbaOver(pixels, idx, 217, 185, 124, outerAlpha * 0.36 * badgeCoverage);
      }

      // Tilted elliptical orbit (-28°): #d9b97c -> #f4f1ea gradient
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      const ellDist = distanceToEllipse(lx, ly, ringRx, ringRy);
      const ringAlpha = Math.max(
        0,
        Math.min(1, (ringHalfStroke + aaWidth * 0.5 - ellDist) / aaWidth),
      );
      if (ringAlpha > 0) {
        // Gradient along bottom-left to top-right
        const t = Math.max(0, Math.min(1, (dx / (ringRx * 1.6) - dy / (ringRx * 2.2) + 1) * 0.5));
        const r = 217 * (1 - t) + 244 * t;
        const g = 185 * (1 - t) + 241 * t;
        const b = 124 * (1 - t) + 234 * t;
        const gradOpacity = 0.58 + 0.40 * t;
        blendRgbaOver(pixels, idx, r, g, b, ringAlpha * gradOpacity * badgeCoverage);
      }

      // Four-point star (exact splash polygon in warm ivory #f4f1ea)
      const starSd = signedDistanceToPolygon(dx, dy, starVertices);
      const starAlpha = Math.max(0, Math.min(1, (aaWidth * 0.5 - starSd) / aaWidth));
      if (starAlpha > 0) {
        blendRgbaOver(pixels, idx, 244, 241, 234, starAlpha * badgeCoverage);
      }

      // Moon dot (#d9b97c) with subtle soft halo
      const moonDist = Math.hypot(dx - moonX, dy - moonY);
      const moonGlow = Math.max(0, 1 - moonDist / (moonR * 2.4));
      if (moonGlow > 0) {
        blendRgbaOver(
          pixels,
          idx,
          217,
          185,
          124,
          moonGlow * moonGlow * 0.35 * badgeCoverage,
        );
      }
      const moonAlpha = Math.max(
        0,
        Math.min(1, (moonR + aaWidth * 0.5 - moonDist) / aaWidth),
      );
      if (moonAlpha > 0) {
        blendRgbaOver(pixels, idx, 217, 185, 124, moonAlpha * badgeCoverage);
      }

      // Delicate warm-gold hairline rim around the circular badge
      const rimDist = Math.abs(dist - (badgeRadius - rimHalfStroke));
      const rimAlpha = Math.max(
        0,
        Math.min(1, (rimHalfStroke + aaWidth * 0.5 - rimDist) / aaWidth),
      );
      if (rimAlpha > 0) {
        blendRgbaOver(pixels, idx, 217, 185, 124, rimAlpha * 0.34 * badgeCoverage);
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
      const rgba = renderWindowsIconRgba(size);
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
