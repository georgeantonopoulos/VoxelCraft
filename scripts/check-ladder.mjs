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
const go = async (scene, more) => { await page.goto(`${base}/?test=${scene}&seed=${seed}&${more}`, { waitUntil: 'load' }); await page.evaluate(() => window.__vcTest.ready()); await run(`window.__said = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text));`); };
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

/** On top of the cliff of the scene, a few steps behind its edge, looking out over it. Radians of the way out are kept in `way`. */
const toTheEdge = async () => run(`
  const p = t.player(); let best = null;
  const h = (x, z) => __vcDebug.rayDown(x, 110, z);
  for (let r = 2; r < 40 && !best; r += 1) for (let k = 0; k < 24; k++) {
    const x = p.x + Math.cos(k / 24 * 6.283) * r, z = p.z + Math.sin(k / 24 * 6.283) * r, y = h(x, z);
    if (y === null) continue;
    for (let j = 0; j < 12; j++) {
      const a = j / 12 * 6.283, wx = Math.cos(a), wz = Math.sin(a), on = (s) => h(x + wx * s, z + wz * s);
      const near = [0.5, 1].map(on), far = [2.2, 2.8, 3.4].map(on);
      if (near.some((v) => v === null || Math.abs(v - y) > 0.35) || far.some((v) => v === null || y - v < 5 || y - v > 10.5)) continue;
      if ([-0.7, 0.7].some((s) => { const v = h(x + -wz * s, z + wx * s); return v === null || Math.abs(v - y) > 0.4; })) continue;
      if (h(x - wx * 1.5, z - wz * 1.5) === null || Math.abs(h(x - wx * 1.5, z - wz * 1.5) - y) > 0.8) continue;
      best = { x, y, z, wx, wz, drop: y - far[2] }; break;
    }
    if (best) break;
  }
  return best;`);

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
        if (p.y - 0.8 < hung.foot + 0.5) break;
      }
      await page.keyboard.up('KeyW');
      const low = await at();
      check('off the edge one is on it, and comes down', on && top.y - low.y > 3, `${(top.y - low.y).toFixed(1)} m, no faster than ${fastest.toFixed(1)} m/s, ${rate} frames a second`);
      check('not a fall', fastest < 5.5);
      await page.waitForTimeout(600);
      // Seen from below.
      await run(`const l = __ladders.all[0], e = l.edge, f = l.line.at(-1); t.teleport(e.peg.x + e.x * (f.out + 3.6), __vcDebug.rayDown(e.peg.x + e.x * (f.out + 3.6), e.peg.y + 2, e.peg.z + e.z * (f.out + 3.6)) + 1, e.peg.z + e.z * (f.out + 3.6)); await t.wait(900); t.look(${yaw} + 180, 28); await t.wait(500);`);
      await shot('from-below');
      await run(`t.look(${yaw} + 180, 5); await t.frames(3);`);
      await page.keyboard.down('KeyW');
      let up = await at(), steady = 0, worst = 0;
      for (let i = 0; i < 90; i++) { await page.waitForTimeout(120); const p = await at(); if (await run('return !!__ladders.climber.on;')) { steady++; worst = Math.max(worst, up.y - p.y); } if (i === 25) await shot('climbing'); up = p; if (p.y > top.y - 0.4 && !(await run('return !!__ladders.climber.on;'))) break; }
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
