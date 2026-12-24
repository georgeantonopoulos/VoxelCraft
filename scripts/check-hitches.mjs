#!/usr/bin/env node
/**
 * Breaks a stone, fells a tree and lays a flower with real clicks, and says how long the longest frames were meanwhile.
 * The first two used to stop the game. `built` and `ahead` must be empty: nothing may still need its shader then.
 *
 *   URL=http://localhost:3000 node scripts/check-hitches.mjs
 */
import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
p.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
await p.goto(`${process.env.URL ?? 'http://localhost:3000'}/?test=meadow&give=flintaxe,maul,flora`, { waitUntil: 'load' });
await p.waitForFunction('!!window.__vcTest');
await p.evaluate('window.__vcTest.ready().then(() => 1)');
let bad = 0;
for (const job of [
  { what: 'a stone', list: 'rockPositions', step: 8, tool: 'maul', beside: 1.1, height: 0.05, blows: 14 },
  { what: 'a tree', list: 'treePositions', step: 5, tool: 'flintaxe', beside: 1.6, height: 1.2, blows: 24 },
]) {
  const r = await p.evaluate(async ({ list, step, tool, beside, height, blows }) => {
    const t = window.__vcTest, chunks = window.__chunkDataManager;
    const near = () => {
      const at = t.player();
      let best = null, least = Infinity;
      for (const key of chunks.getLoadedKeys()) {
        const c = chunks.getChunk(key), a = c?.[list];
        for (let i = 0; a && i + 2 < a.length; i += step) {
          const x = a[i] + c.cx * 32, y = a[i + 1], z = a[i + 2] + c.cz * 32, far = Math.hypot(x - at.x, z - at.z);
          if (y > -500 && far < least) { least = far; best = { x, y, z }; }
        }
      }
      return best;
    };
    const aim = near();
    await t.goto(aim.x + beside, aim.z);
    let held = false;
    for (let i = 1; i <= 14 && !held; i++) { t.select(i); held = String(t.state().selected).includes(tool); }
    await t.wait(900);
    t.lookAt(aim.x, aim.y + height, aim.z);
    await t.wait(300);
    const seen = await t.hitches(async () => { for (let i = 0; i < blows; i++) { await t.click('left', 60); await t.wait(650); } }, 2500);
    const after = near();
    return { held, gone: Math.hypot(after.x - aim.x, after.z - aim.z) > 0.01, ...seen };
  }, job);
  if (!r.held || !r.gone || r.over50 || r.built.length || r.ahead) bad++;
  console.log(`${job.what}: tool in hand ${r.held}, broken ${r.gone}, longest frames ${r.longest.slice(0, 3).join(', ')}, over 50 ms: ${r.over50}, built ${r.built.length}, ahead ${r.ahead}`);
}
const laid = await p.evaluate(async () => {
  const t = window.__vcTest;
  let held = false;
  for (let i = 1; i <= 14 && !held; i++) { t.select(i); held = String(t.state().selected).includes('flora'); }
  window.__vcDebug.look(0, -0.9);
  await t.wait(1200);
  return { held, ...(await t.hitches(() => t.click('right'), 2500)) };
});
if (!laid.held || laid.over50 || laid.built.length || laid.ahead) bad++;
console.log(`a flower: in hand ${laid.held}, longest frames ${laid.longest.slice(0, 3).join(', ')}, over 50 ms: ${laid.over50}, built ${laid.built.length}, ahead ${laid.ahead}`);
// Tools bound with a lumina flower carry light: taking one in hand and putting it away must not build anything.
await p.goto(`${process.env.URL ?? 'http://localhost:3000'}/?test=meadow&give=lamp,stick,maul`, { waitUntil: 'load' });
await p.waitForFunction('!!window.__vcTest');
await p.evaluate('window.__vcTest.ready().then(() => 1)');
const lamp = await p.evaluate(async () => {
  const t = window.__vcTest, slots = {};
  for (let i = 1; i <= 14; i++) { t.select(i); slots[String(t.state().selected)] ??= i; }
  const names = Object.keys(slots), lampAt = slots[names.find((n) => n.includes('lamp'))], other = slots[names.find((n) => /^(STICK|stick)$/.test(n))] ?? 1;
  t.select(other);
  await t.wait(2500);
  const seen = await t.hitches(async () => { for (let i = 0; i < 4; i++) { t.select(lampAt); await t.wait(700); t.select(other); await t.wait(700); } }, 1500);
  return { names, held: !!lampAt, ...seen };
});
if (!lamp.held || lamp.over50 || lamp.built.length || lamp.ahead) bad++;
console.log(`a lumina tool: in hand ${lamp.held}, longest frames ${lamp.longest.slice(0, 5).join(', ')}, over 50 ms: ${lamp.over50}, built ${lamp.built.length}, ahead ${lamp.ahead}`, lamp.held ? '' : lamp.names);
console.log('errors', errors.length, errors.slice(0, 2));
await b.close();
if (bad || errors.length) process.exitCode = 1;
