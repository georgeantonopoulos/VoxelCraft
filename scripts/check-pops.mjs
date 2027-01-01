#!/usr/bin/env node
/**
 * Does anything jump while one moves through the land? The camera stands still and only the place
 * nearness is measured from walks on (`core/render/focus.ts`), so every change in the picture is a
 * change of detail. A good one is spread over many frames; a jump is a patch that changes far more
 * in one frame than in the frames before and after.
 *   node scripts/check-pops.mjs <out dir> <url> [valley,river..] [--metres 70] [--allow 1.5]
 * `--again` measures the films that are there once more. Writes the worst moments (before | after | difference) as pictures. Fails above `--allow` jumps in 10,000 patches.
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2), opt = (n, or) => { const i = argv.indexOf(`--${n}`); return i < 0 ? or : Number(argv[i + 1]); };
const [out, url = 'http://localhost:3000', which = ''] = argv.filter((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
const metres = opt('metres', 70), allow = opt('allow', 1.5), W = 960, H = 540, FPS = 30, SPEED = 9;
/** Where one stands (scene, how high above the start, turn from south) and which way one walks. */
const VIEWS = {
  valley: { scenario: 'valley', up: 14, turn: Math.PI }, river: { scenario: 'gums', up: 15, turn: 0 }, wood: { scenario: 'forest', up: 42, turn: 0.6 },
  desert: { scenario: 'desert', up: 5, turn: 3.93 }, snow: { scenario: 'wolves', up: 9, turn: 0.94 }, shore: { scenario: 'shore', up: 7, turn: 1.2 },
};
const names = (which ? which.split(',') : Object.keys(VIEWS));
fs.mkdirSync(out, { recursive: true });
const takes = Object.fromEntries(names.map((n) => {
  const { scenario, up, turn } = VIEWS[n];
  return [n, {
    scenario, query: { weather: 'clear', time: 15 }, seconds: metres / SPEED, lead: 3,
    // At 30 pictures a second each would count for two: the shadows keep the pace they have in play.
    setup: '__shadowPace.most = 9; if (window.__airBlock) __airBlock.eye.w = 36; window.__wildlife?.unseen?.(true); if (window.__wildlife) __wildlife.groups.length = 0; const p = t.player(); return { x: p.x, y: p.y, z: p.z };',
    eye: `(s) => { const x = Math.sin(${turn}), z = Math.cos(${turn}), d = s * ${SPEED} - ${metres / 2}; __focus.hold(took.x + x * d, took.y + ${up}, took.z + z * d);
      return { at: [took.x, took.y + ${up}, took.z], look: [took.x + x * 60, took.y + ${up} - 9, took.z + z * 60], fov: 60, roll: 0 }; }`,
  }];
}));
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pops-')), 'takes.mjs');
fs.writeFileSync(file, `export const TAKES = ${JSON.stringify(takes)};`);
const film = path.join(path.dirname(fileURLToPath(import.meta.url)), 'film.mjs');
if (!argv.includes('--again')) await Promise.all([0, 1].map((k) => new Promise((done) => {
  const mine = names.filter((_, i) => i % 2 === k);
  if (!mine.length) { done(); return; }
  spawn('node', [film, file, out, '--url', url, '--fps', String(FPS), '--size', `${W}x${H}`, '--only', mine.join(',')], { stdio: 'inherit' }).on('exit', (code) => { if (code) process.exitCode = 1; done(); });
})));

const B = 12, bw = W / B, bh = H / B;
for (const n of names) {
  const mp4 = path.join(out, `${n}.mp4`);
  if (!fs.existsSync(mp4)) { console.log(`${n}: no film`); process.exitCode = 1; continue; }
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', mp4, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 2 ** 31 - 1 }), F = W * H, frames = Math.floor(raw.length / F);
  const change = [];
  for (let f = 1; f < frames; f++) {
    const d = new Float32Array(bw * bh), a = (f - 1) * F, b = f * F;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; d[Math.floor(y / B) * bw + Math.floor(x / B)] += Math.abs(raw[b + i] - raw[a + i]); }
    change.push(d.map((v) => v / (B * B)));
  }
  // A jump stays; glitter on water and a leaf in the wind are gone again in the next frames.
  const stays = (f, i) => {
    const x0 = (i % bw) * B, y0 = Math.floor(i / bw) * B;
    let sum = 0;
    for (let y = y0; y < y0 + B; y++) for (let x = x0; x < x0 + B; x++) {
      const p = y * W + x, mean = (from) => (raw[from * F + p] + raw[(from + 1) * F + p] + raw[(from + 2) * F + p]) / 3;
      sum += Math.abs(mean(f + 1) - mean(f - 2));
    }
    return sum / (B * B);
  };
  let jumps = 0, all = 0;
  const per = change.map((d, f) => {
    if (f < 4 || f >= change.length - 4) return 0;
    let here = 0;
    for (let i = 0; i < d.length; i++) {
      let round = 0;
      for (const k of [-4, -3, -2, 2, 3, 4]) round = Math.max(round, change[f + k][i]);
      if (d[i] - round * 1.25 > 1.5 && stays(f, i) > d[i] * 0.75) here++;
    }
    jumps += here; all += d.length;
    return here / d.length;
  });
  const worst = [...per.keys()].sort((a, b) => per[b] - per[a]).filter((f, i, list) => per[f] > 0 && !list.slice(0, i).some((g) => Math.abs(g - f) < 8)).slice(0, 4), score = (jumps / all) * 1e4;
  worst.slice(0, 3).forEach((f, i) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', mp4, '-filter_complex', `[0]select=eq(n\\,${Math.max(0, f - 1)}),format=gbrp,split[a][a2];[0]select=eq(n\\,${f + 2}),setpts=0,format=gbrp,split[b][b2];[a2]setpts=0[a3];[a3][b2]blend=all_mode=difference,lutrgb=r=min(val*5\\,255):g=min(val*5\\,255):b=min(val*5\\,255)[d];[a]setpts=0[a4];[a4][b][d]hstack=3`, '-frames:v', '1', '-q:v', '3', path.join(out, `${n}-${i + 1}.jpg`)]));
  if (score > allow) process.exitCode = 1;
  console.log(`${score > allow ? 'JUMPS' : 'ok   '} ${n}: ${score.toFixed(1)} in 10,000; worst ${worst.map((f) => `${((f / FPS) * SPEED).toFixed(0)} m ${(per[f] * 100).toFixed(1)}%`).join(', ')}`);
}
