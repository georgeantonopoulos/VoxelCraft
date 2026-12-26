#!/usr/bin/env node
/**
 * A shelf, with real clicks: cut on the bench, hung on the cabin's wall, things put on it, and all of it down when the wall goes.
 *   node scripts/check-shelf.mjs <out dir> <address of the game> [seed]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [out, base, seed = 1337] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] });
const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
let faults = 0;
page.on('pageerror', (e) => { faults++; console.log('error', String(e).slice(0, 300)); });
page.on('console', (m) => { if (m.type() === 'error') { faults++; console.log('console error', m.text().slice(0, 300)); } });
const check = (what, ok, more = '') => { if (!ok) faults++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more === '' ? '' : `: ${more}`}`); };
const run = (js) => page.evaluate(`(async () => { const t = window.__vcTest, L = window.__logStore; ${js} })()`);
const shot = (name) => page.screenshot({ path: `${out}/shelf-${name}.png` });
const right = async (then = 900) => { await page.mouse.click(640, 360, { button: 'right' }); await page.waitForTimeout(then); };
const hold = (item) => run(`for (let n = 1; n <= __inventoryStore.getState().inventorySlots.length && t.state().selected !== '${item}'; n++) { t.select(n); await t.wait(30); } await t.wait(300); return t.state().selected === '${item}';`);
const shelf = () => run(`const s = Object.values(L.getState().logs).find((l) => l.kind === 'shelf'); return s ? { id: s.id, state: s.state, position: s.position, rotation: s.rotation, length: s.length } : null;`);

await page.goto(`${base}/?test=hut&seed=${seed}&time=10`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 });
await page.evaluate(() => window.__vcTest.ready());

await run(`
  t.give('saw', 'flintaxe', 'stone:2', 'glasslamp');
  const c = __hut.center, x = c.x + 0.4, z = c.z + 5.6, y = t.groundAt(x, z);
  L.getState().addLogs([
    { id: 'the-bench', kind: 'bench', state: 'placed', length: 1.7, radius: 0.34, bark: '#5b4a38', position: [x, y + 0.45, z], rotation: [0.5, 0.5, 0.5, 0.5] },
    { id: 'the-board', kind: 'plank', state: 'loose', length: 1.2, radius: 0.13, bark: '#5b4a38', position: [x, y + 1.2, z + 3], rotation: [0, 0, 0, 1] },
  ]);
  await t.goto(x, z + 1.7); await t.wait(600);
  L.getState().pickUp('the-board');
  const at = L.getState().logs['the-bench'].position; t.lookAt(at[0], at[1] + 0.4, at[2]); await t.wait(500);`);
await right(1500);
const tile = page.getByRole('button', { name: /^Shelf/ });
if (await tile.count() !== 1) { check('the bench offers a shelf', false); await shot('no-bench'); await b.close(); process.exit(1); }
await tile.click();
await page.waitForTimeout(1500);
await shot('cut');
await page.locator('.menu-back').last().locator('xpath=following-sibling::*[1]').click();
await page.waitForTimeout(1200);
const made = await shelf();
check('it is made', !!made, JSON.stringify(made));
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
if (!made) { await b.close(); process.exit(1); }
await run(`const s = L.getState().logs['${made.id}']; if (s.state !== 'carried') L.getState().pickUp('${made.id}');`);

// The longest lying log about breast high, seen square on from outside.
const wall = await run(`
  const c = __hut.center, up = (q) => { const [x, y, z, w] = q; return [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)]; };
  const logs = Object.values(L.getState().logs).filter((l) => l.state === 'placed' && (l.kind ?? 'log') === 'log' && Math.abs(up(l.rotation)[1]) < 0.2 && l.length > 2.5);
  const fit = logs.map((l) => { const a = up(l.rotation), o = [a[2], -a[0]], s = Math.sign((l.position[0] - c.x) * o[0] + (l.position[2] - c.z) * o[1]) || 1; return { id: l.id, at: l.position, out: [o[0] * s, o[1] * s], high: l.position[1] - t.groundAt(l.position[0] + o[0] * s, l.position[2] + o[1] * s) }; });
  fit.sort((p, q) => Math.abs(p.high - 1.2) - Math.abs(q.high - 1.2));
  const w = fit[0]; await t.goto(w.at[0] + w.out[0] * 1.9, w.at[2] + w.out[1] * 1.9); await t.wait(1500); t.lookAt(w.at[0], w.at[1] - 0.05, w.at[2]); await t.wait(700); return w;`);
await shot('ghost');
await right();
let hung = await shelf();
check('a right click hangs it on the wall', hung.state === 'placed', JSON.stringify({ hung, wall }));
await page.waitForTimeout(1500);
await shot('hung');
check('it stays there', (await shelf()).state === 'placed');
hung = await shelf();

// Things on it: seen from above.
const aim = (along) => run(`const s = L.getState().logs['${made.id}'].position, o = ${JSON.stringify(wall.out)}, a = [-o[1], o[0]]; await t.goto(s[0] + o[0] * 1.1, s[2] + o[1] * 1.1); await t.wait(1200); t.lookAt(s[0] + a[0] * ${along}, s[1] + 0.016, s[2] + a[1] * ${along}); await t.wait(500);`);
await aim(-0.3);
check('a stone is in the hand', await hold('stone'));
await right(1800);
const near = () => run(`const s = L.getState().logs['${made.id}'].position; return [...(window.__itemBodies ?? new Map())].map(([, get]) => (typeof get === 'function' ? get() : get)).filter(Boolean).map((p) => p.translation ? p.translation() : p).filter((p) => Math.hypot(p.x - s[0], p.z - s[2]) < 0.8).map((p) => p.y - s[1]);`);
const stones = await near();
check('the stone lies on the shelf', stones.length === 1 && stones[0] > 0 && stones[0] < 0.2, JSON.stringify(stones));
await aim(0.3);
check('a lamp is in the hand', await hold('glasslamp'));
await right(1500);
const lamp = () => run(`return [...window.__worldStore.getState().entities.values()].filter((e) => e.type === 'glasslamp').map((e) => ({ y: (e.bodyRef?.current?.translation() ?? e.position).y - ${hung.position[1]}, held: e.held }));`);
const lit = await lamp();
check('the lamp stands on the shelf', lit.length === 1 && lit[0].y > 0 && lit[0].y < 0.4 && lit[0].held === 'ground', JSON.stringify(lit));
await run(`const s = L.getState().logs['${made.id}'].position, o = ${JSON.stringify(wall.out)}; await t.goto(s[0] + o[0] * 1.6 - o[1] * 0.8, s[2] + o[1] * 1.6 + o[0] * 0.8); await t.wait(300); t.lookAt(s[0], s[1], s[2]); await t.wait(800);`);
await shot('things');

// The shelf taken away: what stood on it comes down.
await aim(0);
await run(`const s = L.getState().logs['${made.id}'].position; t.lookAt(s[0] + ${wall.out[0]} * 0.12, s[1], s[2] + ${wall.out[1]} * 0.12); await t.wait(400);`);
await page.keyboard.press('q');
// As long as a busy computer takes, not a fixed time.
for (let i = 0; i < 40; i++) { await page.waitForTimeout(500); if ((await shelf()).state === 'carried' && (await near()).every((y) => y < -0.3) && (await lamp()).every((e) => e.y < -0.3)) break; }
check('Q takes it down', (await shelf()).state === 'carried', (await shelf()).state);
const after = await near();
check('the stone fell', after.every((y) => y < -0.3), JSON.stringify(after));
const gone = await lamp();
check('the lamp did not stay in the air', gone.every((e) => e.y < -0.3), JSON.stringify(gone));
await shot('taken');
await b.close();
console.log(faults ? `${faults} faults` : 'a shelf can be made, hung and used');
process.exit(faults ? 1 : 0);
