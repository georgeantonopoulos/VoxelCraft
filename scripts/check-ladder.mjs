#!/usr/bin/env node
/**
 * The rope ladder, played with real keys and clicks: tied on the stump, let down from an edge, climbed down and up, left hanging over a reload, taken up again.
 *   node scripts/check-ladder.mjs <out dir> <address of the game> [make|climb|save] [seed]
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
const shot = (name) => page.screenshot({ path: `${out}/ladder-${name}.png` });
const key = async (k, ms) => { await page.keyboard.down(k); await page.waitForTimeout(ms); await page.keyboard.up(k); };
const go = async (scene, more) => { await page.goto(`${base}/?test=${scene}&seed=${seed}&${more}`, { waitUntil: 'load' }); await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 }); await page.evaluate(() => window.__vcTest.ready()); await run(`window.__said = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text));`); };
const select = (item) => run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.indexOf('${item}')); await t.wait(700);`);
const at = () => run('const p = t.player(); return { x: p.x, y: p.y, z: p.z };');

if (wants('make')) {
  await go('meadow', 'give=stick:4,rope:2');
  await run(`__materials.getState().add('fibre', 2);`);
  await select('stick');
  await key('KeyC', 80); await page.waitForTimeout(1500);
  await shot('stump');
  await page.getByText('Tie a rope ladder').click();
  await page.waitForTimeout(1200);
  const left = await run(`const s = __inventoryStore.getState(); return { ladder: s.getItemCount('ladder'), rope: s.getItemCount('rope'), stick: s.getItemCount('stick'), fibre: __materials.getState().fibre };`);
  check('two ropes, four sticks and two handfuls of fibre make a ladder', left.ladder === 1 && left.rope === 0 && left.stick === 0 && left.fibre === 0, JSON.stringify(left));
  await shot('in-hand');
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  await run('t.look(0, -20); await t.frames(3);'); await page.waitForTimeout(400);
  await page.mouse.click(640, 360, { button: 'right' }); await page.waitForTimeout(500);
  check('on level ground it says where to stand, and is kept', await run(`return __inventoryStore.getState().getItemCount('ladder') === 1 && __ladders.all.length === 0 && __said.some((s) => s.includes('edge'));`));
}

/** Above the face the scene stands before: a place a step or two behind an edge the game itself would hang a ladder from. */
const toTheEdge = async () => run(`
  const p = t.player(), yaw = t.camera().yawDeg * Math.PI / 180, ax = -Math.sin(yaw), az = -Math.cos(yaw);
  for (const s of [0, -2, 2, -4, 4]) for (let d = 13; d > 4; d -= 0.5) {
    const x = p.x + ax * d - az * s, z = p.z + az * d + ax * s, y = __vcDebug.rayDown(x, 110, z);
    if (y === null || y - p.y < 3) continue;
    const e = __ladders.edgeFrom(x, y, z, -ax, -az);
    if (e) return { x, y, z, wx: -ax, wz: -az, drop: y - p.y };
  }
  return null;`);

