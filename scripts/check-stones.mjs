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
/** Lists are written up to two seconds after they change, or on leaving: clearing them sooner is undone by that. */
const saved = () => page.waitForTimeout(2500);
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
// The same with a stick lying at its foot.
const stick = await page.evaluate(async () => {
  const t = window.__vcTest, r = window.__ring(), s = window.__great(), { chunkDataManager: m } = await import('/src/core/terrain/ChunkDataManager.ts');
  const cx = Math.floor(s.x / 32), cz = Math.floor(s.z / 32), c = m.getChunk(`${cx},${cz}`), ox = s.x - r.x, oz = s.z - r.z, l = Math.hypot(ox, oz), was = c.stickPositions;
  c.stickPositions = new Float32Array([s.x - ox / l * 0.75 - cx * 32, s.y + 0.05, s.z - oz / l * 0.75 - cz * 32, 0, 1, 0, 0, 0.5]);
  await t.goto(s.x - ox / l * 2.5, s.z - oz / l * 2.5);
  const before = c.terrainVersion;
  for (const up of [0.2, 0.25, 0.3]) { t.lookAt(s.x, s.y + up, s.z); await t.click('left', 60); await t.wait(600); }
  const dug = m.getChunk(`${cx},${cz}`).terrainVersion - before;
  c.stickPositions = was;
  return dug;
});
check('nor with a stick at its foot', stick === 0, stick);

// Stand in the middle, then low sun and night: every line of the page.
await page.evaluate(async () => { const t = window.__vcTest, r = window.__ring(); await t.goto(r.x, r.z); await t.wait(6000); });
for (const hour of [18, 23]) await page.evaluate(async (h) => { const t = window.__vcTest, r = window.__ring(), s = window.__great(); t.setTime(h); await t.goto(r.x + r.radius + 7, r.z); t.lookAt(r.x, s.y + 1.2, r.z); await t.wait(5000); }, hour).then(() => shot(`at-${hour}`));
const all = await pages();
check('every line of the page earned', ['found', 'inside', 'low', 'night'].every((d) => all.includes(d)), all);

// Earth set down at the feet of the others: they stay where they are.
await page.evaluate(() => window.__vcTest.setTime(10));
const heaped = await page.evaluate(async () => {
  const t = window.__vcTest, great = window.__great(), { chunkDataManager: m } = await import('/src/core/terrain/ChunkDataManager.ts');
  const edits = (s) => m.getChunk(`${Math.floor(s.x / 32)},${Math.floor(s.z / 32)}`).terrainVersion;
  const out = [];
  for (const s of window.__ring().stones.filter((o) => o !== great && !o.fallen).slice(0, 4)) {
    const y = s.y, was = edits(s);
    await t.goto(s.x + 2.4, s.z + 0.6);
    for (let i = 0; i < 6; i++) { t.lookAt(s.x + 0.5 - (i % 3) * 0.3, s.y + 0.1 + i * 0.15, s.z + 0.3); await t.click('right', 60); await t.wait(350); }
    await t.wait(1200);
    out.push({ edits: edits(s) - was, sank: +(y - s.y).toFixed(2) });
  }
  return out;
});
check('earth set down at its foot leaves a stone standing', heaped.some((h) => h.edits > 0) && heaped.every((h) => h.sank === 0), heaped);

// Dug out: it goes down with its ground, and lies solid there.
const dug = await page.evaluate(async () => {
  const t = window.__vcTest, s = window.__great(), y = s.y, { TerrainService } = await import('/src/features/terrain/logic/terrainService.ts');
  void TerrainService;
  await t.goto(s.x + 1.6, s.z);
  for (let i = 0; i < 90 && s.y === y; i++) { t.look(90 + Math.sin(i * 1.7) * 38, -58 + (i % 5) * 7); await t.click('left', 60); await t.wait(330); if (i % 5 === 4) { await t.key('KeyW', 160); } }
  await t.wait(2500);
  const body = window.__vcDebug.collidersNear(s.x, s.y + 1, s.z, 1).find((c) => c.owner?.type === 'standing_stone');
  return { bodyOff: body ? +(body.at[1] - s.y).toFixed(2) : null, sank: +(y - s.y).toFixed(2), x: s.x, y: s.y, z: s.z, tall: s.tall };
});
check('a stone dug out goes down, and its body with it', dug.sank > 0.2 && Math.abs(dug.bodyOff ?? 9) < 0.05, dug);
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
const stays = await page.evaluate(({ x, z }) => window.__ring().stones.find((s) => s.x === x && s.z === z)?.y, dug);
check('a sunken stone is still down at the next visit', Math.abs(stays - dug.y) < 0.02, { was: dug.y, is: stays });
const again = await page.evaluate(() => ({ n: window.__ring().stones.length, log: !!window.__logStore.getState().logs['by-the-stone'] }));
check('building beside a stone keeps the stone', again.log && again.n === beside.n, { before: beside.n, ...again });
await saved();
await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('vc-stones-v1')) localStorage.removeItem(k); });
await page.goto('about:blank'); // leaving writes what is waiting to be saved
await open('&keep=1');
const old = await page.evaluate(() => ({ n: window.__ring().stones.length, log: !!window.__logStore.getState().logs['by-the-stone'] }));
check('a build older than the ring is left alone', old.log && old.n < beside.n, { before: beside.n, ...old });

