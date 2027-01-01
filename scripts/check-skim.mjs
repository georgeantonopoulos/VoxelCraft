// Stones thrown over the water with real clicks: level from the edge one skips, rings and slaps along its way, and the
// game says how often, crouched too; lobbed high it goes in, and the game says how it is done.
//   node scripts/check-skim.mjs [out dir] [url] [seed]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const [out = 'output/skim', at = 'http://localhost:3000', seed] = process.argv.slice(2), url = at.replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'] });
let errors = 0, failed = 0;
const ok = (good, what) => { if (!good) failed++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`); };
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 200)); } });
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`), wait = (ms) => page.waitForTimeout(ms);
await page.goto(`${url}/?test=shore&time=10&give=stone:12${seed ? `&seed=${seed}` : ''}`);
await page.waitForFunction('!!window.__vcTest');
await run(`window.__said = []; window.__slaps = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text));
  addEventListener('vc-audio-water', (e) => { if (e.detail.kind === 'skim') __slaps.push(performance.now()); }); await t.ready();`);
await page.mouse.move(640, 360); await page.mouse.click(640, 360); await wait(400);
// Down to the water's edge.
await page.keyboard.down('KeyW'); await wait(900); await page.keyboard.up('KeyW'); await wait(400);
const way = await run('return t.camera().yawDeg;');
const hurl = async (down, shots = '') => {
  await run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.indexOf('stone')); t.look(${way}, ${-down}); __slaps.length = 0; await t.frames(12);`);
  await page.mouse.down({ button: 'right' }); await wait(60); await page.mouse.up({ button: 'right' });
  if (shots) { await wait(700); await page.screenshot({ path: `${out}/${shots}-1.png` }); await wait(150); await page.screenshot({ path: `${out}/${shots}-2.png` }); }
  await wait(3600);
  return run('return __slaps.length');
};
const said = () => run('return __said.splice(0)');
const steep = await hurl(-45); await wait(2000);
ok(steep === 0 && (await said()).some((s) => /low and flat/.test(s)), 'lobbed high it goes in, and the game says how a stone skips');
const flat = [await hurl(0, 'level')];
ok((await said()).some((s) => /skip/.test(s)), 'the first that skips is told of');
for (let i = 0; i < 3; i++) flat.push(await hurl(2));
await page.keyboard.press('KeyZ'); await wait(700);
const low = []; for (let i = 0; i < 4; i++) low.push(await hurl(2, i ? '' : 'low'));
ok(flat.every((n) => n > 0), `standing: ${flat.join(', ')} skips`);
ok(low.every((n) => n > 0), `crouched: ${low.join(', ')} skips`);
const lines = await said(); console.log(lines.join(' | '));
const best = Math.max(...flat, ...low);
ok(Number(await run("return localStorage.getItem('vc-skims-v1')")) === best, `the best is remembered: ${best}`);
console.log(`failed ${failed}, errors ${errors}`);
await browser.close();
process.exit(failed || errors ? 1 : 0);