if (wants('climb') || wants('save')) {
  await go('cliff', 'give=ladder:1');
  const e = await toTheEdge();
  if (!e) check('an edge near the start', false);
  else {
    const yaw = Math.atan2(-e.wx, -e.wz) * 180 / Math.PI;
    await run(`t.teleport(${e.x}, ${e.y + 1}, ${e.z}); await t.wait(900); t.look(${yaw}, -35); await t.wait(300);`);
    await select('ladder');
    await shot('at-the-edge');
    await page.mouse.click(640, 360, { button: 'right' }); await page.waitForTimeout(900);
    const hung = await run(`const l = __ladders.all[0]; return l ? { peg: l.edge.peg.toArray(), n: l.line.length, foot: l.line.at(-1).y, out: l.line.at(-1).out } : null;`);
    check('right click lets it down', !!hung, JSON.stringify(hung) + ' ' + JSON.stringify(await run('return __said.at(-1);')));
    await shot('let-down');
    if (hung) {
      const rate = await run(`await t.wait(300); const a = performance.now(); let n = 0; while (performance.now() - a < 1000) { await t.frames(1); n++; } return n;`);
      const top = await at();
      // Down: simply off the edge, and on.
      await page.keyboard.down('KeyW');
      let fastest = 0, last = top.y, stamp = Date.now(), on = false;
      for (let i = 0; i < 60; i++) {
        await page.waitForTimeout(120);
        const p = await at(), now = Date.now(); on ||= await run('return !!__ladders.climber.on;');
        fastest = Math.max(fastest, (last - p.y) / ((now - stamp) / 1000)); last = p.y; stamp = now;
        if (i === 14) await shot('on-the-way');
        if (process.env.TRACE && i % 6 === 0) console.log('   ', JSON.stringify(p), await run('return JSON.stringify({ on: !!__ladders.climber.on });'));
        if (p.y - 0.8 < hung.foot + 0.5) break;
      }
      const low = await at();
      // On foot again and away, with the same key and no jump.
      await page.waitForTimeout(1800);
      const off = await at(), held = await run('return !!__ladders.climber.on;');
      await page.keyboard.up('KeyW');
      check('at its foot one simply walks away', !held && Math.hypot(off.x - low.x, off.z - low.z) > 2, `${Math.hypot(off.x - low.x, off.z - low.z).toFixed(1)} m away`);
      check('off the edge one is on it, and comes down', on && top.y - low.y > 3, `${(top.y - low.y).toFixed(1)} m, no faster than ${fastest.toFixed(1)} m/s, ${rate} frames a second`);
      check('not a fall', fastest < 5.5);
      await page.waitForTimeout(600);
      // Seen from below.
      await run(`const l = __ladders.all[0], e = l.edge, f = l.line.at(-1); t.teleport(e.peg.x + e.x * (f.out + 3.6), __vcDebug.rayDown(e.peg.x + e.x * (f.out + 3.6), e.peg.y + 2, e.peg.z + e.z * (f.out + 3.6)) + 1, e.peg.z + e.z * (f.out + 3.6)); await t.wait(900); t.look(${yaw} + 180, 28); await t.wait(500);`);
      await shot('from-below');
      await run(`t.look(${yaw} + 180, 5); await t.frames(3);`);
      await page.keyboard.down('KeyW');
      let up = await at(), steady = 0, worst = 0;
      for (let i = 0; i < 90; i++) { await page.waitForTimeout(120); const p = await at(); if (await run('return !!__ladders.climber.on;')) { steady++; worst = Math.max(worst, up.y - p.y); } if (i === 8) await shot('climbing'); up = p; if (p.y > top.y - 0.4 && !(await run('return !!__ladders.climber.on;'))) break; }
      await page.keyboard.up('KeyW');
      await page.waitForTimeout(500);
      const back = await at();
      check('walking at it from below goes up, over the edge, and one stands on top', back.y > top.y - 1.2 && steady > 5, `${back.y.toFixed(1)} of ${top.y.toFixed(1)}, slipped ${worst.toFixed(2)} m`);
      await shot('on-top');
    }
    if (wants('save') && hung) {
      await page.waitForTimeout(400);
      await go('cliff', 'keep=1');
      await run('await t.wait(2500);');
      const again = await run(`const l = __ladders.all[0]; return l ? { peg: l.edge.peg.toArray(), n: l.line.length } : null;`);
      check('it still hangs there after a reload', !!again && Math.hypot(...again.peg.map((v, i) => v - hung.peg[i])) < 0.01, JSON.stringify(again));
      if (again) {
        await run(`const l = __ladders.all[0], e = l.edge; t.teleport(e.peg.x - e.x * 1.2, e.peg.y + 1.1, e.peg.z - e.z * 1.2); await t.wait(900); t.lookAt(e.peg.x + e.x * 0.2, e.peg.y, e.peg.z + e.z * 0.2); await t.frames(4);`);
        await key('KeyQ', 60); await page.waitForTimeout(700);
        check('Q takes it up into the pack', await run(`return __ladders.all.length === 0 && __inventoryStore.getState().getItemCount('ladder') === 1;`));
      }
    }
  }
}
console.log(faults ? `FAULTS: ${faults}` : 'all well');
await b.close();
process.exit(faults ? 1 : 0);
