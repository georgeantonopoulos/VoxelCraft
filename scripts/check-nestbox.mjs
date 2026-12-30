#!/usr/bin/env node
/**
 * The nest box, played with real clicks: sawn from a plank on the bench, refused where no bird would live, hung on a trunk,
 * found by a pair, lived in until the young fly, cleaned out with Q, and still there after the world was saved and opened again.
 *   node scripts/check-nestbox.mjs <out dir> <address of the game> [seed]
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
const check = (what, ok, more = '') => { if (!ok) faults++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more === '' ? '' : `: ${more}`}`); return ok; };
const run = (js) => page.evaluate(`(async () => { const t = window.__vcTest, L = window.__logStore; ${js} })()`);
const shot = (name) => page.screenshot({ path: `${out}/nestbox-${name}.png` });
const right = async (wait = 700) => { await page.mouse.click(640, 360, { button: 'right' }); await page.waitForTimeout(wait); };
const hold = (item) => run(`for (let n = 1; n <= __inventoryStore.getState().inventorySlots.length && t.state().selected !== '${item}'; n++) { t.select(n); await t.wait(30); } await t.wait(500); return t.state().selected === '${item}';`);
const has = () => run(`return __inventoryStore.getState().nestboxCount;`);
const boxes = () => run(`return [...__worldStore.getState().entities.values()].filter((e) => e.type === 'nestbox').map((e) => { const v = e.position.clone().set(0, 0, 1).applyQuaternion(e.rotation); return { id: e.id, at: [e.position.x, e.position.y + 0.2, e.position.z], out: [v.x, v.z], nest: e.nest ?? null }; });`);
const said = () => run(`return window.__said.splice(0);`);
const until = async (js, seconds) => { for (let i = 0; i < seconds * 2; i++) { if (await run(js)) return true; await page.waitForTimeout(500); } return false; };

await page.goto(`${base}/?test=hut&seed=${seed}&time=10`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 });
await page.evaluate(() => window.__vcTest.ready());

await run(`
  t.give('saw', 'flintaxe');
  const c = __hut.center, x = c.x + 0.4, z = c.z + 5.6, y = t.groundAt(x, z);
  L.getState().addLogs([
    { id: 'the-bench', kind: 'bench', state: 'placed', length: 1.7, radius: 0.34, bark: '#5b4a38', position: [x, y + 0.45, z], rotation: [0.5, 0.5, 0.5, 0.5] },
    { id: 'the-board', kind: 'plank', state: 'loose', length: 1.3, radius: 0.13, bark: '#5b4a38', position: [x, y + 1.2, z + 3], rotation: [0, 0, 0, 1] },
  ]);
  await t.goto(x, z + 1.7); await t.wait(600);
  L.getState().pickUp('the-board');
  const at = L.getState().logs['the-bench'].position; t.lookAt(at[0], at[1] + 0.4, at[2]); await t.wait(500);`);
await right(1500);
const tile = page.getByRole('button', { name: /^Nest box/ });
if (await tile.count() !== 1) { check('the bench offers a nest box', false); await shot('no-bench'); await b.close(); process.exit(1); }
await tile.click();
await page.waitForTimeout(1500);
await shot('cut');
await page.locator('.menu-back').last().locator('xpath=following-sibling::*[1]').click();
await page.waitForTimeout(1200);
check('it goes into the pack, and the rest of the board stays', await has() === 1 && await run(`return Object.values(L.getState().logs).filter((l) => l.kind === 'plank' && Math.abs(l.length - 0.5) < 0.01).length;`) === 1);
await page.keyboard.press('Escape');
await run(`window.__said = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text)); await t.wait(400);`);
check('it is in the hand', await hold('nestbox'));
await shot('held');

// On the house, from outside.
await page.mouse.move(640, 360); // moved with the click, it would turn the head
const wall = await run(`
  const c = __hut.center, up = (q) => { const [x, y, z, w] = q; return [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)]; };
  const logs = Object.values(L.getState().logs).filter((l) => l.state === 'placed' && (l.kind ?? 'log') === 'log' && Math.abs(up(l.rotation)[1]) < 0.2 && l.length > 2.5);
  const all = logs.map((l) => { const a = up(l.rotation), o = [a[2], -a[0]], s = Math.sign((l.position[0] - c.x) * o[0] + (l.position[2] - c.z) * o[1]) || 1; return { at: l.position, out: [o[0] * s, o[1] * s], high: l.position[1] - t.groundAt(l.position[0] + o[0] * s, l.position[2] + o[1] * s) }; });
  const by = (h) => [...all].sort((p, q) => Math.abs(p.high - h) - Math.abs(q.high - h))[0];
  const w = by(1.75); await t.goto(w.at[0] + w.out[0] * 2, w.at[2] + w.out[1] * 2); await t.wait(1500); return w;`);
await run(`t.lookAt(${wall.at[0]}, t.state().player.y - 0.3, ${wall.at[2]}); await t.wait(500);`);
await right();
let heard = [];
check('too low, it says so and stays in the hand', await has() === 1 && /higher/.test((heard = await said()).join()), heard.join());
await shot("low");
await run(`t.lookAt(${wall.at[0]}, ${wall.at[1]}, ${wall.at[2]}); await t.wait(500);`);
await right();
check('it hangs on the wall', (await boxes()).length === 1, JSON.stringify(await said()));
await shot('wall');
await run(`t.select(1);`);
await page.keyboard.press('KeyQ'); await page.waitForTimeout(1500);
check('empty, Q takes it down', (await boxes()).length === 0 && await has() === 1);

// On a trunk with open land before it.
await hold('nestbox');
const trunks = await run(`
  const c = __hut.center, all = [];
  for (const k of ['0,0', '-1,0', '0,-1', '-1,-1', '1,0', '0,1']) { const ch = __chunkDataManager.getChunk(k), [x, z] = k.split(',').map(Number); if (!ch?.treePositions) continue; for (let i = 0; i < ch.treePositions.length; i += 5) if (ch.treePositions[i + 3] === 0) all.push({ x: x * 32 + ch.treePositions[i], y: ch.treePositions[i + 1], z: z * 32 + ch.treePositions[i + 2] }); }
  return all.map((o) => ({ ...o, d: Math.hypot(o.x - c.x, o.z - c.z) })).filter((o) => o.d > 9).sort((p, q) => p.d - q.d).slice(0, 8);`);
let hung = null;
for (const o of trunks) {
  for (const way of [0, 1.57, 3.14, 4.71]) {
    await run(`await t.goto(${o.x} + ${Math.sin(way) * 2.1}, ${o.z} + ${Math.cos(way) * 2.1}); await t.wait(900); t.lookAt(${o.x}, ${o.y} + 2, ${o.z}); await t.wait(400);`);
    await right();
    hung = (await boxes())[0];
    if (hung) break;
  }
  if (hung) break;
}
if (!check('it hangs on a trunk', !!hung, JSON.stringify(await said()))) { await shot('no-trunk'); await b.close(); process.exit(1); }
await shot('trunk');
const [ox, oz] = hung.out, [bx, by, bz] = hung.at;
/** Stands so far before it and so far aside, and looks at it. */
const stand = (far, aside) => run(`await t.goto(${bx + ox * far + oz * aside}, ${bz + oz * far - ox * aside}); await t.wait(700); t.select(1); t.lookAt(${bx + ox * 0.1}, ${by}, ${bz + oz * 0.1}); await t.wait(300);`);
await stand(5.5, 4);
check('a pair finds it and moves in', await until(`return __wildlife.nests.all()[0]?.began;`, 100), JSON.stringify(await said()));
const onPeg = `const [n] = __wildlife.nests.all(); return __wildlife.nests.birds().some((a) => Math.hypot(a.x - n.x, a.z - n.z) < 0.05 && Math.abs(a.y - n.y + 0.012) < 0.001);`;
const inHole = `const [n] = __wildlife.nests.all(); return __wildlife.nests.birds().some((a) => Math.abs(Math.hypot(a.x - n.x, a.z - n.z) - 0.185) < 0.01 && Math.abs(a.y - n.y) < 0.05);`;
/** A look from close by, which they do not mind for once. */
const close = async (name, js, seconds = 60) => {
  await run(`__wildlife.unseen(true);`); await stand(1.25, -0.5);
  const ok = await until(js, seconds);
  if (ok) await shot(name);
  await run(`__wildlife.unseen(false);`); await stand(5.5, -4);
  return ok;
};
check('they build', await close('builds', onPeg));
await run(`__wildlife.nests.pass(3.2);`);
check('one sits and looks out', await close('sits', inHole));
await page.keyboard.press('KeyQ');
await run(`await t.goto(${bx + ox * 1.6}, ${bz + oz * 1.6}); await t.wait(700); t.lookAt(${bx}, ${by}, ${bz}); await t.wait(400);`);
await said(); await page.keyboard.press('KeyQ'); await page.waitForTimeout(500);
check('it cannot be taken while they live in it', (await boxes()).length === 1 && (await said()).some((s) => /lives in it/.test(s)));
await stand(5.5, 4);
await run(`window.__cheeps = 0; addEventListener('vc-audio-animal', (e) => { if (e.detail.what === 'cheep') __cheeps++; }); __wildlife.nests.pass(5);`);
check('the young are fed', await close('feeds', onPeg));
check('and heard', await until(`return __cheeps > 6;`, 40));
await run(`__wildlife.nests.pass(5);`);
check('the young come out', await until(`return __wildlife.nests.birds().length >= 4;`, 75), JSON.stringify(await said()));
await shot('young');
await run(`__wildlife.nests.pass(2.2); await t.wait(1500);`);
check('then nobody lives there', await run(`return __wildlife.nests.birds().length === 0 && __wildlife.nests.all()[0].stage === 'done';`));
await run(`await t.goto(${bx + ox * 1.6}, ${bz + oz * 1.6}); await t.wait(900); t.lookAt(${bx}, ${by}, ${bz}); await t.wait(400);`);
const before = await run(`return __materials.getState().feather;`);
await said(); await page.keyboard.press('KeyQ'); await page.waitForTimeout(500);
check('Q cleans it out and it stays', (await boxes())[0]?.nest === null && await run(`return __materials.getState().feather;`) === before + 3, JSON.stringify(await said()));

