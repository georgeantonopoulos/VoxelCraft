// Plays the climbing rope through as a player does, with real keys and clicks:
// cuts fibre, twists a rope, binds a hook, throws it over the edge of a steep
// face, pulls it tight, climbs over the top, takes it back; then a throw that
// catches on nothing, a hold that is dug away, and a rope that is still there
// after a reload. Says what the game says, and what went wrong.
//   node scripts/check-rope.mjs [out dir] [url] [only: make|climb|slip|dig|save|tree] [seed]
import { chromium } from 'playwright-core';
import { lay, makeByHand, takeTool } from './stump.mjs';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'output/rope', url = (process.argv[3] ?? 'http://localhost:3000').replace(/\/$/, ''), only = process.argv[4], seed = process.argv[5] ?? '1337';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
let errors = 0, failed = 0;
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 300)); } });
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`);
const click = async (button, wait = 0) => { await page.mouse.move(640, 360); await page.mouse.down({ button }); await page.waitForTimeout(60); await page.mouse.up({ button }); await page.waitForTimeout(wait); };
const key = async (k, ms = 80, wait = 0) => { await page.keyboard.down(k); await page.waitForTimeout(ms); await page.keyboard.up(k); await page.waitForTimeout(wait); };
let n = 0;
const shot = async (name) => { await page.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.png` }); };
const check = (what, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more ? `  (${more})` : ''}`); };
const state = () => run(`const r = __ropes.all[0], p = t.player(); return { n: __ropes.all.length, state: r?.state, hold: r?.hold, at: r ? r.at.toArray().map((v) => +v.toFixed(2)) : null, line: !!__ropes.climber.line, hanging: __ropes.climber.hanging, climbed: +__ropes.climber.climbed.toFixed(2), x: p.x, y: p.y, z: p.z, hooks: Object.keys(__inventoryStore.getState().customTools).length };`);
/** Until the rope has come to one of these states. */
const until = async (states, ms = 9000) => { for (let gone = 0; gone < ms; gone += 100) { const s = await state(); if (states.includes(s.state ?? 'none')) return s; await page.waitForTimeout(100); } return state(); };
const said = () => run('return __said.splice(0);');
const go = async (query, scene = 'cliff') => {
  await page.goto(`${url}/?test=${scene}&time=11&${query}`);
  await page.waitForFunction('!!window.__vcTest', null, { timeout: 120000 });
  await run(`window.__said = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text)); await t.ready();`);
  const c = await run('return t.camera();');
  return c.yawDeg;
};
/** Throws over the edge: the lowest look at the sky ahead, and a little over it. */
const aimOver = (yaw, over = 5) => run(`for (let p = -10; p < 80; p += 1.5) { t.look(${yaw}, p); await t.frames(1); if (!t.aim() || t.aim().distance > 30) { t.look(${yaw}, p + ${over}); await t.frames(2); return p + ${over}; } } return null;`);
const throwUp = async (yaw) => {
  for (const over of [6, 10, 3, 14]) {
    const pitch = await aimOver(yaw, over);
    await run('await t.wait(200);');
    await click('right', 450);
    if (over === 6) await shot('thrown');
    let s = await until(['lying']);
    if (over === 6) await shot('lying');
    await click('right', 200);
    s = await until(['held', 'none']);
    console.log(`     thrown at ${pitch?.toFixed(0)} degrees: ${s.state ?? 'back in the pack'} ${s.hold ?? ''} | ${(await said()).join(' | ')}`);
    if (s.state === 'held') return s;
    await page.waitForTimeout(500);
  }
  return state();
};
const wants = (part) => !only || only === part;

if (wants('make')) {
  await go(`give=shard:4,stick:1&seed=${seed}`);
  await run(`const s = __inventoryStore.getState(); for (const id of Object.keys(s.customTools)) s.removeCustomTool(id);`);
  await run(`__inventoryStore.getState().setSelectedSlotIndex(__inventoryStore.getState().inventorySlots.indexOf('shard')); await t.wait(2200);`);
  console.log('    ', (await said()).join(' | '));
  const back = (await run('return t.camera();')).yawDeg + 180;
  let cuts = 0;
  for (; cuts < 40; cuts++) {
    await run(`t.look(${back} + ${(cuts * 47) % 150 - 75}, ${-38 - (cuts % 3) * 7}); await t.frames(3);`);
    await click('left', 380);
    if (cuts === 2) await shot('cutting');
    if (cuts % 6 === 5) await key('KeyW', 350);
    if ((await run('return __materials.getState().fibre;')) >= 10) break;
  }
  check('fibre for a rope, and to bind two flints', (await run('return __materials.getState().fibre;')) >= 10, `${cuts + 1} cuts`);
  console.log('    ', (await said()).join(' | '));
  await shot('cut');
  await run(`__inventoryStore.getState().setSelectedSlotIndex(__inventoryStore.getState().inventorySlots.indexOf('stick')); await t.frames(5);`);
  check('a rope is twisted on the stump', await makeByHand(page, 'rope', () => shot('bench')));
  await lay(page, 'stick');
  await shot('twisted');
  // The foot of the stick, then a flint to either side of its head. The stage shows a metre as 347 pixels.
  const put = async (what, dx, dy) => {
    if (what) { const i = await run(`return __inventoryStore.getState().inventorySlots.indexOf('${what}');`); await page.locator('.grove-slot').nth(i).click(); await page.waitForTimeout(400); }
    // It lies askew on the stump, by 0.6 of a radian.
    const x = 640 + (dx * Math.cos(0.6) + dy * Math.sin(0.6)) * 347, y = 360 - (dy * Math.cos(0.6) - dx * Math.sin(0.6) + 0.08) * 347;
    await page.mouse.move(x, y); await page.waitForTimeout(150);
    await page.mouse.click(x, y); await page.waitForTimeout(500);
  };
  await put('rope', 0, -0.52);
  await put('shard', 0.12, 0.35);
  await put('shard', -0.12, 0.35);
  await page.waitForTimeout(500);
  await shot('bound');
  await takeTool(page);
  await page.waitForTimeout(1500);
  const tool = await run(`const s = __inventoryStore.getState(); return Object.values(s.customTools).map((c) => c.attachments);`);
  check('a hook in the pack', tool.length === 1 && tool[0].tail === 'rope' && (tool[0].side_left === 'shard' || tool[0].side_right === 'shard'), JSON.stringify(tool));
  await shot('hook-in-hand');
  console.log('    ', (await said()).join(' | '));
}

if (wants('climb')) {
  const yaw = await go(`seed=${seed}`);
  await run('await t.wait(1800);');
  console.log('    ', (await said()).join(' | '));
  await shot('foot');
  const start = await state();
  const s = await throwUp(yaw);
  check('the hook holds', s.state === 'held' && s.line, s.hold);
  await run(`t.look(${yaw}, 25); await t.wait(400);`);
  await shot('tight');
  await page.keyboard.down('KeyW');
  let top = start.y, hung = false;
  for (let i = 0; i < 28; i++) {
    await page.waitForTimeout(500);
    const now = await state();
    hung ||= now.hanging;
    if (i === 4) { await shot('climbing'); await page.keyboard.up('KeyW'); await page.waitForTimeout(300); const stop = await state(); await page.waitForTimeout(900); const h = await state(); check('it hangs where it stopped', Math.abs(h.y - stop.y) < 0.6, `${(h.y - stop.y).toFixed(2)} m`); await run(`t.look(${yaw} + 70, -35); await t.wait(500);`); await shot('hanging-looking-down'); await run(`t.look(${yaw}, 25); await t.frames(2);`); await page.keyboard.down('KeyW'); }
    if (process.env.TRACE) console.log('      ', now.x.toFixed(2), now.y.toFixed(2), now.z.toFixed(2), now.hanging ? 'hangs' : 'walks', now.line ? 'on the rope' : 'free');
    top = Math.max(top, now.y);
    if (!now.line && now.y > start.y + 3) break;
  }
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(700);
  const up = await state();
  check('climbed hand over hand', hung);
  check('stands on top', up.y > start.y + 4.5 && !up.hanging, `${(up.y - start.y).toFixed(1)} m up, hook at ${up.at?.[1]}`);
  await run(`const r = __ropes.all[0]; if (r) t.lookAt(r.at.x, r.at.y, r.at.z); await t.wait(500);`);
  await shot('top-hook');
  await page.waitForTimeout(2500);
  await shot('top-rope-left');
  if (process.env.FAR) await key('KeyW', 2200, 300);
  await key('KeyQ', 80, 300);
  let gone = await until(['none'], 5000);
  if (gone.n) { console.log('     too far for Q, walking to it'); 
    // To within a step of the hook, looking at it all the way.
    const far = () => run(`const r = __ropes.all[0], p = t.player(); t.lookAt(r.at.x, r.at.y, r.at.z); await t.frames(2); return Math.hypot(r.at.x - p.x, r.at.y - p.y - 0.7, r.at.z - p.z);`);
    let d = await far();
    for (let i = 0; i < 14 && d > 2; i++) { await key('KeyW', 200); d = await far(); }
    console.log(`     ${d.toFixed(1)} m from it`);
    await key('KeyQ', 80, 300); gone = await until(['none'], 5000); }
  check('taken back into the pack', gone.n === 0 && gone.hooks === 1);
}

if (wants('slip')) {
  // Along a beach: sand holds nothing.
  const yaw = await go(`seed=${seed}&give=hook`, 'shore');
  await run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.findIndex((i) => i && s.customTools[i])); await t.wait(1800); __said.length = 0; t.look(${yaw} + 90, 8); await t.wait(300);`);
  await click('right', 500);
  await until(['lying']);
  await shot('on-the-sand');
  await click('right', 100);
  const s = await until(['none', 'held']);
  const words = await said();
  check('nothing to catch on: back in the pack', s.n === 0 && s.hooks === 1, words.join(' | '));
}

