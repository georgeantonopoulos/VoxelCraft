#!/usr/bin/env node
/**
 * Copper as a player meets it: photographs veins where they come out of a cave's wall and of a cliff, then digs straight down in a few
 * lands and says how many blows the two nuggets for a pair of hinges took.
 *   URL=http://localhost:3000 node scripts/check-copper.mjs <out dir> [seed ...]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [out, ...seeds] = process.argv.slice(2), url = process.env.URL ?? 'http://localhost:3000';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-unsafe-webgpu', '--enable-gpu'] });
let faults = 0;
const open = async (scene, seed) => {
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 750 } })).newPage();
  page.on('pageerror', (e) => { faults++; console.log('error', String(e).slice(0, 200)); });
  page.on('console', (m) => { if (m.type() === 'error') { faults++; console.log('error', m.text().slice(0, 200)); } });
  await page.goto(`${url}/?test=${scene}&seed=${seed}&give=pickaxe&hud=hidden`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__vcTest);
  await page.evaluate(() => window.__vcTest.ready());
  return page;
};

// On walls under a roof, and on cliffs under the sky (needs the dev server: it asks the game's own modules).
for (const [scene, name, roof] of [['cave', 'vein', true], ['mountain', 'cliff', false], ['headland', 'headland', false]]) {
const page = await open(scene, 1337);
const spots = await page.evaluate(async (roof) => {
  // The very module the game loaded: after an edit its address carries a time stamp.
  const own = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/logic/TerrainRuntime.ts'));
  const { terrainRuntime: land } = await import(own);
  const { veinStrength, COPPER_ROCK } = await import('/src/features/building/logic/copperVeins.ts');
  const p = window.__vcTest.player(), found = [];
  const solid = (x, y, z) => land.isSolidAtWorld(x, y, z);
  const R = roof ? 40 : 75;
  for (let y = p.y - 22; y < p.y + (roof ? 12 : 30); y += 1) for (let z = p.z - R; z < p.z + R; z += 1.5) for (let x = p.x - R; x < p.x + R; x += 1.5) {
    if (solid(x, y, z) !== false || solid(x, y - 1.6, z) !== true || solid(x, y + 1, z) !== false || roof !== [3, 5, 8, 12].some((h) => solid(x, y + h, z))) continue;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const d of [2, 3]) {
      if (solid(x + dx * (d - 1), y, z + dz * (d - 1)) !== false || solid(x + dx * d, y, z + dz * d) !== true || !roof && solid(x + dx * d, y + 1.5, z + dz * d) !== true) continue;
      let sum = 0;
      for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) sum += veinStrength(x + dx * (d - 0.4) + dz * a, y + b, z + dz * (d - 0.4) + dx * a);
      if (COPPER_ROCK.has(land.getMaterialAtWorld(x + dx * (d + 0.3), y, z + dz * (d + 0.3)))) found.push({ x, y, z, tx: x + dx * d, tz: z + dz * d, sum });
    }
  }
  return found.sort((a, b) => b.sum - a.sum).filter((f, i, all) => all.findIndex((g) => Math.hypot(g.x - f.x, g.z - f.z) < 8) === i).slice(0, 3);
}, roof);
console.log(`${scene}: ${spots.length} veins found`, spots.map((s) => s.sum.toFixed(1)).join(' '));
for (const [i, s] of spots.entries()) {
  await page.evaluate(async (s) => { const t = window.__vcTest; t.teleport(s.x, s.y, s.z); await t.settle(); t.lookAt(s.tx, s.y + 0.3, s.tz); await t.wait(1500); }, s);
  await page.screenshot({ path: `${out}/${name}-${i + 1}.png` });
}
await page.close();
}

for (const seed of seeds) {
  const page = await open('meadow', seed);
  await page.evaluate(() => { const s = window.__inventoryStore.getState().inventorySlots.findIndex((x) => String(x).includes('pick')); window.__vcTest.select(s + 1); });
  const y0 = await page.evaluate(() => window.__vcTest.player().y);
  let told = false;
  for (let i = 1; i <= 160 && !told; i++) {
    const s = await page.evaluate(async (i) => { const t = window.__vcTest; t.look(i * 50, -80 + (i % 3) * 8); await t.click('left', 50); await t.wait(360); return { cu: window.__materials.getState().copper, y: t.player().y }; }, i);
    if (s.cu >= 2) { told = true; console.log(`seed ${seed}: two nuggets after ${i} blows, ${(y0 - s.y).toFixed(1)} m down`); }
  }
  if (!told) { faults++; console.log(`seed ${seed}: not enough copper after 160 blows`); }
  await page.close();
}
await browser.close();
console.log(faults ? `FAULTS: ${faults}` : 'all well');
process.exit(faults ? 1 : 0);
