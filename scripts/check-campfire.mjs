// Makes a campfire the way a player does: a stone laid down, four sticks round
// it, struck with another stone, all with real clicks.
//   node scripts/check-campfire.mjs [out dir] [url]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'output/campfire';
const url = process.argv[3] ?? 'http://localhost:3000';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
let errors = 0;
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`);
const click = async (button, wait) => { await page.mouse.move(640, 360); await page.mouse.down({ button }); await page.waitForTimeout(60); await page.mouse.up({ button }); await page.waitForTimeout(wait); };
const hold = (item) => run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.indexOf('${item}')); await t.frames(8);`);

await page.goto(`${url}/?test=meadow`);
await page.waitForFunction('!!window.__vcTest');
await run(`await t.ready(); t.give('stone', 'stone', 'stick'); window.__yaw = t.camera().yawDeg; t.look(__yaw, -45); await t.frames(10);`);
await hold('stone');
await click('right', 700);
await page.screenshot({ path: `${out}/1-stone.png` });
await page.waitForTimeout(1500);
await hold('stick');
for (const turn of [-16, 16, -8, 8]) {
  await run(`t.look(__yaw + ${turn}, ${Math.abs(turn) > 10 ? -45 : -52}); await t.frames(8);`);
  await click('right', 900);
}
await page.waitForTimeout(1500);
await hold('stone');
const seen = await run(`for (let p = -60; p <= -30; p += 2) for (let y = -14; y <= 14; y += 2) { t.look(__yaw + y, p); await t.frames(2); const a = t.aim(); if (a?.owner?.type === 'stone') return a.distance; } return null;`);
console.log('the stone lies at', seen, 'm');
await page.screenshot({ path: `${out}/2-laid.png` });
for (let k = 0; k < 13; k++) {
  await click('left', 650);
  if (k === 5) await page.screenshot({ path: `${out}/3-striking.png` });
}
await page.waitForTimeout(2500);
await page.screenshot({ path: `${out}/4-fire.png` });
const lit = await run(`let n = 0; for (let p = -60; p <= -20 && !n; p += 2) for (let y = -14; y <= 14 && !n; y += 2) { t.look(__yaw + y, p); await t.frames(2); if (t.aim()?.owner?.type === 'fire') n = 1; } return n;`);
// Q at a fire leaves it burning.
await page.keyboard.press('q'); await page.waitForTimeout(900);
const stays = !lit || await run(`return t.aim()?.owner?.type === 'fire';`);
if (!stays) { errors++; console.log('Q TOOK THE FIRE AWAY'); }
console.log(lit ? 'a fire burns' : 'NO FIRE', '| page errors:', errors);
await browser.close();
process.exit(lit && !errors ? 0 : 1);
