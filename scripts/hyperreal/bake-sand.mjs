/**
 * Bakes the beach sand (layer 5, grown grain by grain in src/core/graphics/pbr/textureSynth.ts)
 * into public/textures/ground/5-*.webp, so that no player waits for it to grow.
 *   node scripts/hyperreal/bake-sand.mjs        (needs Chrome)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const LAYER = 5, SIZE = 1024, OUT = 'public/textures/ground';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sand-'));
const code = path.join(tmp, 'synth.mjs');
await build({ entryPoints: ['src/core/graphics/pbr/textureSynth.ts'], bundle: true, format: 'esm', platform: 'node', outfile: code });
const { synthesizeLayer, packLayer } = await import(code);
const { a, b } = packLayer(synthesizeLayer(LAYER, SIZE));

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
/** Three channels to a picture; upside down, as loadScannedLayer turns it back. */
const write = async (name, quality, pick) => {
  const px = Buffer.alloc(SIZE * SIZE * 4, 255);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) px.set(pick((y * SIZE + x) * 4), ((SIZE - 1 - y) * SIZE + x) * 4);
  const webp = await page.evaluate(async ([data, size, q]) => {
    const canvas = new OffscreenCanvas(size, size), bytes = Uint8ClampedArray.from(atob(data), (c) => c.charCodeAt(0));
    canvas.getContext('2d').putImageData(new ImageData(bytes, size, size), 0, 0);
    const out = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: q })).arrayBuffer());
    let text = '';
    for (let i = 0; i < out.length; i += 8192) text += String.fromCharCode(...out.subarray(i, i + 8192));
    return btoa(text);
  }, [px.toString('base64'), SIZE, quality]);
  const to = `${OUT}/${LAYER}-${name}.webp`;
  fs.writeFileSync(to, Buffer.from(webp, 'base64'));
  console.log(to, fs.statSync(to).size);
};
await write('color', 0.8, (o) => [a[o], a[o + 1], a[o + 2]]);
await write('surface', 0.8, (o) => [b[o], b[o + 1], b[o + 2]]);
await write('height', 0.8, (o) => [a[o + 3], b[o + 3], a[o + 3]]);
await browser.close();
fs.rmSync(tmp, { recursive: true });
