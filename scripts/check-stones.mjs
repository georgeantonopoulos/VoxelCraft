#!/usr/bin/env node
/**
 * A ring of standing stones, played like a player: walked into, struck, dug out, built beside, looked at for the field notes.
 *   URL=http://localhost:3000 node scripts/check-stones.mjs <out dir>
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [out] = process.argv.slice(2), url = process.env.URL ?? 'http://localhost:3000';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-unsafe-webgpu', '--enable-gpu'] });
const page = await (await browser.newContext({ viewport: { width: 1200, height: 700 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
const results = [];
const check = (name, ok, seen) => { results.push(ok); console.log(ok ? 'ok  ' : 'FAIL', name, JSON.stringify(seen ?? '')); };
const open = async (more = '') => {
  await page.goto(`${url}/?test=stones&time=10&give=pickaxe${more}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__vcTest);
  await page.evaluate(() => window.__vcTest.ready());
  await page.waitForFunction(() => window.__stoneRings?.found().length > 0, null, { timeout: 30000 });
  await page.evaluate(() => {
    const p = window.__vcTest.player();
    window.__ring = () => window.__stoneRings.found().sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    window.__great = () => [...window.__ring().stones].sort((a, b) => b.tall - a.tall)[0];
  });
};
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
/** What is written, as saved (a moment after it is). */
const pages = async () => { await page.waitForTimeout(2300); return page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('vc-journal-v1')).flatMap((k) => JSON.parse(localStorage[k])).filter((n) => n.page === 'stones').map((n) => n.deed ?? 'found')); };

await open();
// Walk straight at the tallest: it must stop the walker.
const walk = await page.evaluate(async () => {
  const t = window.__vcTest, r = window.__ring(), s = window.__great(), ox = s.x - r.x, oz = s.z - r.z, l = Math.hypot(ox, oz);
  await t.goto(s.x - ox / l * 3, s.z - oz / l * 3); t.lookAt(s.x, t.player().y + 0.6, s.z);
  let nearest = 9, walking = true;
  const look = () => { const p = t.player(); nearest = Math.min(nearest, Math.hypot(p.x - s.x, p.z - s.z)); if (walking) requestAnimationFrame(look); };
  look(); await t.key('KeyW', 2500); walking = false;
  return +nearest.toFixed(2);
});
check('a stone stops the walker (they slide round it)', walk > 0.45 && walk < 1.5, walk);
const first = await pages();
check('found, and written down', first.includes('found'), first);

// Struck: the ground behind stays whole.
const struck = await page.evaluate(async () => {
  const t = window.__vcTest, s = window.__great(), { chunkDataManager: m } = await import('/src/core/terrain/ChunkDataManager.ts');
  const slot = window.__inventoryStore.getState().inventorySlots.findIndex((i) => String(i).includes('pick')); t.select(slot + 1);
  const edits = () => m.getChunk(`${Math.floor(s.x / 32)},${Math.floor(s.z / 32)}`).terrainVersion, before = edits();
  t.lookAt(s.x, t.player().y + 0.4, s.z);
  for (let i = 0; i < 4; i++) { await t.click('left', 60); await t.wait(450); }
  return edits() - before;
});
check('a blow on a stone digs nothing', struck === 0, struck);

// Stand in the middle, then low sun and night: every line of the page.
await page.evaluate(async () => { const t = window.__vcTest, r = window.__ring(); await t.goto(r.x, r.z); await t.wait(6000); });
for (const hour of [18, 23]) await page.evaluate(async (h) => { const t = window.__vcTest, r = window.__ring(), s = window.__great(); t.setTime(h); await t.goto(r.x + r.radius + 7, r.z); t.lookAt(r.x, s.y + 1.2, r.z); await t.wait(5000); }, hour).then(() => shot(`at-${hour}`));
const all = await pages();
check('every line of the page earned', ['found', 'inside', 'low', 'night'].every((d) => all.includes(d)), all);

// Dug out: it goes down with its ground, and lies solid there.
await page.evaluate(() => window.__vcTest.setTime(10));
const dug = await page.evaluate(async () => {
  const t = window.__vcTest, s = window.__great(), y = s.y, { TerrainService } = await import('/src/features/terrain/logic/terrainService.ts');
  void TerrainService;
  await t.goto(s.x + 1.6, s.z);
  for (let i = 0; i < 90 && s.y === y; i++) { t.look(90 + Math.sin(i * 1.7) * 38, -58 + (i % 5) * 7); await t.click('left', 60); await t.wait(330); if (i % 5 === 4) { await t.key('KeyW', 160); } }
  await t.wait(2500);
  return { blows: 'until it moved', sank: +(y - s.y).toFixed(2), x: s.x, y: s.y, z: s.z, tall: s.tall };
});
check('a stone dug out goes down', dug.sank > 0.2, dug);
await page.evaluate(async () => { const t = window.__vcTest, s = window.__great(); await t.goto(s.x + 5, s.z + 3); t.lookAt(s.x, s.y + 1, s.z); await t.wait(1200); });
await shot('dug');

// A wall set against a stone afterwards: both are there at the next visit. Built where no ring was known yet: the stone makes way.
const beside = await page.evaluate(async () => {
  const s = window.__ring().stones[1], id = 'by-the-stone';
  window.__logStore.getState().addLogs([{ id, position: [s.x + 1, s.y + 0.4, s.z], rotation: [0, 0, 0, 1], length: 3, radius: 0.17, bark: '#5b4a38', state: 'placed' }]);
  await window.__vcTest.wait(2500);
  return { n: window.__ring().stones.length };
});
await open('&keep=1');
const again = await page.evaluate(() => ({ n: window.__ring().stones.length, log: !!window.__logStore.getState().logs['by-the-stone'] }));
check('building beside a stone keeps the stone', again.log && again.n === beside.n, { before: beside.n, ...again });
await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('vc-stones-v1')) localStorage.removeItem(k); });
await page.goto('about:blank'); // leaving writes what is waiting to be saved
await open('&keep=1');
const old = await page.evaluate(() => ({ n: window.__ring().stones.length, log: !!window.__logStore.getState().logs['by-the-stone'] }));
check('a build older than the ring is left alone', old.log && old.n < beside.n, { before: beside.n, ...old });

check('no errors', errors.length === 0, errors.slice(0, 4));
await browser.close();
process.exit(results.every(Boolean) ? 0 : 1);
