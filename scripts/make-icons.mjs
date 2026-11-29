// Generates simple PNG icons with no dependencies (raw PNG encoder via zlib).
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const BG = [0x0e, 0x11, 0x16], OR = [0xff, 0x8a, 0x3d], CARD = [0x17, 0x1b, 0x22];
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pad) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  const c = size / 2, s = size / 512 * (1 - pad);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const dx = (x - c) / s, dy = (y - c) / s; // in 512-space around center
      const r = Math.hypot(dx, dy);
      let col = BG;
      if (r < 200) col = CARD;
      if (r > 168 && r < 200) col = OR; // ring
      // three ascending bars (progress)
      const bars = [[-90, -40, 60], [-25, 25, 0], [40, 90, -60]];
      for (const [x0, x1, top] of bars) if (dx >= x0 && dx <= x1 && dy <= 90 && dy >= top) col = OR;
      const i = y * (size * 3 + 1) + 1 + x * 3;
      raw[i] = col[0]; raw[i + 1] = col[1]; raw[i + 2] = col[2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', png(192, 0));
writeFileSync('public/icons/icon-512.png', png(512, 0));
writeFileSync('public/icons/icon-512-maskable.png', png(512, 0.2));
writeFileSync('public/icons/apple-touch-icon.png', png(180, 0.08));
console.log('icons written');
