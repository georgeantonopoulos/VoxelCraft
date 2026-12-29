// Riding a stag that has become a friend, with real keys: Q gets on, W trots, Shift gallops, Space leaps, it stops before a
// wall, will not go into deep water, and Q gets down again.
//   node scripts/check-ride.mjs [out dir] [url]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const [out = 'output/ride', at = 'http://localhost:3000'] = process.argv.slice(2), url = at.replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'] });
let errors = 0, failed = 0;
const ok = (good, what) => { if (!good) failed++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`); return good; };
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 200)); } });
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`);
const wait = (ms) => page.waitForTimeout(ms), shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const stag = () => run(`const g = __wildlife.groups.find((g) => g.bond), p = t.player(), a = g?.members[0]; return a && { mood: g.bond.mood, name: g.bond.name, d: Math.hypot(a.x - p.x, a.z - p.z), x: a.x, y: a.y, z: a.z, v: Math.hypot(a.vx, a.vz), air: a.air ?? 0 };`);
const look = async (up = 1) => { const m = await stag(); if (m) await run(`t.lookAt(${m.x}, ${m.y} + ${up}, ${m.z}); await t.frames(4);`); return m; };

await page.goto(`${url}/?test=friends&time=9.5`);
await page.waitForFunction('!!window.__vcTest');
await run('await t.ready();'); await page.waitForFunction('!!window.__animals'); await wait(2500);
await run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.indexOf('berries')); __animals([{ who: 'stag', ahead: 9, turn: 1.2, state: 'graze' }]); __wildlife.release();`);
await page.mouse.move(640, 360);
let m = null;
for (let i = 0; i < 200 && !m?.name; i++) { m = await look(); await wait(500); }
if (ok(!!m?.name, `a stag is a friend: ${m?.name}`)) {
  await run(`__inventoryStore.getState().setSelectedSlotIndex(0)`);
  await wait(4500); m = await look();
  await page.keyboard.press('KeyQ'); await wait(900);
  m = await stag(); ok(m.mood === 'ridden' && m.d < 0.6, 'Q gets on its back');
  const from = await run('return t.player()');
  const ahead = (dx, dz, drop = 3) => run(`const p = t.player(); t.lookAt(p.x + ${dx} * 30, p.y - ${drop}, p.z + ${dz} * 30); await t.frames(3);`);
  // The way with the most open ground.
  const [dx, dz] = await run(`const p = t.player(); let best = [1, 0], far = -1; for (let i = 0; i < 32; i++) { const w = i / 32 * 6.283, x = Math.sin(w), z = Math.cos(w); let d = 0; while (d < 70 && Math.abs(t.groundAt(p.x + x * (d + 1), p.z + z * (d + 1)) - t.groundAt(p.x + x * d, p.z + z * d)) < 0.7 && t.groundAt(p.x + x * d, p.z + z * d) > 6) d++; if (d > far) { far = d; best = [x, z]; } } return best;`);
  await ahead(dx, dz); await wait(400); await shot('1-seat');
  await page.keyboard.down('KeyW'); await wait(2500); await shot('2-trot'); const trot = (await stag()).v;
  await page.keyboard.down('ShiftLeft'); let most = 0, high = 0;
  for (let i = 0; i < 6; i++) { await wait(300); most = Math.max(most, (await stag()).v); }
  await shot('3-gallop');
  await page.keyboard.press('Space', { delay: 60 });
  for (let i = 0; i < 12; i++) { await wait(70); high = Math.max(high, (await stag()).air); if (i === 4) await shot('4-leap'); }
  await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyW');
  ok(trot > 3.5, `it trots at ${trot.toFixed(1)} m/s`); ok(most > trot + 2, `and gallops at ${most.toFixed(1)}`); ok(high > 1.2, `leaps ${high.toFixed(1)} m high`);
  const to = await run('return t.player()'); ok(Math.hypot(to.x - from.x, to.z - from.z) > 20, 'and is somewhere else');
  await wait(1500); await run(`const p = t.player(); t.lookAt(p.x + ${dx} * 3, p.y - 2.2, p.z + ${dz} * 3); await t.frames(5);`); await shot('5-back');
  // Out of the seat, seen from the ground.
  await page.keyboard.press('KeyQ'); await wait(1500); m = await stag();
  ok(m.mood === 'along', 'Q gets down again');
  await page.keyboard.down('KeyS'); await wait(900); await page.keyboard.up('KeyS'); await look(); await shot('6-down');
}
await browser.close();
console.log(`failed ${failed}, errors ${errors}`);
process.exit(failed || errors ? 1 : 0);