if (wants('dig') || wants('save')) {
  let yaw = await go(`seed=${seed}&keep=1`);
  const s = await throwUp(yaw);
  check('it holds again', s.state === 'held', s.hold);
  // Let go standing: it stays.
  await click('right', 500);
  await page.waitForTimeout(3500);
  const left = await state();
  check('left hanging', left.state === 'held' && !left.line);
  await run(`t.look(${yaw}, 20); await t.wait(300);`);
  await shot('left-hanging');
  if (wants('save')) {
    const kept = await run(`return Object.entries(localStorage).filter(([k]) => k.startsWith('vc-ropes')).map(([k, v]) => k + ' ' + v.length).join();`);
    console.log('     saved:', kept);
    yaw = await go(`seed=${seed}&keep=1&give=stick:1`);
    await page.waitForTimeout(2500);
    const again = await state();
    check('still there after a reload', again.state === 'held' && again.at.every((v, i) => Math.abs(v - left.at[i]) < 0.02), JSON.stringify(again.at));
    await run(`t.look(${yaw}, 20); await t.wait(300);`);
    await shot('after-reload');
  }
  // Taken hold of from the ground, by looking at it.
  await run(`const { body } = __ropes.all[0], p = t.player(); let b = null; for (const q of body.at) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (Math.abs(q.y - p.y - 0.6) < 0.5 && (!b || d < b.d)) b = { d, q }; } if (b) { if (b.d > 1.6) { t.teleport(b.q.x + (p.x - b.q.x) / b.d * 1.2, p.y + 0.3, b.q.z + (p.z - b.q.z) / b.d * 1.2); await t.wait(500); } t.lookAt(b.q.x, b.q.y, b.q.z); } await t.frames(4);`);
  await click('right', 300);
  check('taken hold of again', (await state()).line);
  await page.keyboard.down('KeyW'); await page.waitForTimeout(1800); await page.keyboard.up('KeyW');
  const high = await state();
  check('climbing again', high.y > s.y + 1.2, `${(high.y - s.y).toFixed(1)} m up`);
  await key('Space', 80, 900);
  const down = await state();
  check('a jump lets go', !down.line && down.state === 'held');
  // The ground under the hook is dug away.
  await said();
  await run(`const r = __ropes.all[0]; t.give('pickaxe'); t.teleport(r.at.x - r.pull.x * 1.6, r.at.y + 1.6, r.at.z - r.pull.z * 1.6); await t.wait(900); t.lookAt(r.at.x, r.at.y - 0.2, r.at.z); await t.frames(4);`);
  await shot('before-digging');
  let now = await state();
  for (let i = 0; i < 14 && now.state === 'held'; i++) { await click('left', 650); now = await state(); }
  await page.waitForTimeout(2500);
  now = await state();
  check('dug away, it falls', now.state === 'loose' || now.state === 'falling', `${now.state} | ${(await said()).join(' | ')}`);
  await run(`const r = __ropes.all[0]; if (r) t.lookAt(r.at.x, r.at.y, r.at.z); await t.wait(400);`);
  await shot('fallen');
}

