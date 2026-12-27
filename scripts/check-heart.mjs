#!/usr/bin/env node
/**
 * The end of the way, with real clicks: the Heart does nothing before seven hollows are awake, then takes
 * one Lumina plant at each of its seven roots, wakes, is solid, and is still awake after coming back.
 *   node scripts/check-heart.mjs <out dir> <address of the game> [seed] [land]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [out, base, seed = 1337, land = 'DEFAULT'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] });
const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
let faults = 0;
page.on('pageerror', (e) => { faults++; console.log('error', String(e).slice(0, 300)); });
page.on('console', (m) => { if (m.type() === 'error') { faults++; console.log('console error', m.text().slice(0, 300)); } });
const check = (what, ok, more = '') => { if (!ok) faults++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more === '' ? '' : `: ${more}`}`); };
const run = (js) => page.evaluate(`(async () => { const t = window.__vcTest, H = window.__heart, G = window.__groveStore; ${js} })()`);
const shot = (name) => page.screenshot({ path: `${out}/heart-${name}.png` });
const open = async (more = '') => {
  await page.goto(`${base}/?test=heart&seed=${seed}&world=${land}&time=10${more}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 });
  await page.evaluate(() => window.__vcTest.ready());
  await page.waitForFunction(() => window.__heart, null, { timeout: 30000 });
};
/** Stands before a root and sets a plant down there with a right click. */
const give = async (v) => {
  await run(`const [x, y, z] = H.root(${v}), a = H.at, d = Math.hypot(x - a.x, z - a.z), k = Math.min(1, 13 / d) * 0.92;
    const px = a.x + (x - a.x) * k, pz = a.z + (z - a.z) * k, out = 1 + 2.6 / (d * k);
    await t.goto(a.x + (px - a.x) * out, a.z + (pz - a.z) * out);
    for (let n = 1; n <= 12 && t.state().selected !== 'flora'; n++) { t.select(n); await t.wait(30); }
    t.lookAt(px, t.groundAt(px, pz), pz); await t.wait(700);`);
  await page.mouse.click(640, 360, { button: 'right' });
  await page.waitForTimeout(2600);
};
const lit = () => run('return H.state().lit.length;');

await open();
await run(`t.give('flora:9'); await t.wait(400);`);
await shot('dead');
await give(0);
check('before seven hollows nothing stirs', (await lit()) === 0);
check('and it says why', await page.evaluate(() => document.body.innerText.includes('listening for seven hollows')));
await shot('too-early');

await run('H.hollows(7); await t.wait(3500);');
check('with seven awake the compass points to it', (await run('return G.getState().compass?.kind;')) === 'heart', JSON.stringify(await run('return G.getState().compass;')));
check('the plant that lay there is taken', (await lit()) === 1);
for (let v = 1; v < 7; v++) {
  await give(v);
  check(`root ${v + 1} takes its light`, (await lit()) === v + 1, `${await lit()} lit`);
  if (v === 3) await shot('four');
}
await run('const a = H.at; await t.goto(a.x + 14, a.z + 17); t.lookAt(a.x, a.y + 9, a.z);');
await page.waitForTimeout(8000);
await shot('threads');
await page.waitForFunction(() => window.__heart.state().woken > 0, null, { timeout: 40000 }).catch(() => {});
check('a while after the last it wakes', (await run('return H.state().woken;')) > 0);
await page.waitForTimeout(3000);
const said = await page.evaluate(() => document.body.innerText);
check('the player is told', /The Heart|Path complete|page for your book/i.test(said));
await page.waitForTimeout(14000);
await shot('waking');
await page.waitForFunction(() => window.__heart.state().grown >= 1, null, { timeout: 60000 });
await shot('awake');
check('colour is back', (await run('return G.getState().vitality;')) === 1);
check('the path is walked', await run(`return G.getState().progression.stats.heartWoken === 1;`));

// Solid: walk straight at it.
await run('const a = H.at; await t.goto(a.x + 9, a.z + 9); t.lookAt(a.x, a.y + 2, a.z); await t.wait(1200);');
await page.keyboard.down('KeyW'); await page.waitForTimeout(5000); await page.keyboard.up('KeyW');
const near = await run('const p = t.player(); return Math.hypot(p.x - H.at.x, p.z - H.at.z);');
check('one cannot walk through it', near > 1.5, `${near.toFixed(1)} m from its middle`);
await shot('at-the-bark');

await page.waitForTimeout(2500);
await open('&keep');
const back = await run('return H.state();');
check('coming back it is awake and in leaf', back.woken > 0 && back.grown === 1, JSON.stringify({ woken: back.woken, grown: back.grown }));
await page.waitForTimeout(3000);
await shot('back');
console.log(faults ? `${faults} faults` : 'all fine');
await b.close();
process.exit(faults ? 1 : 0);
