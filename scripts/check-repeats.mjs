#!/usr/bin/env node
/**
 * Does the open ground repeat itself? Looks straight down on desert sand and says how much more the picture is
 * like itself one tile further on than elsewhere (`repeats`: 0 = no more than by chance).
 *
 *   URL=http://localhost:3000 node scripts/check-repeats.mjs [out dir] [x,z] [tile in metres]
 */
import { chromium } from 'playwright-core';
const [out, at = '-805,-3519', tile = '2.8'] = process.argv.slice(2);
const UP = 9;
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-unsafe-webgpu', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1000, height: 1000 } });
await p.goto(`${process.env.URL ?? 'http://localhost:3000'}/?test=meadow&time=9&at=${at}`);
await p.waitForFunction('!!window.__vcTest');
await p.evaluate('window.__vcTest.ready().then(() => 1)');
await p.addStyleTag({ content: '#vc-hud{display:none}' });
await p.evaluate(async (up) => {
  const t = window.__vcTest, a = t.player();
  t.fly(true); window.__vcDebug.teleport(a.x, a.y + up, a.z); window.__vcDebug.look(0, -1.57);
  await t.wait(2000);
}, UP);
const shot = await p.screenshot(out ? { path: `${out}/from-above.png` } : {});
const like = await p.evaluate(async ({ png, up, tile }) => {
  const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob()), N = 1000;
  const g = new OffscreenCanvas(N, N).getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, N, N).data, v = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) v[i] = d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2];
  // Only the fine marks: the light on the hills is taken off (mean of a 41 px square).
  const sum = new Float64Array((N + 1) * (N + 1));
  for (let y = 0; y < N; y++) for (let x = 0, row = 0; x < N; x++) { row += v[y * N + x]; sum[(y + 1) * (N + 1) + x + 1] = sum[y * (N + 1) + x + 1] + row; }
  const R = 20, f = new Float32Array(N * N);
  for (let y = R; y < N - R; y++) for (let x = R; x < N - R; x++) {
    const s = (Y, X) => sum[Y * (N + 1) + X];
    f[y * N + x] = v[y * N + x] - (s(y + R + 1, x + R + 1) - s(y - R, x + R + 1) - s(y + R + 1, x - R) + s(y - R, x - R)) / ((2 * R + 1) ** 2);
  }
  const step = tile * N / (2 * (up + 1.65) * Math.tan(75 * Math.PI / 360));
  // The ground is not level: every square of the picture may find the tile a few pixels off.
  const W = 130;
  const alike = (X, Y, dx, dy) => { let ab = 0, aa = 0, bb = 0; for (let y = Y; y < Y + W; y++) for (let x = X; x < X + W; x++) { const a = f[y * N + x], c = f[(y + dy) * N + x + dx]; ab += a * c; aa += a * a; bb += c * c; } return ab / Math.sqrt(aa * bb + 1e-9); };
  const around = (l) => {
    let sum = 0, n = 0;
    for (let Y = 40; Y + W + l + 14 < N - 20; Y += W) for (let X = 40; X + W + l + 14 < N - 20; X += W) for (const along of [0, 1]) {
      let most = -1;
      for (let a = -12; a <= 12; a += 1) for (let o = -8; o <= 8; o += 1) most = Math.max(most, alike(X, Y, along ? o : Math.round(l) + a, along ? Math.round(l) + a : o));
      sum += most; n++;
    }
    return sum / n;
  };
  // Any two patches are a little alike somewhere: what counts is how much more they are so at the tile.
  const atTile = around(step), elsewhere = around(step * 1.37);
  const best = { atTile: +atTile.toFixed(3), elsewhere: +elsewhere.toFixed(3), repeats: +(atTile - elsewhere).toFixed(3) };
  return best;
}, { png: shot.toString('base64'), up: UP, tile: +tile });
console.log('ground:', JSON.stringify(like));
await b.close();
