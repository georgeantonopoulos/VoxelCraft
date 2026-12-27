#!/usr/bin/env node
/**
 * Bag, kiln, glass and lamp, played with real keys and clicks.
 *   node scripts/check-kiln.mjs <out dir> <address of the game> [bag|kiln|lamp] [seed]
 * The burning is hurried along (`__kilns.step`); all else takes the time it takes.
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
const check = (what, ok, more = '') => { if (!ok) faults++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more === '' ? '' : `: ${more}`}`); };
const run = (js) => page.evaluate(`(async () => { const t = window.__vcTest; ${js} })()`);
const shot = (name) => page.screenshot({ path: `${out}/kiln-${name}.png` });
const go = async (scene, more) => { await page.goto(`${base}/?test=${scene}&seed=${seed}&${more}`, { waitUntil: 'load' }); await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 }); await page.evaluate(() => window.__vcTest.ready()); await run(`window.__said = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text));`); };
const select = (item) => run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.indexOf('${item}')); await t.wait(500);`);
const click = async (button = 'right', then = 500) => { await page.mouse.click(640, 360, { button }); await page.waitForTimeout(then); };
const pouch = () => run('const { sand, earth, glass, fibre, resin } = __materials.getState(); return { sand, earth, glass, fibre, resin };');
const said = () => run('return __said.at(-1) ?? "";');
const count = (item) => run(`return __inventoryStore.getState().getItemCount('${item}');`);
const stump = async (item) => { await makeByHand(page, item, () => shot(`stump-${item}`)); await page.waitForTimeout(500); };

if (wants('bag')) {
  await go('shore', 'give=stick:1,shovel');
  await run(`__materials.getState().add('fibre', 4);`);
  await select('stick');
  await stump('bag');
  check('four handfuls of fibre make a bag', await count('bag') === 1 && (await pouch()).fibre === 0);
  await select('shovel');
  await run('t.look(0, -55); await t.wait(400);');
  const before = await pouch();
  for (let i = 0; i < 3; i++) await click('left', 1300);
  const dug = await pouch(), n = dug.sand + dug.earth - before.sand - before.earth;
  check('what the shovel digs goes into it', n >= 2, JSON.stringify(dug));
  await select('bag');
  await shot('bag-in-hand');
  const low = await run('const p = t.camera(); const c = t.player(); return t.groundAt(c.x, c.z);');
  await run('t.look(180, -40); await t.wait(400);');
  await click('right', 1200);
  const left = await pouch();
  check('right click pours a scoop out again', left.sand + left.earth === dug.sand + dug.earth - 1, `${JSON.stringify(left)}, ground at ${low?.toFixed?.(1)}`);
  await run(`__materials.setState({ sand: 0, earth: 0 });`);
  await click('right', 600);
  check('empty, it says so and nothing is built', (await said()).includes('empty'), await said());
}

if (wants('kiln')) {
  await go('fire', 'give=bag,stick:3');
  await run(`const a = t.aim(), c = t.camera(), y = c.yawDeg * Math.PI / 180, q = c.pitchDeg * Math.PI / 180, p = t.player(), d = a.distance; window.__fireAt = { x: p.x - Math.sin(y) * Math.cos(q) * (d + 0.3), y: t.groundAt(p.x, p.z), z: p.z - Math.cos(y) * Math.cos(q) * (d + 0.3) };`);
  await select('bag');
  await click();
  check('without earth it says what is missing', (await said()).includes('no earth') && await run('return __kilns.all.length === 0;'), await said());
  await run(`__materials.setState({ earth: 6, sand: 5 });`);
  // A step too far off, and right on top of it.
  const from = await run('return t.player();');
  await run(`t.look(t.camera().yawDeg + 180, 0); await t.frames(2);`);
  await page.keyboard.down('KeyW'); await page.waitForTimeout(420); await page.keyboard.up('KeyW'); await page.waitForTimeout(400);
  await run(`const f = window.__fireAt; t.lookAt(f.x, f.y + 0.1, f.z); await t.wait(200);`);
  await click();
  check('from too far it asks one to come closer and pours nothing', (await said()).includes('closer') && (await pouch()).earth === 6, await said());
  await run(`t.teleport(${from.x}, ${from.y + 0.1}, ${from.z}); await t.wait(700); const f = window.__fireAt; t.lookAt(f.x, f.y + 0.1, f.z); await t.wait(200);`);
  await click('right', 900);
  check('the bag on a campfire begins a kiln', await run('return __kilns.all.length === 1 && __kilns.all[0].state.built === 1;'), await said());
  await shot('one-round');
  await click('right', 900); await shot('two-rounds');
  await click('right', 900); await shot('closed');
  check('two clicks more close it', await run('return __kilns.all[0].state.built === 3;') && (await pouch()).earth === 0, await said());
  await select('stick');
  await click(); await click();
  check('sticks go into the fire', await count('stick') === 1, await said());
  // A log from the arms, and no place offered for it on the ground.
  const fuel = await run(`const p = t.player(); __logStore.getState().addLogs([{ id: 'fw', length: 1.5, radius: 0.12, state: 'loose', position: [p.x, p.y, p.z], rotation: [0, 0, 0, 1] }]); __logStore.getState().pickUp('fw'); await t.wait(500); return __kilns.all[0].state.fuel;`);
  await shot('log-in-arms');
  await click();
  check('a log goes into the fire', await run(`return !__logStore.getState().carriedId && __kilns.all[0].state.fuel > ${fuel} + 60;`), await said());
  await select('bag');
  await click();
  check('sand goes in, as much as fits', (await pouch()).sand === 1 && await run('return __kilns.all[0].state.sand === 4;'), await said());
  await run('__kilns.step(45); await t.wait(600);');
  await shot('hot');
  await run('__kilns.step(20); await t.wait(600);');
  await shot('melting');
  await run('for (let i = 0; i < 40; i++) __kilns.step(1); await t.wait(600);');
  check('it says when the glass is ready', (await run('return __said;')).some((s) => s.includes('The glass is ready')));
  // Kept over a reload, with the glass still in it.
  const where = await run('const k = __kilns.all[0], p = t.player(); return { at: k.at.toArray(), p, yaw: t.camera().yawDeg, pitch: t.camera().pitchDeg };');
  await go('fire', 'keep=1');
  await run(`t.teleport(${where.p.x}, ${where.p.y + 0.3}, ${where.p.z}); await t.wait(1200); const k = __kilns.all[0]; if (k) t.lookAt(k.at.x, k.at.y + 0.7, k.at.z); await t.wait(400);`);
  check('it stands there after a reload', await run(`const k = __kilns.all[0]; return !!k && k.state.glass === 4 && Math.abs(k.at.x - ${where.at[0]}) < 0.01;`), JSON.stringify(await run('return __kilns.all.map((k) => k.state);')));
  // With a torch in the hand: the click is the kiln's alone, and the next one, on the ground, is the torch's.
  await run(`__inventoryStore.getState().addItem('torch', 1); await t.wait(300);`);
  await select('torch');
  const torches = () => run(`return __inventoryStore.getState().getItemCount('torch');`), had = await torches();
  await click();
  check('right click takes the glass out', (await pouch()).glass === 4, await said());
  check('and the torch stays in the hand', await torches() === had, `${had}, then ${await torches()}`);
  await run(`const k = __kilns.all[0], p = t.player(), dx = p.x - k.at.x, dz = p.z - k.at.z, l = Math.hypot(dx, dz), x = p.x + dx / l * 1.6, z = p.z + dz / l * 1.6; t.lookAt(x, t.groundAt(x, z), z); await t.wait(400);`);
  await click();
  check('on the ground it is planted', await torches() === had - 1, `${had}, then ${await torches()}`);
  await run('const k = __kilns.all[0]; t.lookAt(k.at.x, k.at.y + 0.7, k.at.z); await t.wait(400);');
  // One bumps into it.
  const near = await run(`const k = __kilns.all[0], p = t.player(); return Math.hypot(p.x - k.at.x, p.z - k.at.z);`);
  await page.keyboard.down('KeyW'); await page.waitForTimeout(1500); await page.keyboard.up('KeyW');
  const bump = await run(`const k = __kilns.all[0], p = t.player(); return Math.hypot(p.x - k.at.x, p.z - k.at.z);`);
  check('it is solid', bump > 0.8 && bump <= near + 0.01, `${bump.toFixed(2)} m from its middle`);
  // A shovel does nothing to baked clay.
  await run(`__inventoryStore.getState().addItem('shovel', 1); await t.wait(300);`);
  await select('shovel');
  await run('const k = __kilns.all[0]; t.lookAt(k.at.x, k.at.y + 0.6, k.at.z); await t.wait(300);');
  for (let i = 0; i < 8; i++) await click('left', 1100);
  check('a shovel does not break it', await run('return __kilns.all.length === 1;'), await said());
  // And it can be knocked down.
  await run(`__inventoryStore.getState().setHasPickaxe(true); await t.wait(300);`);
  await select('pickaxe');
  await run('const k = __kilns.all[0]; t.lookAt(k.at.x, k.at.y + 0.6, k.at.z); await t.wait(300);');
  for (let i = 0; i < 8 && await run('return __kilns.all.length > 0;'); i++) await click('left', 1100);
  check('blows bring it down', await run('return __kilns.all.length === 0;'), await said());
  await shot('gone');
}

if (wants('lamp')) {
  await go('meadow', 'give=stick:1&time=22');
  await run(`const m = __materials.getState(); m.add('glass', 2); m.add('resin', 2); m.add('fibre', 1);`);
  await select('stick');
  await stump('glasslamp');
  check('glass, resin and a cord make a lamp', await count('glasslamp') === 1 && (await pouch()).glass === 0);
  await select('glasslamp');
  await shot('lamp-in-hand');
  await run('t.look(0, -35); await t.wait(400);');
  await click('right', 900);
  const set = () => run(`return [...__worldStore.getState().entities.values()].filter((e) => e.type === 'glasslamp').length;`);
  check('right click sets it down', await set() === 1 && await count('glasslamp') === 0, await said());
  await shot('lamp-on-the-ground');
  await run(`__weather.set('rain'); await t.wait(4000);`);
  await run(`for (let i = 0; i < 4; i++) await t.wait(6500);`);
  check('rain does not put it out', await set() === 1);
  await shot('lamp-in-rain');
  await page.keyboard.press('KeyQ', { delay: 60 }); await page.waitForTimeout(900);
  check('Q takes it up again', await count('glasslamp') === 1 && await set() === 0);
  // Under a beam.
  await go('making', 'give=glasslamp&time=21.5');
  await select('glasslamp');
  await run(`const b = __logStore.getState().logs['mk-beam'].position; await t.goto(b[0] - 0.5, b[2] + 1.2); await t.wait(600); t.lookAt(b[0] - 0.48, b[1] - 0.12, b[2]); await t.frames(20);`);
  await click('right', 900);
  check('it hangs from a beam', await run(`return [...__worldStore.getState().entities.values()].some((e) => e.type === 'glasslamp' && e.held === 'under');`));
  await shot('lamp-hung');
}
console.log(faults ? `FAULTS: ${faults}` : 'all well');
await b.close();
process.exit(faults ? 1 : 0);
