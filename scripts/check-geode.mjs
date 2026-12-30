#!/usr/bin/env node
/**
 * Geodes and what is made of them, played with real keys and clicks.
 *   node scripts/check-geode.mjs <out dir> <address of the game> [open|catcher] [seed]
 * open: a flint pick slips off, a bronze one opens it, it stays open after a reload.
 * catcher: laid together on the stump, hung in the doorway of a hut, throws its light, comes down again.
 */
import { chromium } from 'playwright-core';
import { makeByHand } from './stump.mjs';
import fs from 'node:fs';
const [out, base, only, seed = 1337] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const wants = (part) => !only || only === part;
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] });
const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
let faults = 0;
page.on('pageerror', (e) => { faults++; console.log('error', String(e).slice(0, 300)); });
page.on('console', (m) => { if (m.type() === 'error') { faults++; console.log('console error', m.text().slice(0, 300)); } });
const check = (what, ok, more = '') => { if (!ok) faults++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more === '' ? '' : `: ${more}`}`); return ok; };
const run = (js) => page.evaluate(`(async () => { const t = window.__vcTest; ${js} })()`);
const shot = (name) => page.screenshot({ path: `${out}/geode-${name}.png` });
const go = async (query) => {
  await page.goto(`${base}/?${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 });
  await run(`window.__said = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text)); await t.ready();`);
};
const select = (item) => run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.findIndex((i) => i && String(i).startsWith('${item}'))); await t.wait(500);`);
const click = async (button = 'left', then = 1100) => { await page.mouse.click(640, 360, { button }); await page.waitForTimeout(then); };
const heard = async (words) => { for (let i = 0; i < 24; i++) { if ((await run('return __said;')).some((s) => words.test(s))) return true; await page.waitForTimeout(500); } return false; };
const crystals = () => run('return __materials.getState().crystal;');

if (wants('open')) {
  const near = `const p = t.player(), g = [...__geodes.all].sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];`;
  await go(`test=geode&seed=${seed}&give=pick,bronzepick`);
  const id = await run(`${near} window.__g = g.id; return g.id;`);
  check('it says that the stone is worth a blow', await heard(/light for its size/));
  await select('tool_test_pick_');
  for (let i = 0; i < 3; i++) await click();
  check('a flint pick does not open it', await run('const g = __geodes.byId(__g); return g.hit === 0 && g.openAt === null;') && await crystals() === 0);
  check('and it says what would', await heard(/bronze would open it/));
  await select('tool_test_bronzepick_');
  await click(); await click();
  check('two blows of bronze crack it', await run('const g = __geodes.byId(__g); return g.hit === 2 && g.openAt === null;'));
  await shot('cracked');
  await click('left', 2500);
  const got = await crystals();
  check('the third opens it, and crystals go into the pouch', await run('return __geodes.byId(__g).openAt !== null;') && got >= 4, `${got} crystals`);
  await shot('open');
  await click(); await click();
  check('it gives them once', await crystals() === got);
  const feet = await run('return t.player().y;');
  await page.keyboard.down('KeyW'); await page.waitForTimeout(1500); await page.keyboard.up('KeyW');
  check('one can walk up to it and does not fall', Math.abs(await run('return t.player().y;') - feet) < 2.5);
  // The ground beside it is dug away: it lies where there is ground.
  check('and it is written down where it lay', await run(`const s = JSON.parse(localStorage.getItem('vc-geodes-v1-${seed}:DEFAULT')) ?? []; const m = s.find((g) => g.id === '${id}'); return !!m && m.open && m.at.length === 3;`));
  const down = await run(`const g = __geodes.byId(__g); __geodes.lies('up', { ...g, id: 'up', y: g.y + 0.8 }); __geodes.settle('up'); const y = __geodes.byId('up').y; __geodes.lies('up', null); return Math.abs(y - g.y);`);
  check('without ground under it, it comes down', down < 0.3, down.toFixed(2));
  await page.waitForTimeout(1500);
  await go(`test=geode&seed=${seed}&keep=1`);
  check('it is still open after a reload', await run(`for (let i = 0; i < 40 && !__geodes.byId('${id}'); i++) await t.wait(250); return __geodes.byId('${id}')?.openAt !== null;`));
}

if (wants('catcher')) {
  await go(`test=hut&seed=${seed}&time=13.5&give=stick:2`);
  await run(`__materials.setState({ crystal: 3, fibre: 2 }); const s = __inventoryStore.getState(); for (const id of Object.keys(s.customTools)) s.removeCustomTool(id);`);
  check('three crystals, a stick and grass make a sun-catcher', await makeByHand(page, 'suncatcher', () => shot('stump')) && await crystals() === 0);
  await page.waitForTimeout(900);
  // Under the log over the doorway, from inside.
  const door = await run(`const l = __logStore.getState().logs, d = l[__hut.door]; __logStore.setState((s) => ({ logs: { ...s.logs, [__hut.door]: { ...d, open: true } } })); return d.position;`);
  await run(`t.fly(true); t.teleport(${door[0]}, ${door[1] - 0.1}, ${door[2] - 0.6}); await t.wait(700); t.lookAt(${door[0]}, ${door[1] + 1.3}, ${door[2]}); await t.wait(500);`);
  await select('suncatcher');
  await shot('beam');
  await click('right', 1500);
  const set = await run(`return [...__worldStore.getState().entities.values()].filter((e) => e.type === 'suncatcher').map((e) => ({ id: e.id, held: e.held, at: e.position.toArray().map((v) => +v.toFixed(2)) }));`);
  check('right click hangs it from the beam', set.length === 1 && await run(`return !__inventoryStore.getState().inventorySlots.includes('suncatcher');`), `${JSON.stringify(set)} ${(await run('return __said;')).at(-1)}`);
  await page.waitForTimeout(2500);
  const lit = await run(`return __sunCatchers.get('${set[0]?.id}');`);
  check('the sun is on it, and its light lies on the walls', lit?.sun > 0.5 && lit?.spots > 8, JSON.stringify(lit));
  await run(`t.lookAt(${door[0]} - 1.2, ${door[1]} - 0.2, ${door[2]} - 2.6); await t.wait(900);`);
  await shot('light');
  await run(`__weather.set('rain'); await t.wait(200);`);
  let dark = 1;
  for (let i = 0; i < 100 && dark > 0.02; i++) { await page.waitForTimeout(500); dark = (await run(`return __sunCatchers.get('${set[0]?.id}');`))?.sun ?? 0; }
  check('no sun, no light', dark <= 0.02, dark.toFixed(3));
  await run(`t.lookAt(${(set[0]?.at ?? door).join(', ')}); await t.wait(500);`);
  await page.keyboard.press('KeyQ', { delay: 60 }); await page.waitForTimeout(1500);
  check('Q takes it down again', await run(`return __inventoryStore.getState().inventorySlots.includes('suncatcher');`));
}
console.log(faults ? `FAULTS: ${faults}` : 'all well');
await b.close();
process.exit(faults ? 1 : 0);
