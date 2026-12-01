// Generates the PWA / Home Screen icons as PNGs with no dependencies.
// iOS ignores SVG apple-touch-icons, so these must be real PNGs.
// Usage: pnpm icons
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'client', 'public', 'icons');

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/** Signed distance to a rounded rectangle centred at (cx, cy). */
function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/**
 * A 3x3 deck of keys: one red (program tally), one green (preview tally).
 * `inset` shrinks the artwork for maskable icons (Android safe zone).
 */
function draw(size, { bg = '#0a0a0b', rounded = false, inset = 0.14 } = {}) {
  const img = Buffer.alloc(size * size * 4);
  const BG = hex(bg);
  const KEY = hex('#2a2a2e');
  const RED = hex('#ef4444');
  const GREEN = hex('#22c55e');
  const colors = [KEY, KEY, RED, KEY, GREEN, KEY, KEY, KEY, KEY];

  const pad = size * inset;
  const area = size - pad * 2;
  const gap = area * 0.07;
  const key = (area - gap * 2) / 3;
  const keyR = key * 0.22;
  const outerR = rounded ? size * 0.22 : 0;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      let [r, g, b] = BG;
      let a = 255;
      if (rounded) {
        const d = sdRoundRect(px, py, size / 2, size / 2, size / 2, size / 2, outerR);
        a = Math.round(255 * Math.min(1, Math.max(0, 0.5 - d)));
      }
      for (let i = 0; i < 9; i++) {
        const cx = pad + (i % 3) * (key + gap) + key / 2;
        const cy = pad + Math.floor(i / 3) * (key + gap) + key / 2;
        const d = sdRoundRect(px, py, cx, cy, key / 2, key / 2, keyR);
        const cover = Math.min(1, Math.max(0, 0.5 - d));
        if (cover > 0) {
          const c = colors[i];
          r = r + (c[0] - r) * cover;
          g = g + (c[1] - g) * cover;
          b = b + (c[2] - b) * cover;
        }
      }
      const o = (y * size + x) * 4;
      img[o] = Math.round(r);
      img[o + 1] = Math.round(g);
      img[o + 2] = Math.round(b);
      img[o + 3] = a;
    }
  }
  return png(size, img);
}

mkdirSync(OUT, { recursive: true });
const files = {
  'icon-192.png': draw(192),
  'icon-512.png': draw(512),
  'icon-512-maskable.png': draw(512, { inset: 0.24 }),
  // iOS applies its own corner mask; keep it opaque and square.
  'apple-touch-icon.png': draw(180),
  'favicon.png': draw(64, { rounded: true, inset: 0.12 }),
};
for (const [name, data] of Object.entries(files)) {
  writeFileSync(join(OUT, name), data);
  console.log(`wrote ${name} (${data.length} bytes)`);
}
