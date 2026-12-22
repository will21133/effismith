// Draws the 1024×1024 app icon (PNG) without any graphics library:
// a dark green rounded square with units below a frontier.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const N = 1024, SS = 3;
const px = new Uint8Array(N * N * 4);
const inRound = (x, y, x0, y0, x1, y1, r) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r), cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
// The frontier, units on it (yellow) and below it (pale)
const seg = (x, y, x0, y0, x1, y1) => {
  const dx = x1 - x0, dy = y1 - y0;
  const t = Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - x0 - t * dx, y - y0 - t * dy);
};
const curve = Array.from({ length: 25 }, (_, i) => { const t = i / 24; const u = 1 - t; return [u * u * 262 + 2 * u * t * 310 + t * t * 790, u * u * 780 + 2 * u * t * 330 + t * t * 278]; });
const on = [[300, 588], [472, 392]];
const below = [[528, 648], [690, 512], [726, 734]];
for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    let bg = 0, cream = 0, yellow = 0, pale = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const X = x + (sx + 0.5) / SS, Y = y + (sy + 0.5) / SS;
      if (!inRound(X, Y, 100, 100, 924, 924, 190)) continue;
      bg++;
      if (on.some((d) => Math.hypot(X - d[0], Y - d[1]) < 66)) yellow++;
      else if (below.some((d) => Math.hypot(X - d[0], Y - d[1]) < 52)) pale++;
      else if (curve.some((p, i) => i && seg(X, Y, ...curve[i - 1], ...p) < 24)) cream++;
    }
    const k = SS * SS, a = bg / k;
    const fc = bg ? cream / bg : 0, fy = bg ? yellow / bg : 0, fp = bg ? pale / bg : 0;
    const t = y / N;
    // Background: dark green, slightly lighter at the top
    const r0 = 22 + (11 - 22) * t, g0 = 114 + (78 - 114) * t, b0 = 106 + (73 - 106) * t;
    const i = (y * N + x) * 4;
    px[i] = Math.round(r0 * (1 - fc - fy - fp) + 231 * fc + 243 * fy + 169 * fp);
    px[i + 1] = Math.round(g0 * (1 - fc - fy - fp) + 244 * fc + 196 * fy + 211 * fp);
    px[i + 2] = Math.round(b0 * (1 - fc - fy - fp) + 242 * fc + 79 * fy + 206 * fp);
    px[i + 3] = Math.round(a * 255);
  }
}
const crc = (buf) => { let c, tb = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tb[n] = c >>> 0; } let r = 0xffffffff; for (const b of buf) r = tb[(r ^ b) & 0xff] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const raw = Buffer.alloc(N * (N * 4 + 1));
for (let y = 0; y < N; y++) { raw[y * (N * 4 + 1)] = 0; Buffer.from(px.buffer, y * N * 4, N * 4).copy(raw, y * (N * 4 + 1) + 1); }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
writeFileSync(process.argv[2] ?? 'icon.png', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
