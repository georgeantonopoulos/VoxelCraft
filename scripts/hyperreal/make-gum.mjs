// The river gum's two pictures, drawn (no scan, no outside art): its sheet of hanging leaves and
// its smooth bark that peels in patches. After photos of a stream among gum trees.
//   node scripts/hyperreal/make-gum.mjs   (needs Chrome and cwebp)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const page = await (await chromium.launch({ channel: 'chrome' })).newPage();
const made = await page.evaluate(() => {
  let a = 77;
  const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const rr = (lo, hi) => lo + (hi - lo) * rnd();
  const N = 1024, canvas = () => Object.assign(document.createElement('canvas'), { width: N, height: N });

  // --- Leaves: four sprays, each from its cut twig at the foot upward (in the tree that is down) ---
  const sheet = canvas(), g = sheet.getContext('2d');
  const leaf = (x, y, dir, len, wide, bend) => {
    const pts = (side) => Array.from({ length: 15 }, (_, i) => {
      const t = i / 14, d = dir + bend * t, along = len * t, w = side * wide * Math.sin(Math.PI * Math.pow(t, 0.72)) * (1 - 0.25 * t);
      return [x + Math.cos(dir + bend * t * 0.5) * along - Math.sin(d) * w, y + Math.sin(dir + bend * t * 0.5) * along + Math.cos(d) * w];
    });
    const l = pts(1), r = pts(-1).reverse(), mid = pts(0), hue = rnd() < 0.035 ? rr(28, 48) : rr(104, 146), dry = hue < 60, light = rr(25, 38);
    const paint = (line, colour) => { g.beginPath(); line.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.closePath(); g.fillStyle = colour; g.fill(); };
    paint([...l, ...r], `hsl(${hue} ${dry ? 34 : rr(12, 21)}% ${light}%)`);
    paint([...l, ...mid.slice().reverse()], `hsl(${hue} ${dry ? 32 : 14}% ${light + 5}%)`);
    g.beginPath(); mid.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
    g.strokeStyle = `hsl(80 20% ${light + 17}%)`; g.lineWidth = 1.5; g.stroke();
  };
  for (let q = 0; q < 4; q++) {
    const ox = (q % 2) * 512, oy = (q >> 1) * 512;
    g.save(); g.beginPath(); g.rect(ox + 6, oy + 6, 500, 500); g.clip();
    const twig = (x, y, dir, len, w, depth) => {
      const n = Math.round(len / 15), bend = rr(-0.5, 0.5) / n;
      for (let i = 0; i < n; i++) {
        const nx = x + Math.cos(dir) * 15, ny = y + Math.sin(dir) * 15;
        g.strokeStyle = `hsl(${rr(14, 26)} 30% ${rr(24, 34)}%)`; g.lineWidth = w * (1 - 0.6 * (i / n)); g.lineCap = 'round';
        g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
        x = nx; y = ny; dir += bend + rr(-0.05, 0.05);
        const side = i % 2 ? 1 : -1;
        if (depth === 0 && i > 2 && i % 4 === 0) twig(x, y, dir + side * rr(0.35, 0.75), rr(110, 190), w * 0.6, 1);
        if (depth || i > 6) if (rnd() < 0.86) leaf(x, y, dir + side * rr(0.15, 0.8), Math.min(rr(85, 150), Math.max(48, y - oy - 16)), rr(6.5, 10.5), -side * rr(0.1, 0.8));
      }
      leaf(x, y, dir, 80, 8, rr(-0.4, 0.4));
    };
    twig(ox + 256, oy + 505, -Math.PI / 2 + rr(-0.1, 0.1), 300, 8, 0);
    g.restore();
  }

  // --- Bark: wraps both ways ---
  const table = Array.from({ length: 65536 }, rnd);
  const value = (x, y, px, py, s) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, e = (t) => t * t * (3 - 2 * t);
    const at = (i, j) => table[((((i % px) + px) % px) * 131 + (((j % py) + py) % py) * 7919 + s * 1031) & 65535];
    const top = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * e(fx), low = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * e(fx);
    return top + (low - top) * e(fy);
  };
  const fbm = (u, v, fx, fy, s) => { let sum = 0, amp = 0.5; for (let o = 0; o < 5; o++) { sum += amp * value(u * fx, v * fy, fx, fy, s + o); fx *= 2; fy *= 2; amp *= 0.5; } return sum / 0.97; };
  const step = (lo, hi, t) => { t = Math.min(1, Math.max(0, (t - lo) / (hi - lo))); return t * t * (3 - 2 * t); };
  const high = new Float32Array(N * N), rgb = new Float32Array(N * N * 3), rough = new Float32Array(N * N);
  // Fresh cream under old grey, with fawn, pink and olive between: each older coat lies on the one before.
  const coats = [[204, 190, 160], [186, 158, 134], [160, 150, 126], [142, 132, 118], [112, 100, 88]];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = y * N + x;
    let c = coats[0].slice(), h = 0;
    for (let k = 1; k < coats.length; k++) {
      const edge = [0, 0.50, 0.54, 0.59, 0.665][k], f = fbm(u, v, 4, 2, k * 17) + 0.05 * (fbm(u, v, 24, 10, k * 23) - 0.5);
      const on = step(edge, edge + 0.008, f), rim = on * (1 - step(edge + 0.008, edge + 0.03, f));
      for (let n = 0; n < 3; n++) c[n] += (coats[k][n] * (1 - 0.16 * rim) - c[n]) * on;
      h += on * 0.5 + rim * 0.35;
    }
    const grain = fbm(u, v, 40, 9, 5) - 0.5, speck = step(0.7, 0.78, fbm(u, v, 60, 60, 9)), wash = 0.86 + 0.28 * fbm(u, v, 3, 3, 71);
    for (let n = 0; n < 3; n++) rgb[i * 3 + n] = Math.max(0, Math.min(255, c[n] * wash * (1 + 0.24 * grain) * (1 - 0.2 * speck)));
    high[i] = h + grain * 0.5 - speck * 0.12; rough[i] = 0.62 + 0.1 * h + 0.1 * grain;
  }
  const draw = (at) => { const c = canvas(), ctx = c.getContext('2d'), img = ctx.createImageData(N, N); for (let i = 0; i < N * N; i++) { const p = at(i % N, (i / N) | 0, i); img.data.set([p[0], p[1], p[2], 255], i * 4); } ctx.putImageData(img, 0, 0); return c.toDataURL(); };
  const H = (x, y) => high[((y + N) % N) * N + ((x + N) % N)];
  return {
    'leaves/gum': sheet.toDataURL(),
    'bark/gum-color': draw((x, y, i) => rgb.subarray(i * 3, i * 3 + 3)),
    'bark/gum-surface': draw((x, y, i) => { const dx = (H(x - 1, y) - H(x + 1, y)) * 1.1, dy = (H(x, y + 1) - H(x, y - 1)) * 1.1, l = Math.hypot(dx, dy, 1); return [(dx / l * 0.5 + 0.5) * 255, (dy / l * 0.5 + 0.5) * 255, rough[i] * 255]; }),
  };
});
await page.context().browser().close();
const dir = mkdtempSync(path.join(tmpdir(), 'gum-'));
for (const [name, url] of Object.entries(made)) {
  const png = path.join(dir, name.replace('/', '-') + '.png');
  writeFileSync(png, Buffer.from(url.split(',')[1], 'base64'));
  execFileSync('cwebp', ['-quiet', '-q', name.includes('surface') ? '88' : '84', '-alpha_q', '90', png, '-o', `public/textures/${name}.webp`]);
}
console.log('public/textures: leaves/gum, bark/gum-color, bark/gum-surface');
