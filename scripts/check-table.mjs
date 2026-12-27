#!/usr/bin/env node
/**
 * A table and two stools, with real clicks: cut on the bench, set down, things put on the table, sat on, got up from, the table taken away again.
 *   node scripts/check-table.mjs <out dir> <address of the game> [seed]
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
const shot = (name) => page.screenshot({ path: `${out}/table-${name}.png` });
const right = async (then = 700) => { await page.mouse.click(640, 360, { button: 'right' }); await page.waitForTimeout(then); };
const text = () => page.evaluate(() => document.body.innerText);
const all = (kind) => run(`return Object.values(L.getState().logs).filter((l) => l.kind === '${kind}').map((l) => ({ id: l.id, state: l.state, position: l.position }));`);
const hold = (item) => run(`for (let n = 1; n <= __inventoryStore.getState().inventorySlots.length && t.state().selected !== '${item}'; n++) { t.select(n); await t.wait(30); } await t.wait(300); return t.state().selected === '${item}';`);

await page.goto(`${base}/?test=hut&seed=${seed}&time=10`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 });
await page.evaluate(() => window.__vcTest.ready());

/** A log on the bench outside, and one of its tiles chosen and cut. */
const cut = async (name, id) => {
  await run(`
    const c = __hut.center, x = c.x + 0.4, z = c.z + 5.6, y = t.groundAt(x, z);
    t.give('saw', 'flintaxe');
    if (!L.getState().logs['the-bench']) L.getState().addLogs([{ id: 'the-bench', kind: 'bench', state: 'placed', length: 1.7, radius: 0.34, bark: '#5b4a38', position: [x, y + 0.45, z], rotation: [0.5, 0.5, 0.5, 0.5] }]);
    L.getState().addLogs([{ id: '${id}', kind: 'log', state: 'loose', length: 2.4, radius: 0.18, bark: '#5b4a38', position: [x, y + 1.2, z + 3], rotation: [0, 0, 0, 1] }]);
    await t.goto(x, z + 1.7); await t.wait(600);
    L.getState().pickUp('${id}');
    const at = L.getState().logs['the-bench'].position; t.lookAt(at[0], at[1] + 0.4, at[2]); await t.wait(500);`);
  await right(1500);
  const tile = page.getByRole('button', { name });
  if (await tile.count() !== 1) { check(`the bench offers: ${name}`, false); await shot('no-bench'); await b.close(); process.exit(1); }
  await tile.click();
  await page.waitForTimeout(1500);
  await shot(`cut-${id}`);
  await page.locator('.menu-back').last().locator('xpath=following-sibling::button[1]').click();
  await page.waitForTimeout(900);
};

await cut(/^Table/, 'first');
check('the table is made and in the arms', (await all('table'))[0]?.state === 'carried');
await page.keyboard.press('Escape');
await run('const c = __hut.center; await t.goto(c.x + 3.4, c.z + 8.6); t.look(180, -28); await t.wait(700);');
await shot('ghost');
await right(900);
const table = (await all('table'))[0];
check('a right click sets it on its feet', table?.state === 'placed', JSON.stringify(table));

await cut(/^Two stools/, 'second');
check('both stools are in the arms', (await all('stool')).filter((s) => s.state === 'carried').length === 2);
check('and the rest of the log is left', await run(`return Object.values(L.getState().logs).some((l) => l.kind === 'log' && l.state === 'loose' && Math.abs(l.length - 1.58) < 0.02);`));
// One at the near side, one at the far side.
for (const [k, side] of [1, -1].entries()) {
  await run(`const w = L.getState().logs['${table.id}'].position, x = w[0] - 0.25 * ${side}, z = w[2] + 0.75 * ${side}; await t.goto(x, z + 1.5 * ${side}); await t.wait(300); t.lookAt(x, t.groundAt(x, z), z); await t.wait(600);`);
  await right(900);
  check(`stool ${k + 1} stands`, (await all('stool')).filter((s) => s.state === 'placed').length === k + 1);
}

