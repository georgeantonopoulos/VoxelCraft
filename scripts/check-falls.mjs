#!/usr/bin/env node
/**
 * The small falls in the brooks, played: one stands on the shelf and before it, walks up over it from below, hears it, digs its ground
 * away and it is gone, and where somebody lived by the brook before there were falls there are none.
 *   node scripts/check-falls.mjs <out dir> <address of the game> [seed]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [out, base, seed = 1337] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
let faults = 0;
page.on('pageerror', (e) => { faults++; console.log('error', String(e).slice(0, 300)); });
page.on('console', (m) => { if (m.type() === 'error') { faults++; console.log('console error', m.text().slice(0, 300)); } });
const check = (what, ok, more = '') => { if (!ok) faults++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more === '' ? '' : `: ${more}`}`); };
const run = (js) => page.evaluate(`(async () => { const t = window.__vcTest; ${js} })()`);
const shot = (name) => page.screenshot({ path: `${out}/falls-${name}.png` });
const go = async (more = '') => {
  await page.goto(`${base}/?test=falls&seed=${seed}&time=11&hud=off&${more}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 });
  await page.evaluate(() => window.__vcTest.ready());
  await page.waitForFunction(() => __brooks.all.length > 0, null, { timeout: 30000 }).catch(() => {});
  return run(`const p = t.player(); window.__l = __falls().sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    window.__by = (along, across) => [__l.x + __l.dx * along - __l.dz * across, __l.z + __l.dz * along + __l.dx * across];
    window.__heard = []; addEventListener('vc-audio-water', (e) => __heard.push(e.detail.kind));
    return __l && { drop: __l.drop, half: __l.half, far: Math.hypot(__l.x - p.x, __l.z - p.z) };`);
};
/** Stands `along` metres below the lip (above it when negative), and looks at a place given the same way. */
const stand = (along, across, toAlong, toAcross, lift) => run(`const [x, z] = __by(${along}, ${across}), [ax, az] = __by(${toAlong}, ${toAcross}); await t.goto(x, z); t.lookAt(ax, __l.foot + ${lift}, az); await t.wait(900);`);

const l = await go();
check('there is a fall near by', !!l && l.far < 6, JSON.stringify(l));
await stand(1.9, 0.4, 0, 0, 0.3); await shot('close');
await stand(0.9, 2.6, 0.1, 0, 0.2); await shot('side');
await stand(-3.5, 0.2, 1.5, 0, 0); await shot('above');
// Its rock bears one: dropped onto the shelf, one stands at the height of the water, not of the ground under it.
const tall = await run(`const [x, z] = __by(3, 0); await t.goto(x, z); await t.wait(700); const p = t.player(); return p.y - t.groundAt(p.x, p.z);`);
await run(`const [x, z] = __by(-0.45, 0); t.teleport(x, __l.level + 2, z); await t.wait(1600);`);
const feet = await run(`return { feet: t.player().y - ${tall}, level: __l.level };`);
check('its shelf bears one', Math.abs(feet.feet - feet.level) < 0.2, JSON.stringify(feet));
// Up over it, from the bed below, by walking (and a jump where it is higher than a step).
await stand(2.2, 0, -4, 0, 1.6);
const low = await run(`__heard.length = 0; return t.player().y;`);
await page.keyboard.down('KeyW'); await page.waitForTimeout(500);
for (let i = 0; i < 3; i++) { await page.keyboard.press('Space', { delay: 60 }); await page.waitForTimeout(800); }
await page.keyboard.up('KeyW'); await page.waitForTimeout(500);
const up = await run(`const p = t.player(); return { up: p.y - ${low}, past: (p.x - __l.x) * __l.dx + (p.z - __l.z) * __l.dz, heard: __heard.join(' ') };`);
check('one gets up over it', up.past < 0.2 && up.up > l.drop * 0.6, JSON.stringify(up));
check('and splashes', up.heard.includes('wade'));
await page.mouse.click(5, 5);
await stand(2.5, 0.5, 0, 0, 0.3);
const heard = () => run(`await t.wait(1300); return __audioManager.ambience.getStats().fall;`), near = await heard();
check('it is heard', !!near && near.might > 0, JSON.stringify(near));
// Leaves ride over it.
await page.waitForTimeout(400); await shot('below');
const peak = await run(`return t.cost(30, { 'without brooks': (scene) => { const off = []; scene.traverse((o) => { if (o.userData.cost === 'brooks' && o.visible) { o.visible = false; off.push(o); } }); return () => off.forEach((o) => { o.visible = true; }); } });`);
console.log('cost', JSON.stringify(peak));
// Somebody has lived here since before there were falls: the brook runs on, as it was.
const lived = await run(`const key = Object.keys(localStorage).find((k) => k.startsWith('vc-brooks-v1-')), n = __brooks.near(__l.x, __l.z, 3); await t.wait(2600);
  const [x, z] = __by(0, 1.6); __logStore.getState().addLogs([{ id: 'log-home', kind: 'log', state: 'placed', length: 3, radius: 0.2, bark: '#5b4a38', position: [x, t.groundAt(x, z) + 0.2, z], rotation: [0.7071, 0, 0, 0.7071] }]);
  await t.wait(1500); window.dispatchEvent(new Event('beforeunload')); window.dispatchEvent(new Event('pagehide')); return { key, id: n.brook.id, at: [__l.x, __l.z] };`);
const count = `__falls().filter((l) => { const n = __brooks.near(l.x, l.z, 3); return n && n.brook.id === ${JSON.stringify(lived.id)}; }).length`;
await go('keep=1');
await page.waitForTimeout(2500);
check('building beside one takes nothing away', (await run(`return ${count};`)) > 0);
await page.addInitScript(`{ const k = ${JSON.stringify(lived.key)}, s = JSON.parse(localStorage.getItem(k) ?? 'null'); const strip = (v) => { if (v && typeof v === 'object') { delete v.flat; Object.values(v).forEach(strip); } }; strip(s); if (s) localStorage.setItem(k, JSON.stringify(s)); }`);
await go('keep=1');
await page.waitForTimeout(2500);
const old = await run(`return { falls: ${count}, brook: __brooks.all.some((b) => b.id === ${JSON.stringify(lived.id)}) };`);
check('a brook lived by before there were falls runs on without', old.brook && old.falls === 0, JSON.stringify(old));
await b.close();
console.log(faults ? `${faults} faults` : 'the falls fall, bear one, and leave people alone');
process.exit(faults ? 1 : 0);
