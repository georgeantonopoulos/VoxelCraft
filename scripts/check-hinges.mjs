// Makes a pair of hinges, then a blade, then a bell, the way a player does: two nuggets laid in a campfire
// with a right click, waited for, beaten with a stone. Real clicks, and what
// the game says at each step.
//   node scripts/check-hinges.mjs [out dir] [url]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'output/hinges', url = (process.argv[3] ?? 'http://localhost:3000').replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
let errors = 0;
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 200)); } });
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`);
const click = async (button, wait) => { await page.mouse.move(640, 360); await page.mouse.down({ button }); await page.waitForTimeout(60); await page.mouse.up({ button }); await page.waitForTimeout(wait); };
const shot = async (name) => { await page.screenshot({ path: `${out}/${name}.png` }); await page.screenshot({ path: `${out}/${name}-close.png`, clip: { x: 490, y: 210, width: 300, height: 190 } }); };

await page.goto(`${url}/?test=fire`);
await page.waitForFunction('!!window.__vcTest');
await run(`window.__said = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text)); await t.ready(); t.give('stone:2');`);
await run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.indexOf('stone')); await t.frames(8);`);
// Up to the fire, looking down into it.
const near = await run(`for (let k = 0; k < 60; k++) { let best = null; for (let p = -60; p <= -10; p += 4) { t.look(t.camera().yawDeg, p); await t.frames(1); const a = t.aim(); if (a?.owner?.type === 'fire') { best = a.distance; window.__pitch = p; break; } } if (best !== null && best < 2.3) return best; const c = t.camera(), y = c.yawDeg * Math.PI / 180, p = t.player(); t.teleport(p.x - Math.sin(y) * 0.12, p.y, p.z - Math.cos(y) * 0.12); await t.frames(3); } return null;`);
console.log('the fire is', near, 'm away');
await run(`t.give('copper:2'); await t.wait(1200);`);
await click('right', 900);
await shot('1-laid');
await click('left', 500); // too soon
await click('right', 700); // and once more, to see how it is doing
const kept = await run(`return __inventoryStore.getState().getItemCount('stone');`);
await page.waitForTimeout(8000);
await shot('2-glowing');
for (let k = 0; k < 5; k++) { await click('left', 650); if (k === 2) await shot('3-beaten'); if (k === 3) await shot('4-flat'); }
await page.waitForTimeout(400);
await shot('5-done');
const end = await run(`const m = __materials.getState(); return { copper: m.copper, hinges: m.hinges, said: __said };`);
console.log(end.said.map((s) => `  ${s}`).join('\n'));
console.log(`copper ${end.copper}, hinges ${end.hinges} | errors: ${errors}`);
// Three nuggets: a third goes in, out and in again; a blade comes of it, and is tied to a stick with a flint.
await run(`__said.length = 0; t.give('copper:3'); await t.frames(3);`);
for (let k = 0; k < 4; k++) await click('right', 800);
await shot('6-three');
await page.waitForTimeout(8500);
for (let k = 0; k < 7; k++) { await click('left', 650); if (k === 4) await shot('7-blade'); }
await page.waitForTimeout(500);
const blade = await run(`const i = __inventoryStore.getState(); return { blades: i.getItemCount('blade'), copper: __materials.getState().copper, hinges: __materials.getState().hinges, said: __said };`);
console.log(blade.said.map((s) => `  ${s}`).join('\n'));
console.log(`blades ${blade.blades}, copper ${blade.copper}, hinges ${blade.hinges}`);
// Four: a bell.
await run(`__said.length = 0; t.give('copper:4'); await t.frames(3);`);
for (let k = 0; k < 3; k++) await click('right', 800);
await shot('8-four');
await page.waitForTimeout(8500);
for (let k = 0; k < 9; k++) { await click('left', 650); if (k >= 5 && k < 8) await shot(`9-bell-${k}`); }
await page.waitForTimeout(500);
const bell = await run(`const i = __inventoryStore.getState(); return { bells: i.getItemCount('bell'), copper: __materials.getState().copper, said: __said };`);
console.log(bell.said.map((s) => `  ${s}`).join('\n'));
console.log(`bells ${bell.bells}, copper ${bell.copper}`);
// A shut door before the fire, copper in the pouch again: the click is the door's.
const door = await run(`t.give('copper:2'); __said.length = 0;
  const y = t.camera().yaw, dx = -Math.sin(y), dz = -Math.cos(y), p = t.player(), x = p.x + dx * 0.95, z = p.z + dz * 0.95;
  __logStore.getState().addLogs([{ id: 'd1', kind: 'door', state: 'placed', length: 1.85, radius: 0.46, bark: '#5b4a38', position: [x, t.groundAt(x, z) + 0.93, z], rotation: [0, Math.sin(y / 2), 0, Math.cos(y / 2)] }]);
  const s = __inventoryStore.getState(); s.setSelectedSlotIndex(0); await t.wait(1000); return t.aim()?.owner?.type;`);
await click('right', 900);
const opened = await run(`return { open: !!__logStore.getState().logs.d1.open, laid: __said.some((s) => /coals/.test(s)) };`);
console.log(`looking at: ${door} | the door ${opened.open ? 'opened' : 'STAYED SHUT'}${opened.laid ? ', THE COPPER WENT THROUGH IT' : ''} | stones kept: ${kept} of 2`);
await browser.close();
process.exit(bell.bells === 1 && bell.copper === 0 && blade.blades === 1 && blade.copper === 0 && blade.hinges === 1 && end.hinges === 1 && end.copper === 0 && kept === 2 && opened.open && !opened.laid && !errors ? 0 : 1);
