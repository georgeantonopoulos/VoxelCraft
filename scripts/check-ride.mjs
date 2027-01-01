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
  // Held down for a while, as people do: on, and not off again.
  for (let i = 0; i < 5; i++) { await page.keyboard.down('KeyQ'); await wait(220); } await page.keyboard.up('KeyQ'); await wait(500);
  m = await stag(); ok(m.mood === 'ridden' && m.d < 0.6, 'Q gets on its back');
  const from = await run('return t.player()');
  const ahead = (dx, dz, drop = 3) => run(`const p = t.player(); t.lookAt(p.x + ${dx} * 30, p.y - ${drop}, p.z + ${dz} * 30); await t.frames(3);`);
  // The way with the most open ground.
  const [dx, dz] = await run(`const p = t.player(); let best = [1, 0], far = -1; for (let i = 0; i < 32; i++) { const w = i / 32 * 6.283, x = Math.sin(w), z = Math.cos(w); let d = 0; while (d < 70 && Math.abs(t.groundAt(p.x + x * (d + 1), p.z + z * (d + 1)) - t.groundAt(p.x + x * d, p.z + z * d)) < 0.7 && t.groundAt(p.x + x * d, p.z + z * d) > 6) d++; if (d > far) { far = d; best = [x, z]; } } return best;`);
  await ahead(dx, dz); await wait(400); await shot('1-seat');
  // (Its best over a while: before a trunk or a boulder it slows down, as it should.)
  await page.keyboard.down('KeyW'); let trot = 0; for (let i = 0; i < 12; i++) { await wait(200); trot = Math.max(trot, (await stag()).v); } await shot('2-trot'); const held = await run(`const p = t.player(), k = window.__mount; return JSON.stringify({ x: p.x, y: p.y, z: p.z, speed: k?.speed, clear: k?.clear, swerve: k?.swerve, yaw: k?.yaw, to: ${Math.atan2(dx, dz)} });`);
  await page.keyboard.down('ShiftLeft'); let most = 0, high = 0;
  for (let i = 0; i < 6; i++) { await wait(300); most = Math.max(most, (await stag()).v); }
  await shot('3-gallop');
  await page.keyboard.press('Space', { delay: 60 });
  for (let i = 0; i < 12; i++) { await wait(70); high = Math.max(high, (await stag()).air); if (i === 4) await shot('4-leap'); }
  await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyW');
  if (!ok(trot > 3.5, `it trots at ${trot.toFixed(1)} m/s`)) console.log('     ', held); ok(most > trot + 2, `and gallops at ${most.toFixed(1)}`); ok(high > 1.2, `leaps ${high.toFixed(1)} m high`);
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
    let deepest = 0; const way = [];
    for (let i = 0; i < 40; i++) {
      await wait(150);
      const at = await run(`const p = t.player(), b = __wildlife.groups.find((g) => g.bond)?.bond, k = window.__mount; return { on: ((p.x - ${sea.x}) * ${sea.dx} + (p.z - ${sea.z}) * ${sea.dz}).toFixed(1), y: p.y.toFixed(1), deep: 4.5 - t.groundAt(p.x, p.z), mood: b?.mood, speed: k?.speed.toFixed(1), clear: k?.clear.toFixed(1), swerve: k?.swerve };`);
      deepest = Math.max(deepest, at.deep); way.push({ ...at, deep: at.deep.toFixed(1) });
    }
    await shot('5c-shore'); await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
    if (!ok((await stag())?.mood === 'ridden' && deepest < 1.35, `it does not swim with somebody on its back (${deepest.toFixed(1)} m of water at most)`)) for (const w of way) console.log('     ', JSON.stringify(w));
    // And comes out again by itself.
    const was = await run('return t.player()'); await ahead(-sea.dx, -sea.dz, -2); await page.keyboard.down('KeyW'); await wait(3500); await page.keyboard.up('KeyW');
    const now = await run('return t.player()'); ok(Math.hypot(now.x - was.x, now.z - was.z) > 6, 'and turns back when told');
    // Landed where it is a little too deep for it: it still gets out.
    const deep = (least) => run(`for (let d = 0; d < 60; d += 0.1) { const x = ${sea.x} + ${sea.dx} * d, z = ${sea.z} + ${sea.dz} * d; if (4.5 - t.groundAt(x, z) > ${least}) return { x, z, y: t.groundAt(x, z) }; } return null;`);
    const edge = await deep(1.14);
    await run(`t.teleport(${edge.x}, ${edge.y} + 1.1, ${edge.z}); await t.wait(700);`); await ahead(-sea.dx, -sea.dz, -2);
    const stood = await run('const p = t.player(); return 4.5 - t.groundAt(p.x, p.z);'), rode = (await stag())?.mood === 'ridden';
    await page.keyboard.down('KeyW'); await wait(3500); await page.keyboard.up('KeyW');
    const out = await run('const p = t.player(); return 4.5 - t.groundAt(p.x, p.z);'); if (stood > 1.28) console.log(`     (the bank is too steep here to stand on: ${stood.toFixed(2)} m)`); else ok(rode && (await stag())?.mood === 'ridden' && out < 0.6, `gets out of ${stood.toFixed(2)} m of water (to ${out.toFixed(1)} m)`);
  }
  await page.keyboard.press('KeyQ'); await wait(1500); m = await stag();
  ok(m.mood === 'along', 'Q gets down again');
  await page.keyboard.down('KeyS'); await wait(900); await page.keyboard.up('KeyS'); await look(); await shot('6-down');
  // Up again, and set down over deep water: the rider swims, the stag is ashore and not on the bed.
  if (sea) {
    const tries = [];
    for (let i = 0; i < 60 && m?.mood !== 'ridden'; i++) { await look(0.9); tries.push(await run(`const p = t.player(), g = __wildlife.groups.find((g) => g.bond), m = g.members[0], f = (v) => +v.toFixed(1); return { d: f(Math.hypot(m.x - p.x, m.z - p.z)), up: f(m.y - p.y), eye: f(p.y), deep: f(4.5 - t.groundAt(p.x, p.z)), its: f(4.5 - t.groundAt(m.x, m.z)), mood: g.bond.mood, low: m.low, v: f(Math.hypot(m.vx, m.vz)) };`)); await page.keyboard.press('KeyQ'); await wait(500); m = await stag(); if (m.mood !== 'ridden' && m.d > 2.4) { await page.keyboard.down('KeyW'); await wait(300); await page.keyboard.up('KeyW'); } }
    if (!ok(m?.mood === 'ridden', 'and lets one up again')) { await shot('6b-not-up'); for (const w of tries.filter((_, i) => i % 6 === 0)) console.log('     ', JSON.stringify(w)); } await wait(600);
    const far = await run(`for (let d = 0; d < 80; d += 0.5) { const x = ${sea.x} + ${sea.dx} * d, z = ${sea.z} + ${sea.dz} * d; if (t.groundAt(x, z) < 1.8) return { x, z }; } return null;`);
    await run(`t.teleport(${far.x}, 5, ${far.z}); await t.wait(1500);`); m = await stag();
    const bed = await run(`return 4.5 - t.groundAt(${m.x}, ${m.z});`); ok(m.mood !== 'ridden' && bed < 0.3, `left over deep water, it stands ashore (${bed.toFixed(1)} m of water)`);
    // Got down from on a bridge over deep water: the stag is on the bank, not on the bed below. The bridge begins on dry land, so it has a bank to go back to.
    await run(`await t.goto(${sea.x}, ${sea.z}); await t.wait(1500); const a = Math.atan2(${sea.dx}, ${sea.dz}) + Math.PI / 2, s = Math.SQRT1_2, q = [s * Math.cos(a), 0, -s * Math.sin(a), s], logs = [];
      for (let i = -5; i <= 5; i++) logs.push({ id: 'deck-' + i, kind: 'log', state: 'placed', length: 5, radius: 0.22, bark: '#5b4a38', position: [${far.x} + ${sea.dx} * i * 0.42, 5.4, ${far.z} + ${sea.dz} * i * 0.42], rotation: q });
      __logStore.getState().addLogs(logs); const g = __wildlife.groups.find((g) => g.bond), p = t.player(), m = g.members[0]; m.x = p.x + 1.6; m.z = p.z; m.y = t.groundAt(m.x, m.z); m.going = undefined; g.bond.mood = 'along'; await t.wait(800);`);
    m = await stag(); for (let i = 0; i < 40 && m?.mood !== 'ridden'; i++) { await look(0.9); await page.keyboard.press('KeyQ'); await wait(500); m = await stag(); if (m.mood !== 'ridden' && m.d > 2.4) { await page.keyboard.down('KeyW'); await wait(300); await page.keyboard.up('KeyW'); } }
    await wait(700); await run(`t.teleport(${far.x}, 7, ${far.z}); await t.wait(1500);`);
    const deck = await run('return t.player().y'), up = (await stag())?.mood === 'ridden'; await shot('7-bridge');
    await page.keyboard.press('KeyQ'); await wait(400); m = await stag();
    const under = await run(`return 4.5 - t.groundAt(${m.x}, ${m.z});`); ok(up && deck > 5.5 && m.mood !== 'ridden' && under < 0.3, `got down from on a bridge, it stands on the bank (${under.toFixed(1)} m of water; ridden ${up}, deck ${deck.toFixed(1)})`);
  }
  // In the air Q is not for riding: one that was told to stay goes on staying.
  await run(`t.fly(true); const g = __wildlife.groups.find((g) => g.bond), m = g.members[0]; g.bond.follows = false; t.teleport(m.x + 1.5, m.y + 1.2, m.z); await t.frames(10);`);
  await look(0.9); await page.keyboard.press('KeyQ'); await wait(400);
  const stays = await run('const b = __wildlife.groups.find((g) => g.bond).bond; return { follows: b.follows, mood: b.mood };'); ok(!stays.follows && stays.mood !== 'ridden', `in the air Q leaves it staying (${JSON.stringify(stays)})`);
}
await browser.close();
console.log(`failed ${failed}, errors ${errors}`);
process.exit(failed || errors ? 1 : 0);