// A torch, and a player, from before the stones: both keep their place.
await saved();
const spots = await page.evaluate(() => {
  for (const k of Object.keys(localStorage)) if (k.startsWith('vc-stones-v1') || k.startsWith('vc-logs-v1')) localStorage.removeItem(k);
  const [a, b] = window.__ring().stones.filter((s) => !s.fallen), k = Object.keys(localStorage).find((n) => n.startsWith('vc-objects-v1'));
  return { torch: { x: a.x, y: a.y, z: a.z }, me: { x: b.x, z: b.z }, key: k ?? null };
});
await page.goto('about:blank');
await page.addInitScript((torch) => {
  const { __torch } = window; if (__torch) return;
  window.__torch = true;
  if (location.search.includes('torch')) localStorage.setItem('vc-objects-v1-1337:DEFAULT', JSON.stringify({ items: [], entities: [{ id: 'old-torch', type: 'torch', p: [torch.x, torch.y, torch.z] }] }));
}, spots.torch);
await open(`&keep=1&torch=1&at=${spots.me.x},${spots.me.z}`);
await page.waitForTimeout(1500);
const kept = await page.evaluate(({ torch, me }) => {
  const has = (o) => window.__stoneRings.found().some((r) => r.stones.some((s) => Math.hypot(s.x - o.x, s.z - o.z) < 0.01));
  const p = window.__vcTest.player(), g = window.__stoneRings.found().flatMap((r) => r.stones).find((o) => Math.hypot(o.x - me.x, o.z - me.z) < 0.01);
  return { atTorch: has(torch), atMe: has(me), player: g && { off: +Math.hypot(p.x - g.x, p.z - g.z).toFixed(2), up: +(p.y - g.y).toFixed(2), tall: +g.tall.toFixed(2) } };
}, spots);
check('a torch from before keeps its place', !kept.atTorch, kept);
check('nobody wakes up inside a stone', !kept.atMe, kept);
await shot('woke');

// Small old things at their feet: one is taken up, is written down, and stays gone; the other stays where it is.
const lying = () => page.evaluate(() => window.__finds.lying().map((f) => `${f.spot} ${f.kind}`));
await saved();
await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('vc-stones-v1') || k.startsWith('vc-objects-v1')) localStorage.removeItem(k); });
await page.goto('about:blank');
await open('&keep=1');
await page.waitForFunction(() => window.__finds.lying().length > 0, null, { timeout: 20000 });
const were = await lying();
/** How far each find stands off the drawn ground (cm). */
const offGround = () => page.evaluate(() => window.__finds.lying().map((f) => { const p = f.at.position; return +((p.y - window.__vcDebug.rayDown(p.x, p.y + 9, p.z, 25)) * 100).toFixed(1); }));
const flat = (cm) => cm.length > 0 && cm.every((v) => v > 0 && v < 4);
const lain = await offGround();
check('finds lie on the ground', flat(lain), lain);
await page.evaluate(async () => {
  const t = window.__vcTest, p = window.__finds.lying()[0].at.position;
  await t.goto(p.x + 1, p.z + 1); t.lookAt(p.x, p.y, p.z); await t.wait(1500);
});
for (let i = 0; i < 3; i++) await page.evaluate(async () => { await window.__vcTest.click('left', 60); await window.__vcTest.wait(1500); });
const blows = await offGround();
check('and still do where it was dug', flat(blows), blows);
await page.evaluate(async () => { const t = window.__vcTest, p = window.__finds.lying()[0].at.position; t.lookAt(p.x, p.y, p.z); await t.wait(600); });
await shot('find');
await page.evaluate(async () => { const t = window.__vcTest; await t.key('KeyQ', 60); await t.wait(120); });
check('not seen twice while it flies', (await lying()).length === were.length - 1);
await shot('find-taken');
await page.waitForTimeout(2600);
const left = await lying(), pack = await page.evaluate(() => window.__vcTest.state?.().inventory ?? null);
const written = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('vc-journal-v1')).flatMap((k) => JSON.parse(localStorage[k])).filter((n) => n.spot).map((n) => `${n.spot} ${n.page}`));
check('a find is taken up and written down', written.length === 1 && written[0] === were[0] && !left.includes(were[0]), { were, left, written, pack });
await page.goto('about:blank');
await open('&keep=1');
await page.waitForTimeout(2500);
const later = await lying();
check('it stays gone, the other still lies there', JSON.stringify(later) === JSON.stringify(were.slice(1)), later);

// A ring on a slope: its finds lie well above its middle.
await page.goto('about:blank');
await open('&world=LUSH&seed=5');
await page.waitForFunction(() => window.__finds.lying().length > 0, null, { timeout: 20000 });
await page.waitForTimeout(1500);
const steep = await offGround();
check('finds lie on the ground on a slope as well', flat(steep), steep);

check('no errors', errors.length === 0, errors.slice(0, 4));
await browser.close();
process.exit(results.every(Boolean) ? 0 : 1);
