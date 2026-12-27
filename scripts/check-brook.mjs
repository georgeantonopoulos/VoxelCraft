#!/usr/bin/env node
/**
 * Brooks, played: water runs over the ground from a spring to the river, steps in it splash and on its bank do not, it is heard, it is
 * on the drawn map (look at the picture), it is the same after a reload, and none springs up where somebody had built before.
 *   node scripts/check-brook.mjs <out dir> <address of the game> [seed]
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
const shot = (name) => page.screenshot({ path: `${out}/brook-${name}.png` });
const go = async (more = '') => {
  await page.goto(`${base}/?test=brook&seed=${seed}&time=11&${more}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 });
  await page.evaluate(() => window.__vcTest.ready());
  await page.waitForFunction(() => __brooks.all.length > 0, null, { timeout: 30000 }).catch(() => {});
  await run(`window.__heard = []; for (const k of ['vc-audio-water', 'vc-audio-footstep']) addEventListener(k, (e) => __heard.push(k === 'vc-audio-water' ? 'water ' + e.detail.kind : e.detail.surface));`);
};
await go();
const ids = await run(`return __brooks.all.map((b) => b.id).sort();`);
/** Every square looked at so far, and the whole course of each brook in it. */
const courses = () => run(`await t.wait(3000); return Object.fromEntries([...__brooks.found].map(([k, all]) => [k, all.map((b) => b.id + ' ' + [...b.points].map((v) => v.toFixed(3)).join()).sort()]));`);
const before = await courses();
check('there is a brook', ids.length > 0, ids.length);
const p = await run(`const p = t.player(), n = __brooks.near(p.x, p.z, 9); window.__n = n; return n && { edge: n.edge, i: n.i, long: n.brook.points.length / 3 };`);
check('one begins beside it', !!p && p.edge > 0 && p.edge < 4, JSON.stringify(p));
// Along the water, and then along the bank.
const walk = async (side) => {
  await run(`const q = __n.brook.points, i = Math.min(__n.i, q.length / 3 - 20), at = (k) => [q[k * 3], q[k * 3 + 1]], [x, z] = at(i), [ex, ez] = at(i + 6), l = Math.hypot(ex - x, ez - z), sx = -(ez - z) / l * ${side}, sz = (ex - x) / l * ${side};
    await t.goto(x + sx, z + sz); t.lookAt(ex + sx, t.groundAt(ex, ez) + 1.4, ez + sz); await t.wait(600); __heard.length = 0;`);
  await page.keyboard.down('KeyW'); await page.waitForTimeout(1100); await page.keyboard.up('KeyW'); await page.waitForTimeout(300);
  return run(`return __heard.slice();`);
};
const inIt = await walk(0), beside = await walk(3.2);
await walk(0); await shot('in');
check('steps in it splash', inIt.filter((s) => s === 'water wade').length >= 2, inIt.join(', '));
check('steps beside it do not', beside.length > 1 && !beside.includes('water wade'), beside.join(', '));
// The ear: beside it, and forty metres away from any.
await page.mouse.click(5, 5);
const heard = () => run(`await t.wait(1500); return __audioManager.ambience.getStats().brook;`);
await walk(1.6);
const near = await heard();
check('it is heard from where it runs', !!near, JSON.stringify(near));
const far = await run(`const p = t.player(); for (let r = 40; r < 120; r += 10) for (let a = 0; a < 6.2; a += 0.4) { const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; if (t.groundAt(x, z) > 5 && !__brooks.near(x, z, 34)) { await t.goto(x, z); return true; } } return false;`);
if (far) check('and far away it is silent', await heard() === null);
await go();
await shot('bank');
// The map.
await page.keyboard.press('KeyM'); await page.waitForTimeout(6000); await shot('map');
await page.keyboard.press('KeyM'); await page.waitForTimeout(500);
// The same after a reload; and where somebody lived before it was ever found, none.
await go('keep=1');
// (A far square more or less may have been looked at while the player was still being set down.)
const after = await courses(), both = Object.keys(before).filter((k) => after[k]), many = both.reduce((n, k) => n + before[k].length, 0);
check('they are the same after a reload', many >= 3 && both.every((k) => JSON.stringify(after[k]) === JSON.stringify(before[k])), `${many} brooks in ${both.length} squares`);
const home = await run(`const p = t.player(), n = __brooks.near(p.x, p.z, 9); const key = Object.keys(localStorage).find((k) => k.startsWith('vc-brooks-v1-')); await t.wait(2600);
  __logStore.getState().addLogs([{ id: 'log-home', kind: 'log', state: 'placed', length: 3, radius: 0.2, bark: '#5b4a38', position: [n.x, t.groundAt(n.x, n.z) + 0.2, n.z], rotation: [0.7071, 0, 0, 0.7071] }]);
  await t.wait(1500); window.dispatchEvent(new Event('beforeunload')); window.dispatchEvent(new Event('pagehide')); return { key, id: n.brook.id };`);
check('what was found is written down', !!home.key, home.key);
await go('keep=1');
check('a brook found before stays, whatever is built beside it', (await run(`return __brooks.all.map((b) => b.id);`)).includes(home.id));
await page.addInitScript(`for (const k of Object.keys(localStorage)) if (k.startsWith('vc-brooks-v1-')) localStorage.removeItem(k);`);
await go('keep=1');
await page.waitForTimeout(3000);
check('where somebody had built before it was found, none springs up', !(await run(`return __brooks.all.map((b) => b.id);`)).includes(home.id));
await shot('home');
await b.close();
console.log(faults ? `${faults} faults` : 'brooks run, are heard and leave people alone');
process.exit(faults ? 1 : 0);
