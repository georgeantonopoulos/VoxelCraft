#!/usr/bin/env node
/**
 * A bed, with real clicks: cut on the bench, carried into the cabin, set down, refused by day and without a roof, slept in at night.
 *   node scripts/check-bed.mjs <out dir> <address of the game> [seed]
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
const run = (js) => page.evaluate(`(async () => { const t = window.__vcTest, L = window.__logStore, S = window.__sleep; ${js} })()`);
const shot = (name) => page.screenshot({ path: `${out}/bed-${name}.png` });
const right = async (then = 700) => { await page.mouse.click(640, 360, { button: 'right' }); await page.waitForTimeout(then); };
const text = () => page.evaluate(() => document.body.innerText);
const bedNow = () => run(`const w = Object.values(L.getState().logs).find((l) => l.kind === 'bed'); return w ? { id: w.id, state: w.state, position: w.position } : null;`);

await page.goto(`${base}/?test=hut&seed=${seed}&time=live`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 });
await page.evaluate(() => window.__vcTest.ready());

// On the bench outside.
await run(`
  __materials.setState({ fibre: 3 });
  const c = __hut.center, x = c.x + 0.4, z = c.z + 5.6, y = t.groundAt(x, z);
  t.give('saw', 'flintaxe');
  L.getState().addLogs([
    { id: 'the-bench', kind: 'bench', state: 'placed', length: 1.7, radius: 0.34, bark: '#5b4a38', position: [x, y + 0.45, z], rotation: [0.5, 0.5, 0.5, 0.5] },
    { id: 'the-log', kind: 'log', state: 'loose', length: 2.4, radius: 0.18, bark: '#5b4a38', position: [x, y + 1.2, z + 3], rotation: [0, 0, 0, 1] },
  ]);
  await t.goto(x, z + 1.7); await t.wait(600);
  L.getState().pickUp('the-log');
  const at = L.getState().logs['the-bench'].position; t.lookAt(at[0], at[1] + 0.4, at[2]); await t.wait(500);`);
await right(1500);
const tile = page.getByRole('button', { name: /^Bed/ });
const offered = await tile.count() === 1;
check('a log on the bench can become a bed', offered);
if (!offered) { await shot('no-bench'); await b.close(); process.exit(1); }
await tile.click();
await page.waitForTimeout(500);
check('with too little grass it says what is missing', (await text()).includes('3 / 8'));
await run('__materials.setState({ fibre: 9 }); await t.wait(1200);');
await shot('bench');
await page.locator('.menu-back').last().locator('xpath=following-sibling::button[1]').click();
await page.waitForTimeout(1500);
const made = await bedNow();
check('it is made, and the grass is used', !!made && await run('return __materials.getState().fibre === 1;'), JSON.stringify(made));
await page.keyboard.press('Escape');
await page.waitForTimeout(500);
await shot('made');

// Out in the open first: by night too it wants a roof.
await run(`L.getState().pickUp('${made?.id}'); const c = __hut.center; await t.goto(c.x + 3, c.z + 9); t.look(180, -25); await t.wait(700);`);
await shot('ghost');
await right(900);
check('a right click sets it on its feet', (await bedNow())?.state === 'placed');
await run(`const w = L.getState().logs['${made?.id}'].position; await t.goto(w[0], w[2] + 1.5); await t.wait(400); t.lookAt(w[0], w[1] + 0.15, w[2]); await t.wait(400);`);
await shot('open');
await right(500);
for (let i = 0; i < 20 && !(await text()).includes('not tired'); i++) await page.waitForTimeout(250);
check('by day one is not tired', (await text()).includes('not tired') && !(await run('return S.asleep();')));
await run('S.dusk(); await t.wait(900);');
await right(500);
check('without a roof nobody sleeps', (await text()).includes('needs a roof') && !(await run('return S.asleep();')));

// Into the cabin.
await run(`L.getState().pickUp('${made?.id}'); const c = __hut.center; await t.goto(c.x + 0.3, c.z + 0.75); t.lookAt(c.x + 0.05, t.groundAt(c.x, c.z), c.z - 0.6); await t.wait(700);`);
await shot('ghost-in-hut');
await right(900);
const inside = await bedNow();
const off = await run(`const c = __hut.center, w = L.getState().logs['${made?.id}'].position; return Math.hypot(w[0] - c.x, w[2] - c.z);`);
check('it finds its place in the cabin', inside?.state === 'placed' && off < 1.1, JSON.stringify(inside));
await run(`const w = L.getState().logs['${made?.id}'].position; t.lookAt(w[0], w[1] + 0.15, w[2]); await t.wait(500);`);
await shot('in-hut');
const before = await run('return { tired: S.isNight(), look: S.look() };');
check('it is evening', before.tired);
await run(`t.give('torch:2'); await t.wait(200); for (let n = 1; n <= 12 && t.state().selected !== 'torch'; n++) { t.select(n); await t.wait(30); } await t.wait(900);`);
check('a torch is in the hand', await run(`return t.state().selected === 'torch';`));
await right(1000);
await shot('lying-down');
check('one lies down', await run('return S.asleep();'));
check('the torch stays in the hand', await run(`return t.state().selected === 'torch';`));
await page.keyboard.down('KeyW');
await page.waitForTimeout(2200);
await page.keyboard.up('KeyW');
await shot('shut');
await right(200);
check('nothing is set down asleep', await run(`return t.state().selected === 'torch';`));
check('the lids are shut', await run(`return document.querySelector('[data-asleep="true"]') !== null;`));
await page.waitForFunction(() => window.__sleep.age() > 7.7, null, { timeout: 60000 });
await shot('waking');
await page.waitForFunction(() => !window.__sleep.asleep(), null, { timeout: 60000 });
await page.waitForTimeout(600);
await shot('morning');
const after = await run('return { tired: S.isNight(), sun: S.sun(), look: S.look() };');
check('it is morning, and the sun is up', !after.tired && after.sun > 0.1 && after.sun < 0.4, JSON.stringify(after));
check('one looks where one looked before', after.look.every((v, i) => Math.abs(v - before.look[i]) < 0.02));
await right(500);
check('and is not tired any more', (await text()).includes('not tired'));
await b.close();
console.log(faults ? `${faults} faults` : 'a bed can be made and slept in');
process.exit(faults ? 1 : 0);
