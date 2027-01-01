#!/usr/bin/env node
/**
 * Photographs the game's own items for the hotbar: src/assets/items/<name>.webp.
 * Run again when an item's looks change (needs `npm run dev`).
 *
 *   node scripts/hyperreal/item-pictures.mjs [--url http://localhost:3000] [name ...]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const args = process.argv.slice(2);
const at = args.indexOf('--url');
const url = at >= 0 ? args.splice(at, 2)[1] : 'http://localhost:3000';
const names = args.length ? args : ['stick', 'stone', 'shard', 'flora', 'torch', 'pickaxe', 'axe', 'saw', 'spear', 'maul', 'lamp', 'staff', 'rope', 'hook', 'blade', 'copperaxe', 'copperpick', 'copperspear', 'bronzeblade', 'bronzeaxe', 'bronzepick', 'bronzespear', 'bronze', 'tinstone', 'pitch', 'marker', 'chime', 'whistle', 'lantern', 'shovel', 'ladder', 'resin', 'feather', 'shell', 'antler', 'copper', 'hinges', 'fibre', 'sand', 'earth', 'glass', 'bag', 'glasslamp', 'kiln', 'hearth', 'raft', 'hanging', 'antlers', 'bell', 'berries', 'mushroom', 'fish', 'rod', 'skewer', 'roast', 'conch', 'acorn', 'pinecone', 'seedpod', 'gumnut', 'daisy', 'buttercup', 'poppy', 'cornflower', 'knapweed', 'bluebell', 'anemone'];
/** Tools are told apart by their heads: the picture keeps this much of them, the rest of the handle runs out of it. */
const KEPT = { torch: 0.66, pitch: 0.66, marker: 0.62, pickaxe: 0.62, axe: 0.62, saw: 0.86, spear: 0.6, maul: 0.6, lamp: 0.5, staff: 0.66, copperaxe: 0.62, copperpick: 0.62, copperspear: 0.6, bronzeaxe: 0.62, bronzepick: 0.62, bronzespear: 0.6, shovel: 0.72, rod: 0.5, skewer: 0.72, roast: 0.7 };
const out = new URL('../../src/assets/items/', import.meta.url).pathname;
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 420, height: 420 }, deviceScaleFactor: 2 });
page.on('pageerror', (e) => console.error(String(e)));
for (const name of names) {
  await page.goto(`${url}/?debug=items&item=${name}`);
  await page.waitForSelector('body[data-ready]', { timeout: 60000 });
  const png = (await page.screenshot({ omitBackground: true })).toString('base64');
  // Cut to what is there, centred on a square with a little air.
  const webp = await page.evaluate(async ([data, kept]) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
    for (let i = 3, n = 0; i < px.length; i += 4, n++) if (px[i] > 20) {
      const x = n % c.width, y = (n / c.width) | 0;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const side = Math.max(x1 - x0, y1 - y0) * 1.04, S = 160;
    const o = new OffscreenCanvas(S, S), h = o.getContext('2d');
    h.imageSmoothingQuality = 'high';
    const cut = side * kept, left = kept < 1 ? x1 + side * 0.02 - cut : (x0 + x1 - side) / 2, top = kept < 1 ? y0 - side * 0.02 : (y0 + y1 - side) / 2;
    h.drawImage(c, left, top, cut, cut, 0, 0, S, S);
    if (kept < 1) {
      const fade = h.createLinearGradient(S * 0.03, S * 0.97, S * 0.16, S * 0.84);
      fade.addColorStop(0, 'rgba(0,0,0,0)');
      fade.addColorStop(1, '#000');
      h.globalCompositeOperation = 'destination-in';
      h.fillStyle = fade;
      h.fillRect(0, 0, S, S);
    }
    const bytes = new Uint8Array(await (await o.convertToBlob({ type: 'image/webp', quality: 0.9 })).arrayBuffer());
    return btoa(String.fromCharCode(...bytes));
  }, [png, KEPT[name] ?? 1]);
  fs.writeFileSync(`${out}${name}.webp`, Buffer.from(webp, 'base64'));
  console.log(name, fs.statSync(`${out}${name}.webp`).size);
}
await browser.close();
