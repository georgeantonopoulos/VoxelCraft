#!/usr/bin/env node
/**
 * The raft, played with real keys and clicks: four logs on the bank lashed with a rope, pushed into the river, boarded, poled along it,
 * left with a jump, found again after a reload, and taken apart. And a game left on the water goes on on the water.
 *   node scripts/check-raft.mjs <out dir> <address of the game> [seed]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [out, base, seed = 1337] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] });
const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
let faults = 0;
page.on('pageerror', (e) => { faults++; console.log('error', String(e).slice(0, 300)); });
page.on('console', (m) => { if (m.type() === 'error') { faults++; console.log('console error', m.text().slice(0, 300)); } });
const check = (what, ok, more = '') => { if (!ok) faults++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more === '' ? '' : `: ${more}`}`); };
const run = (js) => page.evaluate(`(async () => { const t = window.__vcTest; ${js} })()`);
const shot = (name) => page.screenshot({ path: `${out}/raft-${name}.png` });
const go = async (more, scene = 'afloat') => {
  await page.goto(`${base}/?test=${scene}&seed=${seed}&${more}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 });
  await page.evaluate(() => window.__vcTest.ready());
  await run(`window.__said = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text));`);
};
const right = async (ms = 500) => { await page.mouse.click(640, 360, { button: 'right' }); await page.waitForTimeout(ms); };
const LIVE = `const r = __rafts.all[0], p = r?.body?.translation(), v = r?.body?.linvel();`;
const raft = () => run(`${LIVE} return p ? { x: p.x, y: p.y, z: p.z, speed: Math.hypot(v.x, v.z), floats: __rafts.floats(r), aboard: !!__rafts.aboard } : null;`);
const lookAtRaft = () => run(`${LIVE} t.lookAt(p.x, p.y + 0.1, p.z); await t.frames(4);`);

await go('give=rope:1');
// Four logs on dry ground a few steps from the river, side by side the way they are set down, pointing at the water.
await run(`
  const p = t.player(), g = t.groundAt;
  const dry = (x, z) => { for (let a = 0; a < 6.3; a += 0.6) if (g(x + Math.cos(a) * 1.9, z + Math.sin(a) * 1.9) < 4.75) return false; return true; };
  let best = null;
  for (let r = 1; r < 14 && !best; r += 0.5) for (let a = 0; a < 6.28; a += 0.25) {
    const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
    if (!dry(x, z)) continue;
    for (let d = 2; d < 9; d += 0.5) for (let w = 0; w < 6.28; w += 0.2) if (g(x + Math.cos(w) * d, z + Math.sin(w) * d) < 3.9 && (!best || d < best.d)) best = { x, z, d, ax: Math.cos(w), az: Math.sin(w) };
  }
  const { x, z, ax, az } = window.__bank = best, y = g(x, z);
  __logStore.getState().removeLogs(Object.keys(__logStore.getState().logs));
  const s = Math.SQRT1_2;
  __logStore.getState().addLogs([0, 1, 2].map((i) => ({ id: 'log-9' + i, kind: 'log', state: 'loose', length: 3, radius: 0.2, bark: '#5b4a38', position: [x - az * (i - 1) * 0.5, y + 0.9 + i * 0.1, z + ax * (i - 1) * 0.5], rotation: [az * s, 0, -ax * s, s] })));
  t.teleport(x - ax * 2.2, g(x - ax * 2.2, z - az * 2.2) + 1, z - az * 2.2);
  await t.wait(3000);
  const inv = __inventoryStore.getState(); inv.setSelectedSlotIndex(inv.inventorySlots.indexOf('rope')); await t.wait(600);`);
const lookAtLog = () => run(`const l = window.__live('log-90'); t.lookAt(...l); await t.wait(400); t.lookAt(...window.__live('log-90')); await t.frames(4);`);
await run(`window.__live ??= (id) => { const l = __vcDebug.collidersNear(__bank.x, 5, __bank.z, 12).find((c) => c.owner?.id === id); return l.at; };`);
// They may still be rolling a little on the slope: looked at and clicked until it is met.
const lash = async (done) => {
  for (let i = 0; i < 8 && !(await run(`return ${done};`)); i++) {
    await run(`const [x, , z] = window.__live('log-90'), { ax, az } = __bank; t.teleport(x - ax * 2, __vcDebug.rayDown(x - ax * 2, 30, z - az * 2) + 0.9, z - az * 2); await t.wait(300);`);
    await lookAtLog(); await right(500);
  }
};
await lookAtLog(); await shot('logs');
await lash("__said.some((s) => s.includes('One more'))");
check('three logs are not enough, and it says so', await run(`return __rafts.all.length === 0 && __said.some((s) => s.includes('One more')) && __inventoryStore.getState().getItemCount('rope') === 1;`), await run('return __said.at(-1);'));
await run(`const l = window.__live('log-90'); __logStore.getState().addLogs([{ ...__logStore.getState().logs['log-90'], id: 'log-93', position: [l[0], l[1] + 0.8, l[2]] }]); await t.wait(1500);`);
await lash('__rafts.all.length > 0'); await page.waitForTimeout(1200);
let r = await raft();
check('with a fourth, right click makes a raft', !!r && await run(`return Object.keys(__logStore.getState().logs).length === 0 && __inventoryStore.getState().getItemCount('rope') === 0;`), JSON.stringify(r));
if (r) {
  await lookAtRaft(); await shot('made');
  // Pushed over the bank, the way to the water.
  let pushes = 0;
  for (; pushes < 14 && !(await raft()).floats; pushes++) {
    await run(`${LIVE} t.teleport(p.x - __bank.ax * 2.6, __vcDebug.rayDown(p.x - __bank.ax * 2.6, p.y + 8, p.z - __bank.az * 2.6) + 0.9, p.z - __bank.az * 2.6); await t.wait(250); t.lookAt(p.x, p.y, p.z); await t.frames(3);`);
    await right(900);
  }
  r = await raft();
  check('pushes bring it to the water, and it floats', r.floats && pushes > 0, `${pushes} pushes ${JSON.stringify(r)}`);
  await page.waitForTimeout(800);
  await lookAtRaft(); await shot('floating');
  for (let i = 0; i < 4 && !(await raft()).aboard; i++) {
    await run(`${LIVE} t.teleport(p.x - __bank.ax * 1.7, Math.max(__vcDebug.rayDown(p.x - __bank.ax * 1.7, p.y + 8, p.z - __bank.az * 1.7), 3.2) + 1, p.z - __bank.az * 1.7); await t.wait(200);`);
    await lookAtRaft();
    // How far the eye goes from one picture to the next while getting aboard.
    await run(`window.__steps = []; let was = __three.camera.position.clone(); const see = () => { const c = __three.camera.position; const d = c.distanceTo(was); if (d > 0.001) __steps.push(d); was = c.clone(); if (__steps.length < 500 && !window.__enough) requestAnimationFrame(see); }; window.__enough = false; requestAnimationFrame(see);`);
    await right(900);
    await run('window.__enough = true;');
  }
  r = await raft();
  check('right click gets one aboard', r.aboard, JSON.stringify(r));
  const steps = await run(`return window.__steps;`);
  check('with a step over, not all at once', steps.length > 5 && Math.max(...steps) < 0.8, `${steps.length} pictures, the longest ${Math.max(...steps).toFixed(2)} m`);
  await page.waitForTimeout(600);
  const dry = await run(`${LIVE} const c = __three.camera.position; return { eye: c.y - p.y, water: p.y };`);
  check('one stands on it, not in the water', dry.eye > 1.4 && dry.eye < 2.1, JSON.stringify(dry));
  // Which way the river goes: the way with the most water before one.
  const way = await run(`const p = t.player(); let best = null; for (let a = 0; a < 360; a += 10) { const x = -Math.sin(a * Math.PI / 180), z = -Math.cos(a * Math.PI / 180); let d = 1; while (d < 60 && t.groundAt(p.x + x * d, p.z + z * d) < 3.6) d++; if (!best || d > best.d) best = { a, d }; } return best;`);
  await run(`t.look(${way.a}, -14); await t.frames(3);`); await shot('aboard');
  const from = await raft();
  await page.keyboard.down('KeyW');
  let fast = 0, least = 9;
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(150);
    const now = await raft(); fast = Math.max(fast, now.speed); least = Math.min(least, now.y);
    if (i === 12 || i === 16 || i === 19) await shot(`poling-${i}`);
  }
  // Does the deck keep still under the eye? Measured picture by picture.
  const jolt = await run(`let worst = 0, last = null; for (let i = 0; i < 60; i++) { await t.frames(1); const c = __three.camera.position, o = __rafts.all[0].object.position; const d = [c.x - o.x, c.y - o.y, c.z - o.z]; if (last) worst = Math.max(worst, Math.hypot(...d.map((v, k) => v - last[k]))); last = d; } return worst;`);
  await page.keyboard.up('KeyW');
  const to = await raft(), far = Math.hypot(to.x - from.x, to.z - from.z);
  check('poled down the river', far > 7 && fast > 1.4 && fast < 5, `${far.toFixed(1)} m of ${way.d} free, up to ${fast.toFixed(1)} m/s, middle never under ${least.toFixed(2)}`);
  check('the raft lies still under the eye', jolt < 0.03, `${(jolt * 1000).toFixed(0)} mm between two pictures`);
  await page.waitForTimeout(2500);
  await shot('resting');
  await run('t.look(t.camera().yawDeg, -60); await t.frames(3);'); await shot('deck');
  // The game closed on the water: aboard again when it goes on.
  await page.waitForTimeout(300);
  await run(`dispatchEvent(new Event('pagehide'));`);
  const there = await raft();
  const kept = await run(`return JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('vc-rafts-v1-'))));`);
  check('it is written down where it is', kept?.length === 1 && Math.hypot(kept[0].p[0] - there.x, kept[0].p[2] - there.z) < 1 && kept[0].manned === true, JSON.stringify(kept?.[0]?.p));
  const key = await run(`return Object.keys(localStorage).find((k) => k.startsWith('vc-rafts-v1-'));`);
  // Off with a jump.
  await run(`t.look(${way.a} + 90, -5); await t.frames(3);`);
  await page.keyboard.down('Space'); await page.waitForTimeout(250); await page.keyboard.up('Space'); await shot('leap'); await page.waitForTimeout(1500);
  const off = await run(`${LIVE} const q = t.player(); return { aboard: !!__rafts.aboard, away: Math.hypot(q.x - p.x, q.z - p.z) };`);
  check('a jump gets one off', !off.aboard && off.away > 1, JSON.stringify(off));
  const left = await raft();
  await page.waitForTimeout(6000);
  const still = await raft(), gone = Math.hypot(still.x - left.x, still.z - left.z), stuck = await run('return __rafts.all[0].stake;');
  check('the pole holds it in the current', !!stuck && gone < 3, `${gone.toFixed(2)} m in 6 s, ${JSON.stringify(await run(`${LIVE} return { stuck: __rafts.all[0].stake, bed: t.groundAt(p.x, p.z), said: __said.slice(-2) };`))}`);
  await run(`${LIVE} t.fly(true); t.teleport(p.x + 3.5, p.y + 2.6, p.z + 3.5); await t.wait(300); t.lookAt(p.x, p.y + 0.3, p.z); await t.wait(300);`);
  await shot('held');
  await run('t.fly(false);');
  await run(`dispatchEvent(new Event('pagehide'));`);
  await go('keep=1', 'river');
  await page.waitForTimeout(1500);
  const again = await raft();
  check('after a reload it is still there', !!again && Math.hypot(again.x - still.x, again.z - still.z) < 3, JSON.stringify(again));
  if (again) {
    await run(`${LIVE} t.teleport(p.x - 1.6, p.y + 1.2, p.z); await t.wait(500);`);
    await lookAtRaft(); await page.keyboard.press('KeyQ'); await page.waitForTimeout(900);
    const apart = await run(`return { rafts: __rafts.all.length, logs: Object.values(__logStore.getState().logs).filter((l) => l.kind === 'log' && l.length === 3 && l.id.startsWith('log-')).length, rope: __inventoryStore.getState().getItemCount('rope') };`);
    check('Q takes it apart: four logs and the rope', apart.rafts === 0 && apart.logs === 4 && apart.rope === 1, JSON.stringify(apart));
    await shot('apart');
  }
  // The whole way through the title, as a player comes back.
  const type = key.split(':')[1], [x, y, z] = kept[0].p;
  await page.evaluate(({ key, kept, type, seed, at }) => {
    localStorage.setItem(key, JSON.stringify(kept));
    localStorage.setItem('vc-worlds-v1', JSON.stringify([{ type, seed: Number(seed), name: 'Riverhead', lastPlayed: Date.now(), createdAt: 1 }]));
    localStorage.setItem(`vc-place-v1-${seed}:${type}`, JSON.stringify({ ...at, yaw: 0, gen: kept[0].gen }));
  }, { key, kept, type, seed, at: { x, y: y + 1, z } });
  await page.goto(`${base}/`, { waitUntil: 'load' });
  await page.getByText('Continue').click({ timeout: 30000 });
  await page.waitForSelector('[data-ready]', { timeout: 90000 });
  await page.getByText('Step in').click();
  await page.waitForTimeout(4000);
  const back = await page.evaluate(() => { const r = window.__rafts?.aboard, p = r?.body?.translation(); return p ? { x: p.x, y: p.y, z: p.z } : null; });
  check('Continue puts one back aboard', !!back && Math.hypot(back.x - x, back.z - z) < 12, JSON.stringify(back));
  await shot('continued');
}
console.log(faults ? `FAULTS: ${faults}` : 'all well');
await b.close();
process.exit(faults ? 1 : 0);
