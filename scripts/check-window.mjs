#!/usr/bin/env node
/**
 * A window, with real clicks: cut on the bench, taken up, set into the cabin's wall, and written into the save.
 *   node scripts/check-window.mjs <out dir> <address of the game> [seed]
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
const shot = (name) => page.screenshot({ path: `${out}/window-${name}.png` });
const right = async (then = 700) => { await page.mouse.click(640, 360, { button: 'right' }); await page.waitForTimeout(then); };

await page.goto(`${base}/?test=hut&seed=${seed}`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 });
await page.evaluate(() => window.__vcTest.ready());

// The cabin's own window comes out of its hole; a bench and a plank stand outside.
const hole = await run(`const id = __hut.window, w = L.getState().logs[id]; window.__hole = w?.position; L.getState().removeLogs([id]); return w ? w.position : null;`);
check('the cabin has a window', !!hole);
await run(`
  __materials.setState({ glass: 1 });
  const c = __hut.center, x = c.x + 0.4, z = c.z + 5.6, y = t.groundAt(x, z);
  L.getState().addLogs([
    { id: 'the-bench', kind: 'bench', state: 'placed', length: 1.6, radius: 0.3, bark: '#5b4a38', position: [x, y + 0.45, z], rotation: [0, 0, 0, 1] },
    { id: 'the-board', kind: 'plank', state: 'loose', length: 1.48, radius: 0.13, bark: '#5b4a38', position: [x, y + 1.2, z + 3], rotation: [0, 0, 0, 1] },
  ]);
  await t.goto(x, z + 1.6); await t.wait(600);
  L.getState().pickUp('the-board');
  const at = L.getState().logs['the-bench'].position; t.lookAt(at[0], at[1] + 0.4, at[2]); await t.wait(500);`);
await shot('before-bench');
await right(1500);
await shot('bench-opened');
const tile = page.getByRole('button', { name: /^Window/ });
const offered = await tile.count() === 1;
check('a plank on the bench can become a window', offered);
if (!offered) { await b.close(); process.exit(1); }
await tile.click();
await page.waitForTimeout(400);
check('with one lump of glass it says what is missing', /1 \/ 2/.test(await page.evaluate(() => document.body.innerText)));
await shot('one-glass');
await run('__materials.setState({ glass: 2 }); await t.wait(300);');
await shot('bench');
await page.locator('.menu-back').last().locator('xpath=following-sibling::*[1]').click();
await page.waitForTimeout(1500);
const made = await run(`const w = Object.values(L.getState().logs).find((l) => l.kind === 'window'); return w ? { id: w.id, state: w.state, glass: __materials.getState().glass } : null;`);
check('it is made, and the glass is used', made?.glass === 0, JSON.stringify(made));
await page.keyboard.press('Escape');
await page.waitForTimeout(500);

// Into the wall, from outside.
await run(`L.getState().pickUp('${made?.id}'); const h = window.__hole; await t.goto(h[0], h[2] - 2.1); t.lookAt(h[0], h[1] - 0.42, h[2] - 0.08); await t.wait(700);`);
await shot('ghost');
await right(900);
const set = await run(`const w = L.getState().logs['${made?.id}'], h = window.__hole; return { state: w.state, off: Math.hypot(w.position[0] - h[0], w.position[1] - h[1], w.position[2] - h[2]), length: w.length, radius: w.radius };`);
check('a right click sets it into the hole', set.state === 'placed' && set.off < 0.03, JSON.stringify(set));
await page.waitForTimeout(800);
await shot('set');
check('it stays there', await run(`return L.getState().logs['${made?.id}'].state === 'placed';`));
await b.close();
console.log(faults ? `${faults} faults` : 'a window can be made and set');
process.exit(faults ? 1 : 0);
