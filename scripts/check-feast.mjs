// Berries laid on a table with a real click: small birds come down, stand on the table, eat them up and leave; whoever walks
// up to them sends them off.
//   node scripts/check-feast.mjs <out dir> <address of the game> [seed]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const [out = 'output/feast', at = 'http://localhost:3000', seed = 1337] = process.argv.slice(2), url = at.replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
let errors = 0, failed = 0;
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 200)); } });
const ok = (good, what) => { if (!good) failed++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`); return good; };
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`), wait = (ms) => page.waitForTimeout(ms), shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const right = async () => { await page.mouse.down({ button: 'right' }); await wait(60); await page.mouse.up({ button: 'right' }); };
const look = () => run(`const f = window.__table, g = __wildlife.groups.filter((g) => g.kind === 'bird'), all = g.flatMap((g) => g.members), eats = all.filter((a) => a.sat && a.spot?.feast);
  return { eats: eats.length, pecks: eats.filter((a) => a.head > 0.5).length, near: Math.min(99, ...all.map((a) => Math.hypot(a.x - f.x, a.z - f.z))), over: eats.map((a) => +(a.y - f.top).toFixed(3)), minds: g.some((q) => q.feast), states: g.map((q) => q.state), laid: [...__itemBodies.keys()].length };`);
const until = async (good, seconds) => { for (let i = 0; i < seconds * 2; i++) { const s = await look(); if (good(s)) return s; await wait(500); } return null; };

await page.goto(`${url}/?test=friends&seed=${seed}&time=10.5&give=berries:4`);
await page.waitForFunction('!!window.__vcTest'); await run('window.__said = []; addEventListener("vc-hud-note", (e) => __said.push(e.detail.text)); await t.ready();'); await page.mouse.move(640, 360);
await run(`const p = t.player(), x = p.x + 0.4, z = p.z - 1.9, y = t.groundAt(x, z);
  __logStore.getState().addLogs([{ id: 'the-table', kind: 'table', state: 'placed', length: 1.5, radius: 0.36, bark: '#5b4a38', position: [x, y + 0.36, z], rotation: [-Math.SQRT1_2, 0, 0, Math.SQRT1_2] }]);
  await t.wait(1200); window.__table = { x, z, top: y + 0.73 };
  const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.indexOf('berries')); t.lookAt(x, __table.top, z); await t.wait(400);`);
console.log(JSON.stringify(await run('return { table: __table, player: t.player() };')));
const count = () => run(`return __inventoryStore.getState().getItemCount('berries');`), had = await count();
await right(); await wait(1200); await shot('laid');
ok(await count() === had - 1, 'the berries lie on the table, and were not eaten');
let told = false; for (let i = 0; i < 40 && !told; i++) { told = (await run('return __said')).some((s) => /small birds/.test(s)); await wait(500); } ok(told, 'the game says what to do next');
await run(`await t.goto(__table.x, __table.z + 11); t.lookAt(__table.x, __table.top, __table.z); if (!__wildlife.groups.some((g) => g.kind === 'bird')) { __animals([0, 1, 2, 3].map((k) => ({ who: 'bird', ahead: 25 + k, right: 8, state: 'fly' }))); __wildlife.release(); }`);
const came = await until((s) => s.eats > 0, 120); if (!came) console.log(JSON.stringify(await look()));
if (ok(!!came, `birds come down to it (${came?.eats})`)) {
  await wait(4000); const s = await look(); await shot('from-afar');
  ok(s.over.every((h) => Math.abs(h) < 0.06), `they stand on the table: ${s.over}`);
  // On foot: set down there at once, one would have come at them faster than any runner.
  await page.keyboard.down('KeyW');
  for (let i = 0; i < 100 && await run('const p = t.player(); return Math.hypot(p.x - __table.x, p.z - __table.z);') > 8.2; i++) await wait(30);
  await page.keyboard.up('KeyW'); await wait(1500);
  console.log('metres away', await run('window.__feet = t.player(); return Math.hypot(__feet.x - __table.x, __feet.z - __table.z);')); await shot('nearer');
  ok((await look()).eats > 0, 'eight metres away is far enough');
  await run(`await t.goto(__table.x, __table.z + 3); t.lookAt(__table.x, __table.top, __table.z);`); await wait(1500);
  ok((await look()).eats === 0, 'whoever walks up to them sends them off'); await shot('off');
  await run(`await t.goto(__table.x, __table.z + 9); t.lookAt(__table.x, __table.top, __table.z);`);
  ok(!!await until((q) => q.eats > 0, 150), 'when it is quiet they come back');
  await run(`__weather.set('rain');`);
  ok(!!await until((q) => q.eats === 0, 40), 'the rain sends them into the trees');
  await run(`__weather.set('clear');`);
  ok(!!await until((q) => q.eats > 0, 200), 'and dry weather brings them back');
  ok(!!await until((q) => !q.minds && q.eats === 0, 120), 'they eat it up and go');
  ok(Number(await run(`return Object.entries(localStorage).find(([k]) => k.startsWith('vc-birds-v1'))?.[1]`)) === 1, 'and will remember who laid it');
}
// Under a roof it is one's own meal.
await run(`const f = __table; __logStore.getState().addLogs([{ id: 'the-roof', kind: 'plank', state: 'placed', length: 3, radius: 0.25, bark: '#5b4a38', position: [f.x, f.top + 1.9, f.z], rotation: [-Math.SQRT1_2, 0, 0, Math.SQRT1_2] }]);
  await t.goto(f.x - 0.4, f.z + 1.9); await t.wait(1200); t.lookAt(f.x, f.top, f.z); __body?.live?.(true); __body?.set?.({ fed: 0.3 }); await t.wait(400); window.__was = [...__itemBodies.keys()].length;`);
const before = await count(); await right(); await wait(2500); await shot('roofed');
ok(await count() === before - 1 && await run('return [...__itemBodies.keys()].length === __was;'), 'under a roof the berries are eaten, not laid');
console.log(`failed ${failed}, errors ${errors}`);
await browser.close();
process.exit(failed || errors ? 1 : 0);
