#!/usr/bin/env node
/**
 * The hearth and its chimney, played with real keys and clicks.
 *   node scripts/check-hearth.mjs <out dir> <address of the game> [lay|home|friend] [seed]
 * lay: round a campfire in the open, fed, burnt down, woken, reloaded, broken. home: in the cabin, up through its roof. friend: a tame fox and a doe come and lie down before it.
 */
import { chromium } from 'playwright-core';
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
const shot = (name) => page.screenshot({ path: `${out}/hearth-${name}.png` });
const go = async (scene, more) => { await page.goto(`${base}/?test=${scene}&seed=${seed}&${more}`, { waitUntil: 'load' }); await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 }); await page.evaluate(() => window.__vcTest.ready()); await run(`window.__said = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text));`); };
const select = (item) => run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.indexOf('${item}')); await t.wait(500);`);
const click = async (button = 'right', then = 600) => { await page.mouse.click(640, 360, { button }); await page.waitForTimeout(then); };
const said = () => run('return __said.at(-1) ?? "";');
const count = (item) => run(`return __inventoryStore.getState().getItemCount('${item}');`);
const all = () => run('return __hearths.all.map((h) => ({ ...h.state, at: h.at.toArray(), turn: h.turn }));');
const look = (up = 0.5) => run(`const h = __hearths.all[0]; t.lookAt(h.at.x, h.at.y + ${up}, h.at.z); await t.wait(300);`);

if (wants('lay')) {
  await go('fire', 'give=stone:14,stick:3');
  await select('stone');
  await click();
  check('the first click only says what would come of it', !(await all()).length && await count('stone') === 14, await said());
  await click('right', 900);
  let [h] = await all();
  check('the second lays the first round', h?.built === 1 && await count('stone') === 10, await said());
  await shot('one-round');
  await look(0.4); await click('right', 900); await shot('two-rounds');
  await look(0.6); await click('right', 900); await run('await t.wait(2500);');
  [h] = await all();
  check('two rounds more and it has its chimney', h?.built === 3 && h.top === 2.6 && await count('stone') === 2, await said());
  await shot('done');
  await click();
  check('stones it needs no more stay in the hand', await count('stone') === 2, await said());
  await select('stick'); await look();
  const fuel = (await all())[0].fuel;
  await click();
  check('a stick feeds it', await count('stick') === 2 && (await all())[0].fuel > fuel + 60, await said());
  const logged = await run(`const p = t.player(); __logStore.getState().addLogs([{ id: 'fw', length: 1.5, radius: 0.12, state: 'loose', position: [p.x, p.y, p.z], rotation: [0, 0, 0, 1] }]); __logStore.getState().pickUp('fw'); await t.wait(500); return __hearths.all[0].state.fuel;`);
  await click();
  check('a log out of the arms burns long', await run(`return !__logStore.getState().carriedId && __hearths.all[0].state.fuel > ${logged} + 200;`), await said());
  // Solid, and warm.
  await page.keyboard.down('KeyW'); await page.waitForTimeout(1500); await page.keyboard.up('KeyW');
  const off = await run(`const h = __hearths.all[0], p = t.player(); return Math.hypot(p.x - h.at.x, p.z - h.at.z);`);
  check('nobody walks through it', off > 0.45, `${off.toFixed(2)} m from the fire`);
  await run(`const h = __hearths.all[0]; await t.goto(h.at.x + Math.sin(h.turn) * 2.2, h.at.z + Math.cos(h.turn) * 2.2); await t.wait(500);`);
  // It burns down, and wood wakes it.
  await run('__hearths.all[0].state.fuel = 1; await t.wait(2500);');
  check('burnt down it says so', (await run('return __said;')).some((s) => s.includes('embers')), await said());
  await look(0.4); await shot('embers');
  await select('stick'); await click();
  check('a stick wakes the embers', (await all())[0].fuel > 60, await said());
  await run(`__weather.set('rain'); await t.wait(20000);`);
  check('rain does not put it out', (await all())[0].fuel > 30);
  await shot('rain');
  // Kept over a reload.
  const before = (await all())[0];
  await go('fire', 'keep=1&give=pickaxe');
  const after = (await all())[0];
  check('it stands there after a reload', !!after && after.built === 3 && Math.abs(after.at[0] - before.at[0]) < 0.01 && Math.abs(after.turn - before.turn) < 0.01);
  await run(`const h = __hearths.all[0]; await t.goto(h.at.x + Math.sin(h.turn) * 2, h.at.z + Math.cos(h.turn) * 2); await t.wait(700);`);
  await look(1.0);
  await run(`__inventoryStore.getState().setHasPickaxe(true); await t.wait(300);`);
  await select('pickaxe');
  let blows = 0;
  for (; blows < 14 && (await all()).length; blows++) await click('left', 1100);
  check('blows bring it down', !(await all()).length, `${blows} blows. ${await said()}`);
  await page.waitForTimeout(1200);
  await shot('down');
}

if (wants('home')) {
  await go('home', 'give=stone:16,stick:2');
  await run(`__homeFire(); await t.wait(1500); const p = __home.at; t.lookAt(p.x + 0.1, p.y + 0.2, p.z + 0.1); await t.wait(400);`);
  await select('stone');
  await shot('home-fire');
  await click(); await click('right', 1000);
  let [h] = await all();
  check('it is laid round a fire in the cabin', h?.built === 1, await said());
  if (h) {
    const off = await run(`const h = __hearths.all[0], q = (a) => { const r = ((a % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2); return Math.min(r, Math.PI / 2 - r); }; const u = __logStore.getState().logs[__hut.W[0]].rotation, ax = 2 * (u[0] * u[1] - u[3] * u[2]), az = 2 * (u[1] * u[2] + u[3] * u[0]); return q(h.turn - Math.atan2(ax, az));`);
    check('square to the walls', off < 0.02, `${off.toFixed(3)} rad`);
    await look(0.4); await click('right', 1000);
    await look(0.6); await click('right', 1500);
    [h] = await all();
    check('its chimney goes up through the roof', h.built === 3 && h.roof > 2.4 && h.top > h.roof + 0.7, `roof at ${h.roof.toFixed(2)}, top at ${h.top}`);
    const mine = await run('return __hut.W.concat(__hut.E, __hut.N, __hut.S, __hut.roof).every((id) => __logStore.getState().logs[id]?.state === "placed");');
    check('and the house stands as it stood', mine);
    await look(0.9); await run('await t.wait(1500);'); await shot('home-in');
    await run(`const h = __hearths.all[0]; await t.goto(h.at.x - 6, h.at.z + 8); t.lookAt(h.at.x, h.at.y + 3.6, h.at.z); await t.wait(16000);`);
    await shot('home-out');
  }
}
if (wants('friend')) {
  for (const who of ['fox', 'doe']) {
    await go(who === 'doe' ? 'hearth' : 'home', 'give=stick:2');
    await run(`${who === 'doe' ? 'const all = __hearths.all; ' : ''}const h = __hearths.all.find((x) => x.state.built === 3); window.__h = h;
      ${who === 'doe' ? 'await t.goto(h.at.x + Math.sin(h.turn) * 2.4 + Math.cos(h.turn) * 0.9, h.at.z + Math.cos(h.turn) * 2.4 - Math.sin(h.turn) * 0.9);' : ''} t.lookAt(h.at.x, h.at.y + 0.4, h.at.z);
      __animals([{ who: '${who}', ahead: ${who === 'doe' ? 1.4 : 0.7}, turn: 1.2, state: 'graze' }]); __wildlife.release();
      const g = __wildlife.groups.find((g) => g.kind === '${who === 'doe' ? 'deer' : who}'), a = g.members[0];
      g.bond = { id: 'mate', name: 'Ember', meals: 3, follows: true, home: { x: a.x, z: a.z }, mood: 'along', t: 2, left: 70 }; await t.wait(300);`);
    let m, seconds = 0;
    for (; seconds < 60; seconds++) { m = await run(`const g = __wildlife.groups.find((g) => g.bond), a = g?.members[0]; return a && { low: a.low, state: g.state, by: !!g.bond.by, d: Math.hypot(a.x - __h.at.x, a.z - __h.at.z), y: a.y - __h.at.y };`); if (m?.by && m.low > 0.95) break; await page.waitForTimeout(1000); }
    check(`a tame ${who} lies down before the hearth`, !!m?.by && m.low > 0.95 && m.d < 3.4, `${seconds} s, ${JSON.stringify(m)}`);
    await page.waitForTimeout(2500); await shot(`friend-${who}`);
  }
}
console.log(faults ? `${faults} faults` : 'all well');
await b.close();
process.exit(faults ? 1 : 0);