if (wants('tree')) {
  // Thrown at a trunk on level ground: it goes round it.
  await go(`seed=${seed}&give=hook`, 'forest');
  const far = await run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.findIndex((i) => i && s.customTools[i])); await t.wait(1500);
    const p = t.player(), all = [];
    for (const [key, held] of __chunkDataManager.chunks) { const c = held.chunk ?? held.data ?? held; const [cx, cz] = key.split(',').map(Number), a = c.treePositions; if (a) for (let i = 0; i + 3 < a.length; i += 5) { const x = cx * 32 + a[i], z = cz * 32 + a[i + 2], d = Math.hypot(x - p.x, z - p.z); if (a[i + 3] !== 5) all.push({ x, y: a[i + 1], z, d }); } }
    for (const o of all.sort((a, b) => a.d - b.d).slice(0, 12)) {
      const d = o.d || 1; t.teleport(o.x + (p.x - o.x) / d * 6, o.y + 2.5, o.z + (p.z - o.z) / d * 6); await t.wait(1200);
      t.lookAt(o.x, o.y + 1.6, o.z); await t.frames(5);
      const seen = t.aim(); if (seen?.owner?.type === 'flora_tree' && seen.distance > 3.5) { __said.length = 0; return +seen.distance.toFixed(1); }
    }
    return 0;`);
  check('a trunk to throw at', far > 0, `${far} m`);
  // On hard ground, so that nothing but the trunk can hold it; past its left, past its right.
  await run('__ropes.around.soft = () => false;');
  const { yawDeg } = await run('return t.camera();'), tried = [];
  let s = await state();
  for (const [turn, pitch] of [[9, 8], [-9, 8], [14, 6], [-14, 6], [5, 12], [-5, 12], [19, 6], [-19, 6], [0, 5]]) {
    await run(`const v = __inventoryStore.getState(); v.setSelectedSlotIndex(v.inventorySlots.findIndex((i) => i && v.customTools[i])); await t.wait(700); t.look(${yawDeg} + ${turn}, ${pitch}); await t.wait(200);`);
    await click('right', 500);
    await until(['lying']);
    await click('right', 100);
    s = await until(['held', 'none']);
    tried.push(s.hold ?? 'slid off');
    if (s.hold === 'upright') break;
    if (s.n) { await key('KeyQ', 80, 300); await until(['none']); }
  }
  check('it holds round a trunk', s.state === 'held' && s.hold === 'upright', tried.join(', '));
  await page.waitForTimeout(4500);
  check('and goes on holding', (await state()).state === 'held');
  await run(`const r = __ropes.all[0]; if (r) t.lookAt(r.at.x, r.at.y, r.at.z); await t.wait(400);`);
  await shot('round-a-trunk');
}

console.log(`errors: ${errors}, failed: ${failed}`);
await browser.close();
process.exit(errors || failed ? 1 : 0);
