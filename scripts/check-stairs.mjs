#!/usr/bin/env node
/**
 * Stairs, with real clicks and keys: cut from a log on the bench, set against a platform on posts, walked up and down,
 * and down they come when the platform goes.
 *   node scripts/check-stairs.mjs <out dir> <address of the game> [seed] [time]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [out, base, seed = 1337, time = 10] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] });
const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
let faults = 0;
page.on('pageerror', (e) => { faults++; console.log('error', String(e).slice(0, 300)); });
page.on('console', (m) => { if (m.type() === 'error') { faults++; console.log('console error', m.text().slice(0, 300)); } });
const check = (what, ok, more = '') => { if (!ok) faults++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more === '' ? '' : `: ${more}`}`); };
const run = (js) => page.evaluate(`(async () => { const t = window.__vcTest, L = window.__logStore; ${js} })()`);
const shot = (name) => page.screenshot({ path: `${out}/stairs-${name}.png` });
const right = async (then = 700) => { await page.mouse.click(640, 360, { button: 'right' }); await page.waitForTimeout(then); };

await page.goto(`${base}/?test=workbench&seed=${seed}&time=${time}&give=saw,flintaxe`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 });
await page.evaluate(() => window.__vcTest.ready());

// A platform on four posts, a bench beside it, and a log in the arms.
await run(`
  L.getState().removeLogs(Object.keys(L.getState().logs)); await t.wait(300);
  const p = t.player(), c = { x: p.x, z: p.z - 6 }, s = Math.SQRT1_2, g = (x, z) => t.groundAt(x, z), log = { bark: '#5b4a38', state: 'placed' };
  const corners = [[-1.2, -1.2], [-1.2, 1.2], [1.2, -1.2], [1.2, 1.2]].map(([x, z]) => [c.x + x, c.z + z]), top = Math.max(...corners.map(([x, z]) => g(x, z))) + 2.1, beam = top - 0.25;
  const pieces = corners.map(([x, z], k) => { const low = g(x, z) - 0.12, high = beam - 0.18; return { ...log, id: 'post' + k, kind: 'post', radius: 0.12, length: high - low, position: [x, (high + low) / 2, z], rotation: [0, 0, 0, 1] }; });
  // Beams along z (their +Y turned onto it), boards along x, face up.
  for (const x of [-1.2, 1.2]) pieces.push({ ...log, id: 'beam' + x, kind: 'log', radius: 0.18, length: 3, position: [c.x + x, beam, c.z], rotation: [s, 0, 0, s] });
  for (let k = 0; k < 11; k++) pieces.push({ ...log, id: 'board' + k, kind: 'plank', radius: 0.135, length: 3, position: [c.x, top - 0.035, c.z - 1.36 + k * 0.272], rotation: [0.5, 0.5, 0.5, -0.5].map((v, i) => [-0.5, -0.5, -0.5, 0.5][i]) });
  const x = p.x + 3.4, z = p.z, y = g(x, z);
  pieces.push({ ...log, id: 'the-bench', kind: 'bench', length: 1.7, radius: 0.34, position: [x, y + 0.45, z], rotation: [s, 0, 0, s].map((v, i) => [-0.5, 0.5, 0.5, 0.5][i]) });
  pieces.push({ ...log, id: 'the-log', kind: 'log', state: 'loose', length: 2.6, radius: 0.2, position: [x, y + 1.6, z + 3], rotation: [0, 0, 0, 1] });
  L.getState().addLogs(pieces);
  window.__deck = { c, top }; window.__bench = { x, z };
  await t.goto(x, z + 1.7); await t.wait(600);
  L.getState().pickUp('the-log');
  const at = L.getState().logs['the-bench'].position; t.lookAt(at[0], at[1] + 0.38, at[2]); await t.wait(600);`);
await shot('begin');
await right(1500);
const tile = page.getByRole('button', { name: /^Stairs/ });
const offered = await tile.count() === 1;
check('a log on the bench can become stairs', offered);
if (!offered) { await shot('bench'); await b.close(); process.exit(1); }
await tile.click();
await page.waitForTimeout(900);
await shot('bench');
await page.locator('.menu-back').last().locator('xpath=following-sibling::*[1]').click();
await page.waitForTimeout(1500);
const id = await run(`return L.getState().carriedId;`);
check('they are in the arms at once', id && await run(`return L.getState().logs['${id}'].kind === 'stairs';`));
if (await page.locator('.menu-back').count()) { await page.keyboard.press('Escape'); await page.waitForTimeout(500); }
await shot('arms');

// Not onto the grass, and a line that says where.
await run(`const p = t.player(); t.lookAt(p.x + 1.2, t.groundAt(p.x + 1.2, p.z + 2), p.z + 2); await t.wait(500);`);
await right(500);
await shot('nowhere');
check('they do not stand in the grass', await run(`return L.getState().logs['${id}'].state === 'carried';`));
// Too near they would come down on one's head: a word, and nothing else. By the foot one steps onto them, and is free.
const stand = async (off) => { await run(`const { c, top } = window.__deck; await t.goto(c.x + 0.3, c.z + 1.5 + ${off}); await t.wait(500); t.lookAt(c.x + 0.1, top - 0.03, c.z + 1.49); await t.wait(700);`); await right(700); return run(`return L.getState().logs['${id}'].state;`); };
for (const off of [0.5, 1.2]) check(`${off} m from the edge they stay in the arms`, await stand(off) === 'carried');
await shot('too-near');
for (const off of [1.9, 2.2, 2.5, 2.8]) {
  const state = await stand(off);
  if (state !== 'placed') { console.log(`     ${off} m from the edge: ${state}`); continue; }
  const a = await run(`return t.player();`);
  await page.keyboard.down('KeyS'); await page.waitForTimeout(700); await page.keyboard.up('KeyS');
  const b2 = await run(`return t.player();`);
  check(`set from ${off} m, one can walk off`, Math.hypot(b2.x - a.x, b2.z - a.z) > 1.2, Math.hypot(b2.x - a.x, b2.z - a.z).toFixed(2));
  await run(`L.getState().pickUp('${id}'); await t.wait(200);`);
}
// From the ground: the end of the boards over the beam.
await run(`const { c, top } = window.__deck; await t.goto(c.x + 0.3, c.z + 4.4); await t.wait(500); t.lookAt(c.x + 0.1, top - 0.03, c.z + 1.49); await t.wait(700);`);
await shot('ghost');
await right(900);
const set = await run(`const l = L.getState().logs['${id}']; return { state: l.state, length: l.length, rise: l.rise, at: l.position, head: l.position[1] + l.rise / 2 - window.__deck.top };`);
check('a right click sets them, up to the floor', set.state === 'placed' && Math.abs(set.head) < 0.03 && set.rise > 1.6, JSON.stringify(set));
await run(`await t.goto(window.__deck.c.x - 4.2, window.__deck.c.z + 5); const { c, top } = window.__deck; t.lookAt(c.x, top - 0.9, c.z + 2.4); await t.wait(900);`);
await shot('set');

// Up with the key alone, looking straight ahead, and down again backwards.
await run(`const { c, top } = window.__deck, l = L.getState().logs['${id}']; await t.goto(l.position[0], l.position[2] + l.length / 2 + 1); t.lookAt(l.position[0], top + 1.6, c.z - 1); await t.wait(500); window.__walk = []; window.__walking = setInterval(() => { const p = t.player(); window.__walk.push([p.y, p.z]); }, 16);`);
const from = await run(`return t.player();`);
await page.keyboard.down('KeyW'); await page.waitForTimeout(500); await shot('up');
await page.waitForFunction(() => window.__vcTest.player().z < window.__deck.c.z + 0.9, null, { timeout: 8000 }).catch(() => {});
await page.keyboard.up('KeyW'); await page.waitForTimeout(500);
const up = await run(`clearInterval(window.__walking); return { p: t.player(), top: window.__deck.top, walk: window.__walk };`);
let jolt = 0; for (let k = 1; k < up.walk.length; k++) jolt = Math.max(jolt, Math.abs(up.walk[k][0] - up.walk[k - 1][0]));
check('one walks up them', up.p.y - from.y > set.rise - 0.35, `from ${from.y.toFixed(2)} to ${up.p.y.toFixed(2)}, the floor at ${up.top.toFixed(2)}, largest step between looks ${jolt.toFixed(2)} m`);
await shot('top');
await run(`window.__low = 1e9; window.__walking = setInterval(() => { window.__low = Math.min(window.__low, t.player().y); }, 16);`);
await page.keyboard.down('KeyS'); await page.waitForTimeout(2600); await page.keyboard.up('KeyS');
const down = await run(`clearInterval(window.__walking); return window.__low;`);
check('and down again', down < up.p.y - set.rise + 0.3, down.toFixed(2));

// Into the arms and back out of them they are as they were.
await run(`const l = L.getState().logs['${id}']; await t.goto(l.position[0] + 1.6, l.position[2] + 0.6); t.lookAt(l.position[0] + l.radius, l.position[1], l.position[2]); await t.wait(600);`);
await page.keyboard.press('KeyQ'); await page.waitForTimeout(700);
const back = await run(`const l = L.getState().logs['${id}']; return { state: l.state, rise: l.rise };`);
check('Q takes them up, short again', back.state === 'carried' && back.rise < 1, JSON.stringify(back));
await run(`const { c, top } = window.__deck; await t.goto(c.x + 4.4, c.z); await t.wait(500); t.lookAt(c.x + 1.4, top - 0.25, c.z); await t.wait(700);`);
await right(900);
check('and they lean on another side', await run(`const l = L.getState().logs['${id}']; return l.state === 'placed' && l.position[0] > window.__deck.c.x + 1.5;`));
await shot('side');
// The floor goes, and they with it.
await run(`await t.goto(window.__deck.c.x + 3.4, window.__deck.c.z + 2.4); const p = L.getState().logs['post2'].position; t.lookAt(p[0], p[1], p[2]); await t.wait(400);`);
await run(`const { c } = window.__deck; await t.goto(c.x + 2.6, c.z + 2.2); const p = L.getState().logs['post3'].position; t.lookAt(p[0], p[1] - 0.2, p[2]); await t.wait(600);`);
await page.keyboard.press('KeyQ'); await page.waitForTimeout(1500);
check('without the floor they fall', await run(`return L.getState().logs['${id}'].state === 'loose';`));
await shot('fallen');
await b.close();
console.log(faults ? `${faults} faults` : 'stairs can be made, set and walked');
process.exit(faults ? 1 : 0);
