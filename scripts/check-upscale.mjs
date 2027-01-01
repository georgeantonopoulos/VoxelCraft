#!/usr/bin/env node
/**
 * How good is the picture when the scene is drawn with fewer pixels? Plays the same seconds again and again (the
 * page's clock is set back each time: same wind, same path of the camera) at several sharpnesses, in the two ways:
 * `p0.67` draws the scene smaller and builds the picture up whole, `c0.67` makes the whole canvas smaller.
 * Compared with the same seconds drawn at twice the size.
 *   node scripts/check-upscale.mjs <out dir> <url> <scene[,scene]> [--ways full,c0.77,p0.77,..] [--moves still,aside,turn] [--query time=11] [--setup js] [--change] [--webgl]
 * Told for each: `off` how far from that picture (rms, 0..255), `sharp` how much fine detail (1: as much),
 * `restless` how much changes from one frame to the next (1: as much as there).
 * `--change`: does the picture jump when the sharpness changes?
 */
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { clock } from './clock.mjs';

const argv = process.argv.slice(2), [out, url, scenes] = argv, opt = (n, or) => { const i = argv.indexOf(`--${n}`); return i < 0 ? or : argv[i + 1]; };
const ways = opt('ways', 'full,c0.77,p0.77,c0.67,p0.67,c0.55,p0.55').split(','), moves = opt('moves', 'still,aside,turn').split(',');
const W = 1280, H = 720, FPS = 60;
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--mute-audio'] });
let failed = 0;
for (const scene of scenes.split(',')) {
  const page = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }), errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 1500)); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(clock);
  await page.goto(`${url}/?test=${scene}&hud=hidden&weather=clear&${opt('query', 'time=11')}${argv.includes('--webgl') ? '&gpu=webgl' : ''}`);
  await page.waitForFunction(() => !!window.__vcTest, null, { timeout: 60000 });
  const ready = await page.evaluate(() => window.__vcTest.ready());
  if (!ready.ok) { console.log(scene, 'not ready', ready.failed); failed = 1; continue; }
  await page.evaluate(async ([W, H, setup]) => {
    const t = window.__vcTest;
    window.__wildlife?.unseen?.(true); if (window.__wildlife && !setup) window.__wildlife.groups.length = 0;
    if (window.__shadowPace) window.__shadowPace.most = 9;
    if (setup) await new Function('t', `return (async () => { ${setup} })()`)(t);
    t.sharpness(1);
    await t.wait(2500);
    const c = window.__three.camera, at = c.position.toArray(), d = new window.__three.THREE.Vector3(); c.getWorldDirection(d);
    const yaw = Math.atan2(d.x, d.z), down = d.y, sheet = new OffscreenCanvas(W, H), pen = sheet.getContext('2d', { willReadFrequently: true });
    const grab = () => { pen.drawImage(document.querySelector('canvas'), 0, 0, W, H); const { data } = pen.getImageData(0, 0, W, H), g = new Float32Array(W * H); for (let i = 0; i < g.length; i++) g[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11; return g; };
    const fine = (g) => { let s = 0; for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; s += Math.abs(4 * g[i] - g[i - 1] - g[i + 1] - g[i - W] - g[i + W]); } return s / (W * H); };
    const apart = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
    const rms = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2; return Math.sqrt(s / a.length); };
    const PATH = {
      still: () => ({ at, look: [at[0] + Math.sin(yaw) * 10, at[1] + down * 10, at[2] + Math.cos(yaw) * 10] }),
      aside: (s) => { const k = (s - 1.5) * 2, x = at[0] + Math.cos(yaw) * k, z = at[2] - Math.sin(yaw) * k; return { at: [x, at[1], z], look: [x + Math.sin(yaw) * 10, at[1] + down * 10, z + Math.cos(yaw) * 10] }; },
      turn: (s) => { const a = yaw + (s - 1.5) * 0.5; return { at, look: [at[0] + Math.sin(a) * 10, at[1] + down * 10, at[2] + Math.cos(a) * 10] }; },
    };
    window.__clock.hold();
    const began = window.__clock.now;
    await window.__clock.step(1000 / 60);
    const world = window.__three.clock, told = world.elapsedTime, truth = {};
    window.__play = async (move, way) => {
      const size = { full: 1, truth: 2 }[way] ?? Number(way.slice(1));
      window.__clock.back(began); world.elapsedTime = told;
      t.sharpness(size, way[0] !== 'p');
      window.__film = { t: 0, eye: PATH[move] };
      const kept = [];
      let png = null;
      for (let i = 0; i < 96; i++) {
        window.__film.t = i / 60;
        const shot = await window.__clock.step(1000 / 60, () => (i < 80 ? null : { g: grab(), blob: i === 88 ? sheet.convertToBlob({ type: 'image/png' }) : null }));
        if (shot) { kept.push(shot.g); if (shot.blob) { const a = new Uint8Array(await (await shot.blob).arrayBuffer()); let s = ''; for (let k = 0; k < a.length; k += 32768) s += String.fromCharCode(...a.subarray(k, k + 32768)); png = btoa(s); } }
      }
      let moved = 0; for (let i = 1; i < kept.length; i++) moved += apart(kept[i], kept[i - 1]);
      const own = { kept: [kept[0], kept[8], kept[15]], fine: fine(kept[8]), moved: moved / (kept.length - 1) };
      if (way === 'truth') truth[move] = own;
      const r = truth[move];
      return { png, off: own.kept.reduce((s, g, i) => s + rms(g, r.kept[i]), 0) / 3, sharp: own.fine / r.fine, restless: own.moved / r.moved };
    };
    /** Standing still while the sharpness changes: how much more the picture changes in that frame than in the others. */
    window.__change = async (canvas) => {
      window.__clock.back(began); world.elapsedTime = told;
      t.sharpness(1, canvas);
      window.__film = { t: 0, eye: PATH.still };
      const at = { 84: 0.77, 94: 0.67, 104: 0.55, 114: 1 }, steps = {};
      let last = null;
      for (let i = 0; i < 124; i++) {
        if (at[i]) t.sharpness(at[i], canvas);
        const g = await window.__clock.step(1000 / 60, () => (i < 78 ? null : grab()));
        if (g && last) steps[i] = apart(g, last);
        last = g;
      }
      const calm = Object.entries(steps).filter(([i]) => !at[i]).map(([, v]) => v).sort((a, b) => a - b), usual = calm[Math.floor(calm.length / 2)];
      return Object.entries(at).map(([i, to]) => `to ${to}: ${(steps[i] / usual).toFixed(2)}`).join('  ');
    };
  }, [W, H, opt('setup', '')]);
  if (argv.includes('--change')) for (const canvas of [true, false]) console.log(`${scene.padEnd(8)} ${canvas ? 'whole canvas' : 'scene alone '}  a change of sharpness, against a usual frame: ${await page.evaluate((c) => window.__change(c), canvas)}`);
  for (const move of moves.filter(Boolean)) for (const way of ['truth', ...ways]) {
    const r = await page.evaluate(([m, w]) => window.__play(m, w), [move, way]);
    fs.writeFileSync(`${out}/${scene}-${move}-${way}.png`, Buffer.from(r.png, 'base64'));
    if (way !== 'truth') console.log(`${scene.padEnd(8)} ${move.padEnd(6)} ${way.padEnd(6)} off ${r.off.toFixed(2)}  sharp ${r.sharp.toFixed(2)}  restless ${r.restless.toFixed(2)}`);
  }
  if (errors.length) { failed = 1; console.log('errors', errors.length, errors.slice(0, 3)); }
  await page.close();
}
await b.close();
process.exit(failed);
