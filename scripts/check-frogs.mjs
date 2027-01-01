// Frogs, played: they sit by the river, leap in one after another before somebody who walks up, look out of the water
// again once it is quiet, and sing; their voice is recorded and the field notes know them.
//   node scripts/check-frogs.mjs [out dir] [url] [seed]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const [out = 'output/frogs', at = 'http://localhost:3000', seed] = process.argv.slice(2), url = at.replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'] });
let errors = 0, failed = 0;
const ok = (good, what) => { if (!good) failed++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`); };
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 200)); } });
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`), wait = (ms) => page.waitForTimeout(ms);
await page.goto(`${url}/?test=frogs&time=10${seed ? `&seed=${seed}` : ''}`);
await page.waitForFunction('!!window.__vcTest');
await run(`window.__plops = 0; window.__croaks = 0; addEventListener('vc-audio-water', (e) => { if (e.detail.kind === 'plunge') __plops++; });
  addEventListener('vc-audio-animal', (e) => { if (e.detail.what === 'croak') __croaks++; }); await t.ready();`);
await page.mouse.move(640, 360); await page.mouse.click(640, 360); await wait(500);
const mine = await run('window.__five = __frogs.all.slice(); return __five.map((f) => f.state)');
ok(mine.length >= 3, `${mine.length} frogs before one: ${mine.join(', ')}`);
await page.screenshot({ path: `${out}/before.png` });

// Up to them on foot, looking at the nearest that still sits.
await run('window.__seen = new Set(); window.__watch = setInterval(() => { for (const f of __five) __seen.add(f.state); }, 30);');
await page.keyboard.down('KeyW');
let shot = false;
for (let i = 0; i < 40; i++) {
  const left = await run('const p = t.player(), f = __five.filter((o) => o.state === "sit").sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0]; if (f) t.lookAt(f.x, f.y, f.z); return [f ? 1 : 0, __five.some((o) => o.state === "leap")];');
  if (left[1] && !shot) { shot = true; await page.screenshot({ path: `${out}/leap.png` }); }
  if (!left[0]) break;
  await wait(60);
}
await page.keyboard.up('KeyW'); await wait(1800);
const [after, plops, seen] = await run('return [__five.map((f) => f.state), __plops, [...__seen]]');
ok(after.every((s) => s !== 'sit' && s !== 'leap'), `walked up to, they are all in the water: ${after.join(', ')}`);
ok(plops >= 1 && seen.includes('leap') && seen.includes('dive'), `they leapt and dived (${seen.join(', ')}), ${plops} plops heard`);
await page.screenshot({ path: `${out}/after.png` });

// Back a few steps, and quiet: eyes come up.
await page.keyboard.down('KeyS'); await wait(2600); await page.keyboard.up('KeyS');
await run('const f = __five[0]; t.lookAt(f.x, 4.5, f.z);');
let out1 = false; for (let i = 0; i < 60 && !out1; i++) { await wait(500); out1 = await run('return __five.some((f) => f.state === "float" || f.state === "sit")'); }
ok(out1, 'left alone, one looks out of the water again');
await page.screenshot({ path: `${out}/float.png` });

// The song, recorded. It is silent before.
const quiet = await run('return __croaks');
ok(quiet === 0, 'by day, in the sun, they are silent');
await run('__frogs.song = 1; window.__heard = __audioManager.ambience.debugCapture(12); return 0'); await wait(13500);
const [croaks, peak] = await run('const h = await __heard; let m = 0; for (const v of h.left) m = Math.max(m, Math.abs(v)); return [__croaks, m];');
ok(croaks >= 3, `they sing: ${croaks} calls in 12 seconds, loudest ${peak.toFixed(3)}`);
ok(peak < 0.5, 'and not too loud');
const notes = await run('return JSON.stringify(Object.entries(localStorage).filter(([k]) => k.startsWith("vc-journal-v1")))');
ok(/frog/.test(notes), 'the field notes have a page about them');
console.log(`failed ${failed}, errors ${errors}`);
await browser.close();
process.exit(failed || errors ? 1 : 0);
