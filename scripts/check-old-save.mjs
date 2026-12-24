#!/usr/bin/env node
/**
 * Continues a world that was saved before the land changed, with everything the
 * player owned standing where there is deep water now: a hut, a fire, a torch and
 * the player. All of it must come back on dry ground.
 *
 *   URL=http://localhost:3000/ node scripts/check-old-save.mjs <out dir> [x,z of the drowned spot]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [out, spot = '634,-85'] = process.argv.slice(2);
const [x, z] = spot.split(',').map(Number);
const url = process.env.URL ?? 'http://localhost:3000/';
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
p.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));

// A real hut, from its test scene.
await p.goto(`${url}?test=hut`, { waitUntil: 'load' });
await p.waitForFunction(() => window.__vcTest, null, { timeout: 60000 });
const hut = await p.evaluate(async () => { await window.__vcTest.ready(); return Object.values(window.__logStore.getState().logs).filter((l) => l.state === 'placed'); });
const cx = hut.reduce((s, l) => s + l.position[0], 0) / hut.length, cz = hut.reduce((s, l) => s + l.position[2], 0) / hut.length;
const moved = hut.map((l) => ({ ...l, position: [l.position[0] - cx + x, l.position[1], l.position[2] - cz + z] }));

await p.goto(url, { waitUntil: 'load' });
await p.evaluate(({ logs, x, z }) => {
  localStorage.clear();
  const at = (dx, dz) => [x + dx, 9, z + dz];
  localStorage.setItem('vc-worlds-v1', JSON.stringify([{ type: 'DEFAULT', seed: 1337, name: 'Fernhollow', lastPlayed: Date.now(), createdAt: Date.now() - 9e8 }]));
  localStorage.setItem('vc-place-v1-1337:DEFAULT', JSON.stringify({ x: x + 6, y: 9, z: z + 6, yaw: 0, gen: 13 }));
  localStorage.setItem('vc-logs-v1-1337', JSON.stringify({ gen: 13, logs }));
  localStorage.setItem('vc-objects-v1-1337:DEFAULT', JSON.stringify({ items: [{ id: 'old-fire', type: 'fire', position: at(5, 0), velocity: [0, 0, 0] }], entities: [{ id: 'old-torch', type: 'torch', p: at(5, 3), q: [0, 0, 0, 1] }] }));
}, { logs: moved, x, z });
await p.reload({ waitUntil: 'load' });
await p.waitForTimeout(3000);
await p.getByText('Continue').click();
if (!(await p.waitForSelector('[data-ready]', { timeout: 60000 }).catch(() => null))) { await p.screenshot({ path: `${out}/0-stuck.png` }); console.log('never ready', errors.join('\n')); await b.close(); process.exit(1); }
await p.locator('[data-ready]').click();
await p.waitForTimeout(6000);
await p.screenshot({ path: `${out}/1-back.png` });
const read = () => p.evaluate(() => {
  const place = JSON.parse(localStorage.getItem('vc-place-v1-1337:DEFAULT'));
  const objects = JSON.parse(localStorage.getItem('vc-objects-v1-1337:DEFAULT'));
  const logs = Object.values(window.__logStore.getState().logs);
  const mean = (k) => Math.round(logs.reduce((s, l) => s + l.position[k], 0) / logs.length * 10) / 10;
  return { player: [place.x, place.y, place.z], gen: place.gen, things: [...objects.items, ...objects.entities].map((o) => [o.type, ...(o.position ?? o.p).map((v) => Math.round(v * 10) / 10)]),
    hut: { pieces: logs.length, standing: logs.filter((l) => l.state === 'placed').length, x: mean(0), lowest: Math.round(Math.min(...logs.map((l) => l.position[1])) * 10) / 10, z: mean(2) } };
});
await p.waitForTimeout(6000);
const now = await read();
console.log(JSON.stringify(now, null, 1));
// Stand back from the hut and look at it.
await p.evaluate(({ hut }) => {
  window.__vcDebug.teleport(hut.x + 9, hut.lowest + 5, hut.z + 9);
  window.__vcDebug.look(Math.PI / 4, -0.12);
}, now);
await p.waitForTimeout(6000);
await p.screenshot({ path: `${out}/2-hut.png` });
const WATER = 4.5;
if (now.player[1] < WATER) errors.push('the player is in the water');
for (const t of now.things) if (t[2] < WATER) errors.push(`${t[0]} is in the water`);
if (now.hut.lowest < WATER) errors.push('the hut is in the water');
for (const t of now.things) if (Math.hypot(t[1] - now.hut.x, t[3] - now.hut.z) > 12) errors.push(`${t[0]} was left ${Math.round(Math.hypot(t[1] - now.hut.x, t[3] - now.hut.z))} m from the hut`);
if (Math.hypot(now.player[0] - now.hut.x, now.player[2] - now.hut.z) > 40) errors.push('the player came back far from the hut');
if (now.hut.standing !== hut.length) errors.push(`the hut lost pieces: ${now.hut.standing} of ${hut.length} stand`);
console.log(errors.length ? errors.join('\n') : 'no errors');
await b.close();
process.exit(errors.length ? 1 : 0);