// Things on the table.
await run(`t.give('stone:2', 'glasslamp'); const w = L.getState().logs['${table.id}'].position; await t.goto(w[0] + 1.35, w[2] + 0.4); await t.wait(400); t.lookAt(w[0] + 0.3, w[1] + 0.37, w[2]); await t.wait(400);`);
check('a stone is in the hand', await hold('stone'));
await right(1800);
const lies = () => run(`const w = L.getState().logs['${table.id}'].position; return [...(window.__itemBodies ?? new Map())].map(([, get]) => (typeof get === 'function' ? get() : get)).filter(Boolean).map((p) => p.translation ? p.translation() : p).filter((p) => Math.abs(p.x - w[0]) < 0.8 && Math.abs(p.z - w[2]) < 0.6).map((p) => p.y - w[1] - 0.37);`);
const stones = await lies();
check('the stone lies on the table', stones.length === 1 && stones[0] > 0 && stones[0] < 0.2, JSON.stringify(stones));
await page.keyboard.press('q');
await page.waitForTimeout(900);
check('Q takes up the stone, not the table', (await lies()).length === 0 && (await all('table'))[0].state === 'placed');
// A stick and an axe: long things lie flat, stay, and Q takes them and not the table.
for (const [name, pick] of [['stick', "(s) => s === 'stick'"], ['axe', "(s) => String(s).startsWith('tool_')"]]) {
  await run(`t.give('stick'); const w = L.getState().logs['${table.id}'].position; await t.goto(w[0] - 0.2, w[2] - 1.45); await t.wait(500); t.lookAt(w[0] - 0.25, w[1] + 0.37, w[2] - 0.12); await t.wait(400); t.select(__inventoryStore.getState().inventorySlots.findIndex(${pick}) + 1); await t.wait(400);`);
  await right(3500);
  await shot(`laid-${name}`);
  const there = await lies();
  check(`the ${name} lies on the table`, there.length === 1 && there.every((y) => y > 0 && y < 0.2), JSON.stringify(there));
  await page.keyboard.press('q');
  await page.waitForTimeout(900);
  check(`Q takes up the ${name}, not the table`, (await lies()).length === 0 && (await all('table'))[0].state === 'placed');
}
await run(`const w = L.getState().logs['${table.id}'].position; await t.goto(w[0] + 1.35, w[2] + 0.4); await t.wait(400); t.lookAt(w[0] + 0.3, w[1] + 0.37, w[2]); await t.wait(400);`);
check('the stone is laid back', await hold('stone'));
await right(1500);
const things = (type) => run(`return [...window.__worldStore.getState().entities.values()].filter((e) => e.type === '${type}').map((e) => { const p = e.bodyRef?.current?.translation() ?? e.position; return { x: p.x, y: p.y, z: p.z, held: e.held }; });`);
const over = (p) => p && Math.abs(p.x - table.position[0]) < 0.75 && Math.abs(p.z - table.position[2]) < 0.45 && p.y > table.position[1] + 0.3;
for (const [item, dx] of [['glasslamp', -0.15], ['flora', 0.05], ['torch', -0.5]]) {
  await run(`t.give('${item}'); const w = L.getState().logs['${table.id}'].position; await t.goto(w[0] - 1.35, w[2] + 0.4); await t.wait(400); t.lookAt(w[0] + ${dx}, w[1] + 0.37, w[2] - 0.1); await t.wait(400);`);
  if (!await hold(item)) console.log("     not in the hand:", item, await run("return t.state().selected;"));
  await right(1200);
  const set = await things(item); if (!set.length) console.log("     ", (await text()).slice(-400).replace(/\n/g, " | "));
  check(`${item} stands on the table`, over(set.at(-1)), JSON.stringify(set));
}
await shot('things');
// The stone beside the lamp and the plant: what is looked at is taken.
await run(`const w = L.getState().logs['${table.id}'].position, s = [...window.__itemBodies].map(([, get]) => (typeof get === 'function' ? get() : get)).map((p) => p.translation()).filter((p) => Math.abs(p.x - w[0]) < 0.8 && Math.abs(p.z - w[2]) < 0.6)[0]; t.select(1); await t.goto(w[0] + 1.35, w[2] + 0.4); await t.wait(1300); t.lookAt(s.x, s.y, s.z); await t.wait(400);`);
await page.keyboard.press('q');
await page.waitForTimeout(900);
check('Q takes the stone looked at, not the plant beside it', (await lies()).length === 0 && over((await things('flora')).at(-1)), JSON.stringify(await lies()));

