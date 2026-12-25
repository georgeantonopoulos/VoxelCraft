// Uses a copper blade the way a player does, with real keys and clicks: binds
// two to a stick on the stump, fells the same tree with flint and with copper,
// digs the same ground with both, cuts grass with the bare blade, throws it and
// takes it up again.
// (Making the blade in the fire: check-hinges.mjs.)
//   node scripts/check-blade.mjs [out dir] [url]
import { chromium } from 'playwright-core';
import { takeTool } from './stump.mjs';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'output/blade', url = (process.argv[3] ?? 'http://localhost:3000').replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
let errors = 0, failed = 0;
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 300)); } });
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`);
const click = async (button, wait = 0) => { await page.mouse.move(640, 360); await page.mouse.down({ button }); await page.waitForTimeout(60); await page.mouse.up({ button }); await page.waitForTimeout(wait); };
const key = async (k, wait = 0) => { await page.keyboard.down(k); await page.waitForTimeout(80); await page.keyboard.up(k); await page.waitForTimeout(wait); };
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const check = (what, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more ? `  (${more})` : ''}`); };
const go = async (query) => {
  await page.goto(`${url}/?test=meadow&time=14&${query}`);
  await page.waitForFunction('!!window.__vcTest', null, { timeout: 120000 });
  await run('await t.ready();');
};
/** Takes a thing in hand; a tool by the start of its id. */
const hold = (what) => run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.findIndex((i) => i && String(i).startsWith('${what}'))); await t.wait(700);`);

// Bound to a stick.
await go('give=blade:2,stick:1');
await run(`const s = __inventoryStore.getState(); for (const id of Object.keys(s.customTools)) s.removeCustomTool(id);`);
await run(`__materials.getState().add('fibre', 2);`); // one to bind each blade
await hold('stick');
await key('KeyC', 1500);
const put = async (what, dx, dy) => {
  if (what) await page.locator('.grove-slot').nth(await run(`return __inventoryStore.getState().inventorySlots.indexOf('${what}');`)).click();
  await page.waitForTimeout(400);
  // The stick lies askew on the stump, by 0.6 of a radian; a metre there is 347 pixels.
  const x = 640 + (dx * Math.cos(0.6) + dy * Math.sin(0.6)) * 347, y = 360 - (dy * Math.cos(0.6) - dx * Math.sin(0.6) + 0.08) * 347;
  await page.mouse.move(x, y);
  await page.waitForTimeout(150);
  await page.mouse.click(x, y);
  await page.waitForTimeout(500);
};
await put('blade', 0.12, 0.35);
await put(null, -0.12, 0.35); // still in hand
await page.waitForTimeout(400);
await shot('1-stump');
await takeTool(page);
await page.waitForTimeout(1200);
const made = await run(`const s = __inventoryStore.getState(); return { tools: Object.values(s.customTools).map((c) => c.attachments), left: s.getItemCount('blade') };`);
check('binding them took both handfuls of fibre', (await run('return __materials.getState().fibre;')) === 0, '');
check('two blades bound to a stick', made.tools.length === 1 && made.tools[0].side_left === 'blade' && made.tools[0].side_right === 'blade' && made.left === 0, JSON.stringify(made));
await shot('2-in-hand');

// The same tree, the same ground, flint and copper.
const blows = {}, depth = {};
for (const [what, axe, pick] of [['flint', 'flintaxe', 'pick'], ['copper', 'copperaxe', 'copperpick']]) {
  await go(`give=${axe},${pick}`);
  await hold(`tool_test_${axe}_`);
  const tree = await run(`
    const near = () => { const at = t.player(); let best = null, least = 1e9; for (const k of __chunkDataManager.getLoadedKeys()) { const c = __chunkDataManager.getChunk(k), a = c?.treePositions; for (let i = 0; a && i + 2 < a.length; i += 5) { const x = a[i] + c.cx * 32, z = a[i + 2] + c.cz * 32, far = Math.hypot(x - 16, z - 16); if (a[i + 1] > -500 && far < least) { least = far; best = { x, y: a[i + 1], z }; } } } return best; };
    window.__near = near; const a = near(); await t.goto(a.x + 1.6, a.z); await t.wait(900); t.lookAt(a.x, a.y + 1.2, a.z); await t.wait(300); return a;`);
  for (blows[what] = 0; blows[what] < 30;) {
    await click('left', 620);
    blows[what]++;
    if (blows[what] === 2) await shot(`3-${what}-axe`);
    if (await run(`const n = __near(); return Math.hypot(n.x - ${tree.x}, n.z - ${tree.z}) > 0.01;`)) break;
  }
  await hold(`tool_test_${pick}_`);
  await run(`await t.goto(6, 6); await t.wait(600); t.look(0, -62); await t.wait(400);`);
  const before = await run('return t.aim()?.distance;');
  for (let i = 0; i < 4; i++) await click('left', 750);
  await page.waitForTimeout(600);
  depth[what] = +((await run('return t.aim()?.distance;')) - before).toFixed(2);
  await shot(`4-${what}-hole`);
}
check('copper fells the same tree in about half the blows', blows.copper <= Math.ceil(blows.flint * 0.55), `flint ${blows.flint}, copper ${blows.copper}`);
check('copper digs deeper', depth.copper > depth.flint * 1.2, `four blows: flint ${depth.flint} m, copper ${depth.copper} m`);

// The bare blade: cuts fibre, is thrown, is taken up again.
await go('give=blade:1');
await hold('blade');
for (let i = 0; i < 6; i++) { await run(`t.look(${i * 50}, -42); await t.frames(3);`); await click('left', 400); }
const fibre = await run('return __materials.getState().fibre;');
check('the bare blade cuts fibre', fibre > 0, `${fibre} handfuls`);
await run('t.look(0, -55); await t.wait(200);');
await click('right', 1800);
// Look about for it, as one does.
const lying = await run(`find: for (let p = -75; p < -25; p += 1.5) for (let y = -24; y <= 24; y += 2) { t.look(y, p); await t.frames(1); if (t.aim()?.owner?.type === 'blade') break find; } await t.frames(3); return { left: __inventoryStore.getState().getItemCount('blade'), aim: t.aim()?.owner?.type };`);
await shot('5-lying');
await key('KeyQ', 1200);
const back = await run(`return __inventoryStore.getState().getItemCount('blade');`);
check('laid down and taken up again', lying.left === 0 && back === 1, `${JSON.stringify(lying)}, back ${back}`);

await browser.close();
console.log(`errors: ${errors}, failed: ${failed}`);
process.exit(errors || failed ? 1 : 0);
