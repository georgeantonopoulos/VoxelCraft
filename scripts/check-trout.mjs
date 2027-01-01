// A trout in its place in the river, the way somebody who fishes meets it, with real clicks: it rises and leaves a ring,
// is frightened by a feather on its head and by feet at the water, comes back, follows a feather cast beside it, takes it,
// and the one that is pulled out is gone from the river.
//   node scripts/check-trout.mjs [out dir] [url] [seed]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const [out = 'output/trout', at = 'http://localhost:3000', seed] = process.argv.slice(2), url = at.replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'] });
let errors = 0, failed = 0;
const ok = (good, what) => { if (!good) failed++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`); return good; };
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 200)); } });
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`), wait = (ms) => page.waitForTimeout(ms);
const click = async (after = 500) => { await page.mouse.down({ button: 'right' }); await wait(60); await page.mouse.up({ button: 'right' }); await wait(after); };
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const until = async (what, seconds) => { for (let i = 0; i < seconds * 10; i++) { const v = await run(`return ${what}`); if (v) return v; await wait(100); } return null; };
let one = 0;
const trout = async () => { const all = await run('return __trout()'); if (one) all.unshift(...all.splice(one, 1)); return all; }, line = () => run('return __fishing.look()');

await page.goto(`${url}/?test=trout&time=10${seed ? `&seed=${seed}` : ''}`);
await page.waitForFunction('!!window.__vcTest');
await run(`window.__said = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text)); await t.ready(); t.give('rod:1');
  const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.indexOf('rod'));`);
await page.mouse.move(640, 360);

let [a, b] = await trout();
if (ok(!!a && !!b, 'two trout stand before the bank')) {
  // To the edge of the water, not nearer than five and a half metres to either of them.
  // (Either of them will do; one wades in to the knees for it if need be.)
  const stand = await run(`let best = null; const two = __trout().slice(0, 2); two.forEach((f, i) => { const o = two[1 - i]; for (let r = 5.6; r < 10.4; r += 0.2) for (let k = 0; k < 48; k++) {
    const w = k / 48 * 6.2832, x = f.home.x + Math.cos(w) * r, z = f.home.z + Math.sin(w) * r, y = t.groundAt(x, z);
    if (y < 3.9 || y > 6 || Math.hypot(x - o.home.x, z - o.home.z) < 5.6) continue;
    let dry = 0; for (let q = 0.05; q < 1; q += 0.05) if (t.groundAt(f.home.x + (x - f.home.x) * q, f.home.z + (z - f.home.z) * q) > 4.1) { dry = (1 - q) * r; break; }
    const worth = r + dry + Math.max(0, 4.6 - y) * 3; if (dry < 3 && (!best || worth < best.worth)) best = { x, z, y, worth, i };
  } }); return best;`);
  ok(!!stand, 'there is a place on the bank with open water before it');
  if (stand) one = stand.i;
  if (stand) await run(`await t.goto(${stand.x}, ${stand.z}); await t.wait(1200);`);
  const look = (x, z) => run(`t.lookAt(${x}, 4.5, ${z}); await t.frames(20);`);
  [a] = await trout();
  await look(a.home.x, a.home.z);
  ok(!a.acts, `quiet feet at ${Math.hypot(a.x - (stand?.x ?? 0), a.z - (stand?.z ?? 0)).toFixed(1)} m leave it where it is`);
  await run('for (const g of __wildlife.groups) if (g.kind === "trout") for (const m of g.members) m.wait = 0;');
  const rose = await until(`__trout()[${one}].rose > 0.55`, 8); for (const k of [1, 2, 3]) { await wait(260); await shot(`ring-${k}`); }
  ok(!!rose, 'it comes up and leaves a ring');
  ok(!!(await until(`__said.some((s) => s.includes('cast beside'))`, 25)), 'the game says what to do about it');

  await look(a.home.x, a.home.z); await click(1500);
  ok((await trout())[0].acts === 'flee', 'a feather on its head sends it off'); await shot('fled');
  await click(600);
  const back = await until(`(() => { const f = __trout()[${one}]; return !f.acts && Math.hypot(f.x - f.home.x, f.z - f.home.z) < 0.9; })()`, 50);
  ok(!!back, 'after a while it is back in its place');

  // Up the stream from it, and a little to our side.
  const up = { x: a.home.x + Math.sin(a.yaw) * 2, z: a.home.z + Math.cos(a.yaw) * 2 };
  await look(up.x, up.z); await click(1300);
  const l = await line(); ok(l.state === 'floating', `the feather lies ${Math.hypot(l.x - a.home.x, l.z - a.home.z).toFixed(1)} m from it (${l.state})`);
  ok(!!(await until('__trout().some((f) => f.lured)', 5)), 'it has seen it'); await wait(900); await shot('follows');
  const t0 = Date.now(), bite = await until(`__fishing.look().state === 'under'`, 14);
  ok(!!bite, `it takes it, ${((Date.now() - t0) / 1000).toFixed(1)} s later`); await wait(450); await shot('bite');
  await run('window.__one = __fishing.lure()');
  await click(380); await shot('caught'); await wait(1500);
  ok(await run('return __materials.getState().fish') === 1, 'pulled out: a trout in the pouch');
  ok(await run('return !!__one && !__wildlife.groups.some((g) => g.members.includes(__one))'), 'and it is no longer in the river');

  b = (await trout()).find((f) => !f.acts && Math.hypot(f.home.x - (stand?.x ?? 0), f.home.z - (stand?.z ?? 0)) < 14);
  if (b) { await run(`t.fly(true); t.teleport(${b.home.x} + 1.5, 5, ${b.home.z}); await t.wait(700);`); ok((await trout()).some((f) => f.acts === 'flee' && Math.hypot(f.home.x - b.home.x, f.home.z - b.home.z) < 0.1), 'who steps up to one sees it go'); }
}
console.log('     said:', JSON.stringify(await run('return __said')));
await browser.close();
console.log(`failed ${failed}, errors ${errors}`);
process.exit(failed || errors ? 1 : 0);
