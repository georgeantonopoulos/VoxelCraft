// What stands about is drawn as one crowd over all chunks (core/render/crowd.ts):
// what is taken or felled must leave the picture at once, and come back only
// with its land. Real keys and clicks.
//   node scripts/check-taking.mjs [out dir] [url]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'output/taking', url = (process.argv[3] ?? 'http://localhost:3000').replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
let errors = 0, failed = 0;
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 300)); } });
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`);
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const check = (what, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more ? `  (${more})` : ''}`); };
// Every tree stands in two crowds, as it looks from near and from far; each draws it only within its own distance.
const drawn = () => run(`const s = __crowds.stats(), sum = (p) => Object.entries(s).reduce((n, [k, v]) => n + (k.startsWith(p) ? v : 0), 0); return { trees: Object.entries(s).reduce((n, [k, v]) => n + (/^tree:.*:high$/.test(k) ? v : 0), 0), far: Object.entries(s).reduce((n, [k, v]) => n + (/^tree:.*:low$/.test(k) ? v : 0), 0), sticks: s['lying:dry'] + s['lying:damp'], stones: sum('lying:rocks') };`);
/** What the land itself says stands there: only the chunks that are drawn (3 each way), for it remembers many more. */
const land = () => run(`
  const at = t.player(), cx = Math.floor(at.x / 32), cz = Math.floor(at.z / 32);
  let trees = 0; for (const k of __chunkDataManager.getLoadedKeys()) { const c = __chunkDataManager.getChunk(k); if (c && Math.max(Math.abs(c.cx - cx), Math.abs(c.cz - cz)) <= 3) trees += (c.treePositions?.length ?? 0) / 5; } return trees;`);

await page.goto(`${url}/?test=meadow&time=14&give=flintaxe`);
await page.waitForFunction('!!window.__vcTest', null, { timeout: 120000 });
await run('await t.ready(); await t.wait(1500);');

// A stick from the ground.
const stick = await run(`
  const at = t.player(); let best = null, least = 1e9;
  for (const k of __chunkDataManager.getLoadedKeys()) { const c = __chunkDataManager.getChunk(k), a = c?.stickPositions; for (let i = 0; a && i + 7 < a.length; i += 8) { if (a[i + 1] < -1000) continue; const x = a[i] + c.cx * 32, z = a[i + 2] + c.cz * 32, d = Math.hypot(x - at.x, z - at.z); if (d < least) { least = d; best = { x, y: a[i + 1], z }; } } }
  await t.goto(best.x + 1.1, best.z); await t.wait(900); t.lookAt(best.x, best.y, best.z); await t.wait(500); return best;`);
const before = await drawn();
await shot('1-stick');
await page.keyboard.press('KeyQ', { delay: 80 });
await page.waitForTimeout(500);
const after = await drawn();
await shot('2-stick-taken');
check('a stick taken up is no longer drawn on the ground', after.sticks === before.sticks - 1, `${before.sticks} -> ${after.sticks}, at ${stick.x.toFixed(1)}, ${stick.z.toFixed(1)}`);

// A tree.
await run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.findIndex((i) => i && String(i).startsWith('tool_'))); await t.wait(700);`);
const tree = await run(`
  window.__near = () => { const at = t.player(); let best = null, least = 1e9; for (const k of __chunkDataManager.getLoadedKeys()) { const c = __chunkDataManager.getChunk(k), a = c?.treePositions; for (let i = 0; a && i + 4 < a.length; i += 5) { const x = a[i] + c.cx * 32, z = a[i + 2] + c.cz * 32, d = Math.hypot(x - at.x, z - at.z); if (d < least) { least = d; best = { x, y: a[i + 1], z }; } } } return best; };
  const a = __near(); await t.goto(a.x + 1.6, a.z); await t.wait(900); t.lookAt(a.x, a.y + 1.2, a.z); await t.wait(300); return a;`);
const standing = await drawn(), stood = await land();
await shot('3-tree');
let blows = 0, fell = false;
while (blows < 30 && !fell) {
  await page.mouse.move(640, 360); await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up(); await page.waitForTimeout(620);
  blows++;
  fell = await run(`const n = __near(); return Math.hypot(n.x - ${tree.x}, n.z - ${tree.z}) > 0.01;`);
}
await page.waitForTimeout(300);
const down = await drawn(), left = await land();
await shot('4-felled');
check('the tree falls', fell, `${blows} blows`);
check('and stands in no crowd any more', down.trees === standing.trees - 1 && down.far === standing.far - 1 && left === stood - 1, `drawn ${standing.trees} -> ${down.trees}, land ${stood} -> ${left}`);

// Away, so that all of it is let go, and back.
const home = await run('return t.player();');
await run(`await t.goto(${home.x} + 400, ${home.z}); await t.wait(6000);`);
await shot('5-away');
await run(`await t.goto(${home.x}, ${home.z}); await t.wait(8000); t.lookAt(${tree.x}, ${tree.y + 1.2}, ${tree.z}); await t.wait(400);`);
await shot('6-back');
const back = await run(`const n = __near(); return Math.hypot(n.x - ${tree.x}, n.z - ${tree.z});`);
check('it does not stand again when the land is loaded anew', back > 0.01);
const again = await drawn(), now = await land();
check('crowds hold what is loaded and nothing left over', again.trees - now === down.trees - left && again.far === again.trees, `drawn ${down.trees} -> ${again.trees}, land ${left} -> ${now}`);

console.log(`errors: ${errors}`);
await browser.close();
process.exit(errors || failed ? 1 : 0);
