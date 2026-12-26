#!/usr/bin/env node
/**
 * What is made for a wall: the knotted hanging and the antlers, hung on the cabin with real clicks, and down again with Q.
 * (That the stump makes them is in check-stump.mjs.)
 *   node scripts/check-hangings.mjs <out dir> <address of the game> [seed]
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
const shot = (name) => page.screenshot({ path: `${out}/hang-${name}.png` });
const hold = (item) => run(`for (let n = 1; n <= __inventoryStore.getState().inventorySlots.length && t.state().selected !== '${item}'; n++) { t.select(n); await t.wait(30); } await t.wait(500); return t.state().selected === '${item}';`);
const hung = () => run(`return [...__worldStore.getState().entities.values()].filter((e) => e.type === 'hanging' || e.type === 'antlers').map((e) => ({ type: e.type, held: e.held, at: [e.position.x, e.position.y, e.position.z] }));`);

await page.goto(`${base}/?test=hut&seed=${seed}&time=10`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 });
await page.evaluate(() => window.__vcTest.ready());
const wall = await run(`t.give('hanging', 'antlers'); const w = L.getState().logs['hut-16'].position; await t.goto(w[0] + 1.7, w[2]); await t.wait(1500); return w;`);

/** Looks at a place on the wall: so far up from its fourth log and so far along it. */
const look = (up, along) => run(`t.lookAt(${wall[0]} + 0.2, ${wall[1] + up}, ${wall[2] + along}); await t.wait(500);`);
for (const [item, along] of [['hanging', -0.45], ['antlers', 0.5]]) {
  check(`${item}: in the hand`, await hold(item));
  await shot(`held-${item}`);
  await look(0.5, along);
  await page.mouse.click(640, 360, { button: 'right' });
  await page.waitForTimeout(700);
  const one = (await hung()).find((e) => e.type === item);
  check(`${item}: hangs flat on the wall`, one?.held === 'side' && one.at[0] - wall[0] < 0.3, JSON.stringify(one));
}
await page.waitForTimeout(5000);
check('both stay there', (await hung()).length === 2);
await run('t.select(1);');
await look(0.4, 0);
await shot('wall');
await run(`await t.goto(${wall[0] + 1.05}, ${wall[2] - 1.0}); await t.wait(1200);`);
await look(0.35, -0.45);
await shot('near-hanging');
await run(`await t.goto(${wall[0] + 1.05}, ${wall[2] + 1.0}); await t.wait(1200);`);
await look(0.4, 0.5);
await shot('near-antlers');
await page.keyboard.press('q');
await page.waitForTimeout(1500);
check('Q takes the antlers down again', (await hung()).length === 1 && await hold('antlers'), JSON.stringify(await hung()));
// Over the door, where the wall ends below: on the log, not under it.
const lintel = await run(`const S = __hut.S.map((id) => L.getState().logs[id]).filter((l) => l.length > 2.5).sort((a, b) => a.position[1] - b.position[1])[0], d = L.getState().logs[__hut.door].position; await t.goto(d[0], S.position[2] + 2.2); await t.wait(1500); t.lookAt(d[0], S.position[1], S.position[2]); await t.wait(500); return S.position;`);
await page.mouse.click(640, 360, { button: 'right' });
await page.waitForTimeout(900);
const over = (await hung()).find((e) => e.type === 'antlers');
check('antlers hang over the door', over?.held === 'side' && over.at[2] > lintel[2] + 0.05, JSON.stringify([over, lintel]));
await shot('over-door');
await b.close();
console.log(faults ? `${faults} faults` : 'things can be hung on a wall');
process.exit(faults ? 1 : 0);
