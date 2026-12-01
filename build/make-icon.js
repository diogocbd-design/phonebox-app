// Gera build/icon.png (256x256) usado pelo instalador e pelo .exe
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const size = 256;
const px = Buffer.alloc(size * size * 4);
const cells = 3, gap = 14, m = 24, rad = 14;
const cell = (size - m * 2 - gap * (cells - 1)) / cells;
const colors = [[124, 92, 255], [56, 189, 248], [52, 211, 153], [251, 191, 36], [244, 114, 182], [124, 92, 255], [56, 189, 248], [52, 211, 153], [251, 146, 60]];

// fundo arredondado escuro
const bgR = 48;
function inRound(x, y, x0, y0, w, h, r) {
  const cx = Math.min(Math.max(x, x0 + r), x0 + w - r);
  const cy = Math.min(Math.max(y, y0 + r), y0 + h - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}
for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
  const i = (y * size + x) * 4;
  if (inRound(x + .5, y + .5, 0, 0, size, size, bgR)) { px[i] = 16; px[i + 1] = 19; px[i + 2] = 29; px[i + 3] = 255; }
  for (let cy = 0; cy < cells; cy++) for (let cx = 0; cx < cells; cx++) {
    const x0 = m + cx * (cell + gap), y0 = m + cy * (cell + gap);
    if (inRound(x + .5, y + .5, x0, y0, cell, cell, rad)) {
      const c = colors[cy * cells + cx]; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255;
    }
  }
}
const raw = Buffer.alloc((size * 4 + 1) * size);
for (let y = 0; y < size; y++) px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
const T = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; }
const crc = b => { let c = 0xffffffff; for (const v of b) c = T[(c ^ v) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
fs.writeFileSync(path.join(__dirname, 'icon.png'), png);
console.log('icon.png gerado');