// The world is left in the middle of a nest and opened again with Continue: the box hangs, and the pair is at it.
const kept = await run(`await t.wait(9500); const all = {}; for (const k of Object.keys(localStorage)) if (/^vc-(objects|logs|materials|inventory)-v1-${seed}/.test(k)) all[k] = localStorage.getItem(k); const o = t.player(); return { all, at: { x: o.x, y: o.y, z: o.z } };`);
const key = Object.keys(kept.all).find((k) => k.startsWith('vc-objects')), saved = JSON.parse(kept.all[key]), box = saved.entities.find((e) => e.type === 'nestbox');
check('the box is saved', !!box);
box.nest = Date.now() - 9 * 60000;
kept.all[key] = JSON.stringify(saved);
const gen = Number(/GEN_VERSION = (\d+)/.exec(fs.readFileSync(new URL('../src/constants.ts', import.meta.url), 'utf8'))[1]);
await page.goto(`${base}/`);
await page.evaluate(({ all, at, gen, seed }) => {
  localStorage.clear();
  for (const [k, v] of Object.entries(all)) localStorage.setItem(k, v);
  localStorage.setItem('vc-worlds-v1', JSON.stringify([{ type: 'DEFAULT', seed, name: 'Fernhollow', lastPlayed: Date.now(), createdAt: 1 }]));
  localStorage.setItem(`vc-place-v1-${seed}:DEFAULT`, JSON.stringify({ ...at, yaw: 0, gen }));
  localStorage.setItem(`vc-sky-v1-${seed}:DEFAULT`, '0.2');
}, { all: kept.all, at: { x: bx + ox * 7, y: kept.at.y + 1, z: bz + oz * 7 }, gen, seed: Number(seed) });
await page.goto('about:blank'); await page.goto(`${base}/`);
await page.waitForTimeout(3000);
await page.getByText('Continue').click();
await page.waitForSelector('[data-ready]', { timeout: 60000 });
await page.locator('[data-ready]').click();
const nestNow = () => page.evaluate(() => { const n = window.__wildlife?.nests.all()[0]; return n ? { stage: n.stage, y: n.y, birds: window.__wildlife.nests.birds().length } : null; });
let back = null;
for (let i = 0; i < 90; i++) { back = await nestNow(); if (back?.birds) break; await page.waitForTimeout(1000); }
check('after Continue it hangs there and its birds go in and out', back?.stage === 'feed' && back.birds > 0 && Math.abs(back.y - by) < 0.3, JSON.stringify(back));
await shot('continue');

console.log(faults ? `${faults} faults` : 'a nest box can be made, hung and lived in');
await b.close();
process.exit(faults ? 1 : 0);