// The plant itself, with the table behind it.
const plants = await things('flora');
await run(`const p = [...window.__worldStore.getState().entities.values()].filter((e) => e.type === 'flora').at(-1), at = p.bodyRef?.current?.translation() ?? p.position; t.lookAt(at.x, at.y - 0.17, at.z); /* its foot */ await t.wait(400);`);
await page.keyboard.press('q');
await page.waitForTimeout(900);
check('Q takes the plant off the table', (await things('flora')).length === plants.length - 1 && (await all('table'))[0].state === 'placed');

// Down on the stool.
const eye = () => run('return t.state().position ? t.state() : null;');
const at = () => run('return __three.camera.position.toArray();');
const stool = (await all('stool'))[0];
await run(`const s = L.getState().logs['${stool.id}'].position, w = L.getState().logs['${table.id}'].position, out = Math.sign(s[2] - w[2]); t.select(1); await t.goto(s[0], s[2] + 1.2 * out); await t.wait(400); t.lookAt(s[0], s[1] + 0.15, s[2]); await t.wait(400);`);
await shot('before-stool');
await right(1300);
await run(`const w = L.getState().logs['${table.id}'].position; t.lookAt(w[0], w[1] + 0.45, w[2]); await t.wait(400);`);
await shot('sitting');
console.log('     eye', JSON.stringify(await at()), 'stool', JSON.stringify(stool.position), JSON.stringify(await eye())?.slice(0, 200));
check('one sits', await run(`return window.__sit.seat() === '${stool.id}' && window.__sit.down() === 1;`));
// Over to the other one, without a jump.
const other = (await all('stool'))[1];
await run(`const s = [...L.getState().logs['${stool.id}'].position]; s[0] -= 1.1; L.getState().updateLog('${other.id}', { position: s }); await t.wait(500); t.lookAt(s[0], s[1] + 0.2, s[2]); await t.wait(400); window.__leap = 0; let last = __three.camera.position.clone(); window.__watch = setInterval(() => { const p = __three.camera.position; window.__leap = Math.max(window.__leap, p.distanceTo(last)); last = p.clone(); }, 16);`);
await shot('other-stool');
await right(1500);
const slid = await run(`clearInterval(window.__watch); return { seat: window.__sit.seat(), leap: window.__leap };`);
check('from one stool to the other the view glides', slid.seat === other.id && slid.leap > 0.005 && slid.leap < 0.5, JSON.stringify(slid));
await page.keyboard.down('KeyS');
await page.waitForTimeout(900);
await page.keyboard.up('KeyS');
check('a step gets up', await run('return window.__sit.seat() === null && window.__sit.down() === 0;'));
await shot('up');
// The table taken away: what stood on it comes down.
await run(`const w = L.getState().logs['${table.id}'].position; await t.goto(w[0] + 1.4, w[2]); L.getState().pickUp('${table.id}'); await t.wait(7000); t.lookAt(w[0], w[1] - 0.3, w[2]);`);
await shot('taken');
check('the lamp and the torch do not hang in the air', (await things('glasslamp')).length === 0 && (await things('torch')).length === 0);
const fallen = await lies();
check('and nothing else does', fallen.every((y) => y < -0.3), JSON.stringify(fallen));
check('no fault was said', !(await text()).includes('falls'));
await b.close();
console.log(faults ? `${faults} faults` : 'a table and stools can be made and used');
process.exit(faults ? 1 : 0);
