// Riding a stag that has become a friend, with real keys: Q gets on, W trots, Shift gallops, Space leaps, it stops before a
// wall, will not go into deep water, and Q gets down again.
//   node scripts/check-ride.mjs [out dir] [url]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const [out = 'output/ride', at = 'http://localhost:3000'] = process.argv.slice(2), url = at.replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'] });
let errors = 0, failed = 0;
const ok = (good, what) => { if (!good) failed++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`); return good; };
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 200)); } });
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`);
const wait = (ms) => page.waitForTimeout(ms), shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const stag = () => run(`const g = __wildlife.groups.find((g) => g.bond), p = t.player(), a = g?.members[0]; return a && { mood: g.bond.mood, name: g.bond.name, d: Math.hypot(a.x - p.x, a.z - p.z), x: a.x, y: a.y, z: a.z, v: Math.hypot(a.vx, a.vz), air: a.air ?? 0 };`);
const look = async (up = 1) => { const m = await stag(); if (m) await run(`t.lookAt(${m.x}, ${m.y} + ${up}, ${m.z}); await t.frames(4);`); return m; };

await page.goto(`${url}/?test=friends&time=9.5`);
await page.waitForFunction('!!window.__vcTest');
if (process.env.SLOW) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.SLOW) }); // as on a slow computer
await run('await t.ready();'); await page.waitForFunction('!!window.__animals'); await wait(2500);
await run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.indexOf('berries')); __animals([{ who: 'stag', ahead: 9, turn: 1.2, state: 'graze' }]); __wildlife.release();`);
await page.mouse.move(640, 360);
let m = null;
for (let i = 0; i < 200 && !m?.name; i++) { m = await look(); await wait(500); }
if (ok(!!m?.name, `a stag is a friend: ${m?.name}`)) {
  await run(`__inventoryStore.getState().setSelectedSlotIndex(0)`);
  await wait(4500); m = await look();
  await page.keyboard.press('KeyQ'); await wait(900);
  m = await stag(); ok(m.mood === 'ridden' && m.d < 0.6, 'Q gets on its back');
  const from = await run('return t.player()');
  const ahead = (dx, dz, drop = 3) => run(`const p = t.player(); t.lookAt(p.x + ${dx} * 30, p.y - ${drop}, p.z + ${dz} * 30); await t.frames(3);`);
  // The way with the most open ground.
  const [dx, dz] = await run(`const p = t.player(); let best = [1, 0], far = -1; for (let i = 0; i < 32; i++) { const w = i / 32 * 6.283, x = Math.sin(w), z = Math.cos(w); let d = 0; while (d < 70 && Math.abs(t.groundAt(p.x + x * (d + 1), p.z + z * (d + 1)) - t.groundAt(p.x + x * d, p.z + z * d)) < 0.7 && t.groundAt(p.x + x * d, p.z + z * d) > 6) d++; if (d > far) { far = d; best = [x, z]; } } return best;`);
  await ahead(dx, dz); await wait(400); await shot('1-seat');
  await page.keyboard.down('KeyW'); await wait(2500); await shot('2-trot'); const trot = (await stag()).v;
  await page.keyboard.down('ShiftLeft'); let most = 0, high = 0;
  for (let i = 0; i < 6; i++) { await wait(300); most = Math.max(most, (await stag()).v); }
  await shot('3-gallop');
  await page.keyboard.press('Space', { delay: 60 });
  for (let i = 0; i < 12; i++) { await wait(70); high = Math.max(high, (await stag()).air); if (i === 4) await shot('4-leap'); }
  await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyW');
  ok(trot > 3.5, `it trots at ${trot.toFixed(1)} m/s`); ok(most > trot + 2, `and gallops at ${most.toFixed(1)}`); ok(high > 1.2, `leaps ${high.toFixed(1)} m high`);
  const to = await run('return t.player()'); ok(Math.hypot(to.x - from.x, to.z - from.z) > 20, 'and is somewhere else');
  await wait(1500); await run(`const p = t.player(); t.lookAt(p.x + ${dx} * 3, p.y - 2.2, p.z + ${dz} * 3); await t.frames(5);`); await shot('5-back');
  // At a wide wall, at a gallop: it stops before it, with room for its head.
  const wall = await run(`const p = t.player(), dx = ${dx}, dz = ${dz}, a = Math.atan2(dx, dz) + Math.PI / 2, s = Math.SQRT1_2, q = [s * Math.cos(a), 0, -s * Math.sin(a), s], at = { x: p.x + dx * 17, z: p.z + dz * 17 }, logs = [];
    for (let i = -6; i <= 6; i++) { const x = at.x + dz * i * 3, z = at.z - dx * i * 3, y = t.groundAt(x, z); for (let k = 0; k < 7; k++) logs.push({ id: 'wall-' + i + '-' + k, kind: 'log', state: 'placed', length: 3.1, radius: 0.2, bark: '#5b4a38', position: [x, y - 0.4 + k * 0.38, z], rotation: q }); }
    __logStore.getState().addLogs(logs); await t.wait(1200); return at;`);
  await ahead(dx, dz); await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyW');
  let left = 99; for (let i = 0; i < 25; i++) { await wait(160); left = Math.min(left, await run(`const p = t.player(); return (${wall.x} - p.x) * ${dx} + (${wall.z} - p.z) * ${dz};`)); }
  await shot('5b-wall'); await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
  ok(left > 1 && left < 9, `stops ${left.toFixed(1)} m before a wall`);
  await run(`__logStore.getState().removeLogs(Object.keys(__logStore.getState().logs).filter((id) => id.startsWith('wall-')));`);
  // Set down far away again and again, at any moment of a second: the stag comes along under its rider.
  const kept = await run(`const p = t.player(); for (let i = 0; i < 24; i++) { t.teleport(p.x + (i % 2 ? 0 : 200), 60, p.z); await t.wait(330); if (__wildlife.groups.find((g) => g.bond)?.bond.mood !== 'ridden') return i; } await t.goto(p.x, p.z); return -1;`);
  ok(kept < 0, kept < 0 ? 'nobody is set down without their stag' : `loses its rider at jump ${kept + 1}`);
  // Into the sea or a river at a gallop: it stops on the shore, or wades where it can.
  const sea = await run(`const p = t.player(); for (let r = 20; r < 400; r += 6) for (let i = 0; i < 48; i++) { const w = i / 48 * 6.283, x = Math.sin(w), z = Math.cos(w), g = (d) => t.groundAt(p.x + x * d, p.z + z * d); if (g(r) < 2 && g(r + 5) < 2 && g(r + 10) < 2 && g(r - 25) > 5.2 && g(r - 12) > 4.8) return { x: p.x + x * (r - 22), z: p.z + z * (r - 22), dx: x, dz: z }; } return null;`);
  if (ok(!!sea, 'there is water to ride at')) {
    await run(`await t.goto(${sea.x}, ${sea.z}); await t.wait(6000);`); await ahead(sea.dx, sea.dz, 1);
    await page.keyboard.down('ShiftLeft'); await page.keyboard.down('KeyW');
    let deepest = 0; for (let i = 0; i < 40; i++) { await wait(150); deepest = Math.max(deepest, await run('const p = t.player(); return 4.5 - t.groundAt(p.x, p.z);')); }
    await shot('5c-shore'); await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
    ok((await stag())?.mood === 'ridden' && deepest < 1.35, `it does not swim with somebody on its back (${deepest.toFixed(1)} m of water at most)`);
    // And comes out again by itself.
    const was = await run('return t.player()'); await ahead(-sea.dx, -sea.dz, -2); await page.keyboard.down('KeyW'); await wait(3500); await page.keyboard.up('KeyW');
    const now = await run('return t.player()'); ok(Math.hypot(now.x - was.x, now.z - was.z) > 6, 'and turns back when told');
  }
  // Out of the seat, seen from the ground.
  await page.keyboard.press('KeyQ'); await wait(1500); m = await stag();
  ok(m.mood === 'along', 'Q gets down again');
  await page.keyboard.down('KeyS'); await wait(900); await page.keyboard.up('KeyS'); await look(); await shot('6-down');
}
await browser.close();
console.log(`failed ${failed}, errors ${errors}`);
process.exit(failed || errors ? 1 : 0);
