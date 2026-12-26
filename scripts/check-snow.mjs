// Snow on a tree comes down when it is struck, less each time, and in a heap
// when it is felled. Real clicks; look at the pictures.
//   node scripts/check-snow.mjs [out dir] [url]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'output/snow', url = (process.argv[3] ?? 'http://localhost:3000').replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
let errors = 0, failed = 0;
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 300)); } });
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`);
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const check = (what, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more ? `  (${more})` : ''}`); };
const blow = async () => { await page.mouse.move(640, 360); await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up(); };
const shed = () => run('const n = window.__shed; window.__shed = 0; return n;');

await page.goto(`${url}/?test=wolves&time=11&give=flintaxe`);
await page.waitForFunction('!!window.__vcTest', null, { timeout: 120000 });
await run(`await t.ready(); await t.wait(1500);
  window.__shed = 0; window.addEventListener('vc-impact', (e) => { if (e.detail.kind === 'shed') window.__shed++; });
  const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.findIndex((i) => i && String(i).startsWith('tool_')));`);
await run(`
  window.__near = () => { const at = t.player(); let best = null, least = 1e9; for (const k of __chunkDataManager.getLoadedKeys()) { const c = __chunkDataManager.getChunk(k), a = c?.treePositions; for (let i = 0; a && i + 4 < a.length; i += 5) { const x = a[i] + c.cx * 32, z = a[i + 2] + c.cz * 32, d = Math.hypot(x - at.x, z - at.z); if (d < least) { least = d; best = { x, y: a[i + 1], z }; } } } return best; };
  window.__tree = __near(); await t.goto(__tree.x + 1.9, __tree.z); await t.wait(900); t.lookAt(__tree.x, __tree.y + 1.6, __tree.z); await t.wait(400);`);
await shot('1-before');
const given = [];
for (let n = 0; n < 5; n++) {
  await blow();
  await page.waitForTimeout(320);
  if (n === 0) await shot('2-blow');
  await page.waitForTimeout(250);
  if (n === 0) await shot('3-falling');
  await page.waitForTimeout(500);
  given.push(await shed());
}
check('snow comes down at the first blow', given[0] > 0, given.join(' '));
check('and less and less after it', given[4] < given[0]);
const fallen = () => run('const n = __near(); return Math.hypot(n.x - __tree.x, n.z - __tree.z) > 0.01;');
let blows = 0;
while (blows++ < 40 && !(await fallen())) { await blow(); await page.waitForTimeout(620); }
await shed();
let heap = 0;
for (let n = 0; n < 40 && !heap; n++) { await page.waitForTimeout(150); heap = await shed(); }
await shot('4-crash');
check('and in a heap where the crown comes down', heap > 0, `${heap}`);
console.log(`${failed} failed, ${errors} errors`);
await browser.close();
process.exit(failed || errors ? 1 : 0);
