// node brand/tug/make-icons.mjs: draws the Tug mark (a T made of the rope: mint and periwinkle halves, white centre flag) on a near-black tile as PNGs for the
// site, with no dependencies. The mark is only rounded rectangles, so they are rasterised here directly, 4x4
// supersampled, and written out with Node's own zlib.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const BG = [0x0b, 0x0b, 0x0e], L = [0x86, 0xe8, 0xad], R = [0xaa, 0xb2, 0xff], W = [0xf4, 0xf4, 0xf6];
// Geometry on a 64-unit square, the same as mark.svg.
const TILE = { x: 0, y: 0, w: 64, h: 64, r: 16 };
// Later shapes are drawn over earlier ones: the flag sits on top of the rope.
const BARS = [{ x: 27.5, y: 22, w: 9, h: 27, r: 4.5, c: W }, { x: 11, y: 17, w: 20, h: 9, r: 4.5, c: L }, { x: 33, y: 17, w: 20, h: 9, r: 4.5, c: R }];

const inside = (px, py, b) => {
  const dx = Math.max(b.x + b.r - px, 0, px - (b.x + b.w - b.r)), dy = Math.max(b.y + b.r - py, 0, py - (b.y + b.h - b.r));
  return px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h && dx * dx + dy * dy <= b.r * b.r;
};

function draw(size) {
  const S = 4, raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const px = ((x + (sx + 0.5) / S) / size) * 64, py = ((y + (sy + 0.5) / S) / size) * 64;
        if (!inside(px, py, TILE)) continue;
        const c = BARS.find((bar) => inside(px, py, bar))?.c ?? BG;
        r += c[0]; g += c[1]; b += c[2]; a += 1;
      }
      const o = row + 1 + x * 4;
      if (a) { raw[o] = Math.round(r / a); raw[o + 1] = Math.round(g / a); raw[o + 2] = Math.round(b / a); }
      raw[o + 3] = Math.round((a / (S * S)) * 255);
    }
  }
  return raw;
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const v of buf) c = CRC[(c ^ v) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, 'ascii');
  const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
};
function png(size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(draw(size), { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const out = [[join(here, '../../web/public'), [32, 180, 512]], [here, [512, 1024]]];
for (const [dir, sizes] of out) {
  mkdirSync(dir, { recursive: true });
  for (const s of sizes) { writeFileSync(join(dir, `icon-${s}.png`), png(s)); console.log(`${dir}/icon-${s}.png`); }
}
