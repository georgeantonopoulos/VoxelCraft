// Makes a pair of hinges, a blade and a bell the way a player does: beside a burning
// fire, copper and a stone laid on the stump, and one of the three taken up. Away
// from the fire none of them can be taken. Real clicks, and what the game says.
//   node scripts/check-hinges.mjs [out dir] [url]
import { chromium } from 'playwright-core';
import { lay, openStump, take } from './stump.mjs';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'output/hinges', url = (process.argv[3] ?? 'http://localhost:3000').replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
let errors = 0;
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 200)); } });
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`);
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
let failed = 0;
const ok = (is, what) => { if (!is) failed++; console.log(`${is ? 'ok  ' : 'FAIL'} ${what}`); };
const ready = () => page.$$eval('.stump-made', (all) => all.map((e) => `${e.dataset.made}${e.dataset.ready === 'true' ? '' : ' (not yet)'}`).join(', '));
const has = () => run(`const i = __inventoryStore.getState(), m = __materials.getState(); return { copper: m.copper, hinges: m.hinges, blade: i.getItemCount('blade'), bell: i.getItemCount('bell'), stone: i.getItemCount('stone') };`);
/** Bare hands, so that nothing lies on the stump yet. */
const bare = () => run(`const s = __inventoryStore.getState(), k = s.inventorySlots.findIndex((i) => !i); s.setSelectedSlotIndex(k < 0 ? s.inventorySlots.indexOf('stone') : k); await t.wait(500);`);

await page.goto(`${url}/?test=fire`);
await page.waitForFunction('!!window.__vcTest');
await run(`window.__said = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text)); await t.ready(); t.give('stone:2');`);
const place = await run('const p = t.player(); return { x: p.x, z: p.z };');

// Up to the fire, looking down into it: a right click says what copper is for.
await run(`for (let k = 0; k < 60; k++) { for (let p = -60; p <= -10; p += 4) { t.look(t.camera().yawDeg, p); await t.frames(1); const a = t.aim(); if (a?.owner?.type === 'fire' && a.distance < 2.3) return; } const y = t.camera().yawDeg * Math.PI / 180, p = t.player(); t.teleport(p.x - Math.sin(y) * 0.12, p.y, p.z - Math.cos(y) * 0.12); await t.frames(3); }`);
await run(`t.give('copper:9'); const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.indexOf('stone')); await t.wait(900);`);
await page.mouse.move(640, 360);
await page.mouse.click(640, 360, { button: 'right', delay: 60 });
await page.waitForTimeout(700);
ok((await run('return __said;')).some((s) => /beside a burning fire/.test(s)), 'the fire says what to do with copper');
ok((await has()).stone === 2, 'and the stone stays in the hand');
await shot('1-told');

for (const [what, cost] of [['hinges', 2], ['blade', 3], ['bell', 4]]) {
  const was = await has();
  await bare();
  await openStump(page);
  await lay(page, 'copper', 'stone');
  await page.waitForTimeout(700);
  console.log('     on the wood:', await ready());
  await shot(`2-${what}`);
  const took = await take(page, what), now = await has();
  await page.waitForTimeout(900);
  await shot(`3-${what}-made`);
  ok(took && now[what] === was[what] + 1 && now.copper === was.copper - cost && now.stone === was.stone, `${what}: ${cost} copper, and the stone is kept (${JSON.stringify(now)})`);
}

// Away from the fire: offered, but not to be had.
await run(`t.give('copper:4'); t.teleport(${place.x + 14}, t.groundAt(${place.x + 14}, ${place.z}) + 1, ${place.z}); await t.wait(1200);`);
await bare();
await openStump(page);
await lay(page, 'copper', 'stone');
await page.waitForTimeout(600);
await shot('4-no-fire');
const cold = await ready(), before = await has();
ok(/hinges \(not yet\)/.test(cold) && !(await take(page, 'hinges')) && (await has()).copper === before.copper, `without a fire nothing is made (${cold})`);
ok(/burning fire/.test(await page.locator('.stump-made').first().innerText()), 'and it says that a fire is missing');

console.log((await run('return __said;')).map((s) => `  ${s}`).join('\n'));
console.log(`failed: ${failed}, errors: ${errors}`);
await browser.close();
process.exit(failed || errors ? 1 : 0);
