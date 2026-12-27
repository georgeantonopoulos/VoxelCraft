#!/usr/bin/env node
/**
 * A gable, with real clicks: two cut from a log on the bench, one taken up and set between the cabin's wall and its roof.
 *   node scripts/check-gable.mjs <out dir> <address of the game> [seed]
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
const shot = (name) => page.screenshot({ path: `${out}/gable-${name}.png` });
const right = async (then = 700) => { await page.mouse.click(640, 360, { button: 'right' }); await page.waitForTimeout(then); };

await page.goto(`${base}/?test=hut&seed=${seed}`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 });
await page.evaluate(() => window.__vcTest.ready());

// The cabin's own gable comes out again; a bench and a log stand outside.
const hole = await run(`const g = L.getState().logs[__hut.gables[0]]; window.__own = g; return g ? { state: g.state, length: g.length, radius: g.radius, peak: g.peak } : null;`);
check('the cabin has a gable', hole?.state === 'placed' && hole.radius > 0.8, JSON.stringify(hole));
const outside = `const o = window.__own.position, c = __hut.center; t.fly(true); t.teleport(o[0] + (o[0] - c.x) * 2.4, o[1] + 0.5, o[2] + 1.6); await t.frames(5); t.lookAt(o[0], o[1], o[2]); await t.wait(900);`;
await run(outside);
await shot('cabin');
await run(`
  t.fly(false);
  L.getState().removeLogs([__hut.gables[0]]);
  const c = __hut.center, x = c.x + 0.4, z = c.z + 5.6, y = t.groundAt(x, z);
  L.getState().addLogs([
    { id: 'the-bench', kind: 'bench', state: 'placed', length: 1.6, radius: 0.3, bark: '#5b4a38', position: [x, y + 0.45, z], rotation: [0, 0, 0, 1] },
    { id: 'the-log', kind: 'log', state: 'loose', length: 1.48, radius: 0.2, bark: '#5b4a38', position: [x, y + 1.2, z + 3], rotation: [0, 0, 0, 1] },
  ]);
  await t.goto(x, z + 1.6); await t.wait(600);
  L.getState().pickUp('the-log');
  const at = L.getState().logs['the-bench'].position; t.lookAt(at[0], at[1] + 0.4, at[2]); await t.wait(500);`);
await right(1500);
const tile = page.getByRole('button', { name: /^Two gables/ });
const offered = await tile.count() === 1;
check('a log on the bench can become two gables', offered);
if (!offered) { await shot('bench'); await b.close(); process.exit(1); }
await tile.click();
await page.waitForTimeout(700);
await shot('bench');
await page.locator('.menu-back').last().locator('xpath=following-sibling::*[1]').click();
await page.waitForTimeout(1500);
const made = await run(`return Object.values(L.getState().logs).filter((l) => l.kind === 'gable' && l.state !== 'placed').map((l) => l.id);`);
check('both are made', made.length === 2, made.length);
await page.keyboard.press('Escape');
await page.waitForTimeout(500);
await shot('made');

// Not onto the grass.
await run(`L.getState().pickUp('${made[0]}'); await t.wait(200); const p = t.player(); t.lookAt(p.x + 2, t.groundAt(p.x + 2, p.z + 1), p.z + 1); await t.wait(500);`);
await right(500);
await shot('nowhere');
check('it does not stand in the grass', await run(`return L.getState().logs['${made[0]}'].state !== 'placed';`));
// From inside, standing on the floor of the cabin.
await run(`const c = __hut.center, o = window.__own; if (!L.getState().carriedId) L.getState().pickUp('${made[0]}'); await t.goto(c.x + 0.4, c.z); await t.wait(500); t.lookAt(o.position[0], o.position[1] - o.length / 2 - 0.15, o.position[2] + 0.2); await t.wait(700);`);
await shot('ghost');
await right(900);
const set = await run(`const w = L.getState().logs['${made[0]}'], h = window.__own; return { state: w.state, off: Math.hypot(w.position[0] - h.position[0], w.position[1] - h.position[1], w.position[2] - h.position[2]), length: w.length, radius: w.radius, peak: w.peak };`);
check('a right click closes the end of the house', set.state === 'placed' && set.off < 0.05, JSON.stringify(set));
await page.waitForTimeout(800);
await shot('set');
check('it stays there', await run(`return L.getState().logs['${made[0]}'].state === 'placed';`));
await b.close();
console.log(faults ? `${faults} faults` : 'a gable can be made and set');
process.exit(faults ? 1 : 0);
