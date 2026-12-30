#!/usr/bin/env node
/**
 * Someone is playing when a new version goes up: they play on in the old page, reload, and continue. Everything they had must be there.
 *   node scripts/check-update.mjs <built game now live> <new built game> <out dir>
 *   AT=-393.8,25,-288.1 SHUT=-3,-2  play there instead of at the start; that cave mouth must stay shut, others not
 */
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const [oldDir, newDir, out] = process.argv.slice(2).map((a) => path.resolve(a));
fs.mkdirSync(out, { recursive: true });
let dir = oldDir;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
const missing = [];
const server = http.createServer((q, r) => {
  const name = decodeURIComponent(q.url.split('?')[0]), file = path.join(dir, name === '/' ? 'index.html' : name);
  if (!file.startsWith(dir) || !fs.existsSync(file)) { missing.push(name); r.writeHead(404).end(); return; }
  r.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' }); fs.createReadStream(file).pipe(r);
}).listen(0);
const url = `http://localhost:${server.address().port}/`;
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] });
const p = await (await b.newContext({ viewport: { width: 1100, height: 660 } })).newPage();
const errors = [];
p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
p.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));

const enter = async () => {
  await p.waitForTimeout(2500); await p.getByText('Continue').click();
  await p.waitForSelector('[data-ready]', { timeout: 60000 }); await p.waitForTimeout(500);
  await p.locator('[data-ready]').first().click().catch(() => {}); 
  const step = p.getByText('Step in'); if (await step.count()) await step.first().click({ timeout: 4000 }).catch(() => {}); // (the click before may have been enough: then the sign is just going; whether one is in is asked below)
  await p.waitForFunction(() => window.__vcDebug?.player?.(), null, { timeout: 30000 }); await p.waitForTimeout(2500);
};
const dig = async (n) => {
  for (let i = 0; i < n; i++) { await p.evaluate((i) => window.__vcDebug.look(i * 0.6, -1.25), i); await p.waitForTimeout(80); await p.mouse.down(); await p.waitForTimeout(60); await p.mouse.up(); await p.waitForTimeout(520); }
};
/** What the player has: the land they changed, their things and place. */
const have = () => p.evaluate(() => {
  const land = {};
  for (const [k, e] of window.__chunkDataManager.chunks) if (e.modifiedVoxels.size) land[k] = [...e.modifiedVoxels].map((v) => [v, +e.chunk.density[v].toFixed(3), e.chunk.material[v]]);
  const s = window.__inventoryStore.getState(), t = window.__vcDebug.player().t;
  return { land, slots: s.inventorySlots, stones: s.stoneCount ?? null, logs: Object.keys(window.__logStore.getState().logs).length, at: [t.x, t.y, t.z] };
});
await p.goto(url, { waitUntil: 'load' });
await p.evaluate(() => localStorage.setItem('vc-worlds-v1', JSON.stringify([{ type: 'DEFAULT', seed: 1337, name: 'Fernhollow', lastPlayed: Date.now(), createdAt: 1 }])));
if (process.env.AT) await p.evaluate(([x, y, z]) => localStorage.setItem('vc-place-v1-1337:DEFAULT', JSON.stringify({ x, y, z, yaw: 0, gen: 16 })), process.env.AT.split(',').map(Number));
await p.reload({ waitUntil: 'load' });
await enter();
await p.evaluate(() => {
  const s = window.__inventoryStore.getState(); s.setHasPickaxe?.(true); s.addItem('stone', 3); s.addItem('stick', 2);
  const n = window.__inventoryStore.getState().inventorySlots.findIndex((x) => String(x).includes('pick')); window.__inventoryStore.getState().setSelectedSlotIndex(n);
  const t = window.__vcDebug.player().t;
  window.__logStore.getState().addLogs([0, 1, 2].map((i) => ({ id: `log_up_${i}`, position: [t.x + 3, t.y + 0.5 + i * 0.5, t.z], rotation: [0, 0, 0.7071, 0.7071], length: 2, radius: 0.2, bark: '#6b5440', state: 'loose', kind: 'log' })));
});
await dig(25);
await p.screenshot({ path: `${out}/1-before.png` });
dir = newDir; // the new version goes up, the page stays open
const seen = missing.length;
await dig(12); await p.keyboard.down('KeyW'); await p.waitForTimeout(1500); await p.keyboard.up('KeyW'); await p.waitForTimeout(4000);
const before = await have();
await p.screenshot({ path: `${out}/2-played-on.png` });
const lateMissing = missing.slice(seen);
await p.reload({ waitUntil: 'load' });
await enter(); await p.waitForTimeout(5000);
const after = await have();
await p.screenshot({ path: `${out}/3-after.png` });
let voxels = 0, wrong = 0;
for (const [k, list] of Object.entries(before.land)) { const now = await p.evaluate(({ k, ids }) => { const c = window.__chunkDataManager.getChunk(k); return c ? ids.map((v) => [+c.density[v].toFixed(3), c.material[v]]) : null; }, { k, ids: list.map((v) => v[0]) }); list.forEach((v, i) => { voxels++; if (!now || Math.abs(now[i][0] - v[1]) > 0.002) wrong++; }); }
const shut = await p.evaluate(() => JSON.parse(localStorage.getItem('vc-mouths-v1-1337:DEFAULT') ?? 'null')?.shut ?? null);
const result = { played: before.at.map(Math.round), shut, build: await p.evaluate(() => document.querySelector('script[src*=index-]')?.src.split('/').pop()), voxels, wrong, slots: [JSON.stringify(before.slots) === JSON.stringify(after.slots), before.slots], logs: [before.logs, after.logs], moved: +Math.hypot(...before.at.map((v, i) => v - after.at[i])).toFixed(2), missingWhilePlayingOn: lateMissing, errors };
console.log(JSON.stringify(result, null, 1));
await b.close(); server.close();
process.exitCode = !voxels || wrong || !result.slots[0] || before.logs !== after.logs || result.moved > 1.5 || lateMissing.length || (process.env.SHUT && JSON.stringify(shut) !== JSON.stringify([process.env.SHUT])) ? 1 : 0;
