// Demoiselles, played: they sit on the flowers of the bank and fly out over the water; walked into, one leaves; two males
// whirl; with a rod held out and kept still one comes and sits on its tip, and is off at the first step.
//   node scripts/check-demoiselles.mjs [out dir] [url] [seed]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const [out = 'output/demoiselles', at = 'http://localhost:3000', seed] = process.argv.slice(2), url = at.replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'] });
let errors = 0, failed = 0;
const ok = (good, what) => { if (!good) failed++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`); return good; };
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 200)); } });
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest, d = window.__demoiselles; ${body} })()`), wait = (ms) => page.waitForTimeout(ms);
const until = async (expr, seconds) => { for (let i = 0; i < seconds * 5; i++) { if (await run(`return ${expr}`)) return true; await wait(200); } return false; };
await page.goto(`${url}/?test=demoiselles&time=11&give=rod${seed ? `&seed=${seed}` : ''}`);
await page.waitForFunction('!!window.__vcTest');
await run('await t.ready();');
await page.mouse.move(640, 360); await page.mouse.click(640, 360); await wait(500);
ok(await run('return d.all.length >= 3'), `${await run('return d.all.length')} by the water`);
await page.screenshot({ path: `${out}/bank.png` });

// Left alone they come and go, over the water and never in it.
await run(`window.__w = { seen: new Set(), low: 99, over: 0 }; window.__watch = setInterval(() => { for (const f of d.all) { __w.seen.add(f.state); const y = d.world.floor(f.x, f.z); __w.low = Math.min(__w.low, f.y - y); if (f.state === 'fly' && (t.groundAt(f.x, f.z) < 4.45 || __brooks.at(f.x, f.z) > 0.5)) __w.over++; } }, 50);`);
await wait(25000);
const life = await run('return { seen: [...__w.seen], low: __w.low, over: __w.over }');
ok(life.seen.includes('sit') && life.seen.includes('fly'), `they sit and fly (${life.seen.join(', ')})`);
ok(life.over > 10, 'out over the water');
ok(life.low > 0.03, `and never into it (${life.low.toFixed(2)} m)`);

// Up to one on foot.
await run('window.__one = await __demoiselleHere(2.6); __one.left = 60; await t.wait(300);');
await page.keyboard.down('KeyW');
let left = false;
for (let i = 0; i < 40 && !left; i++) { left = await run('t.lookAt(__one.x, __one.y, __one.z); if (__one.state !== "sit") return true; __one.left = 60; return false;'); await wait(50); }
await page.keyboard.up('KeyW');
ok(left, 'walked up to, it is off');

// Two males in the air near each other.
await until('d.all.filter((f) => f.male && !f.perch.hand).length >= 2', 20);
const whirls = await run(`const [a, b] = d.all.filter((f) => f.male); if (!b) return false; a.rest = b.rest = -1; b.x = a.x + 0.4; b.y = a.y + 0.2; b.z = a.z; for (const f of [a, b]) { f.left = -1; f.fear = 0; } b.state = 'fly'; b.way = []; window.__pair = [a, b]; return true;`);
ok(whirls && await until('__pair.some((f) => f.state === "whirl")', 8), 'two males whirl round each other');
await run('const m = __pair[0].mid; if (m) { const e = __three.camera.position, k = 1.3 / Math.max(1.3, Math.hypot(m.x - e.x, m.z - e.z)); t.fly(true); t.teleport(m.x + (e.x - m.x) * k, m.y - 0.75, m.z + (e.z - m.z) * k); t.lookAt(m.x, m.y, m.z); }'); await wait(120); await page.screenshot({ path: `${out}/whirl.png` });

// The rod held out, quite still.
await run(`t.fly(false); await __demoiselleHere(2.2); const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.indexOf('rod')); const p = t.player(); t.look(p.yaw ?? t.camera().yawDeg, -4);`);
ok(await until('d.tip.still > 3', 12), 'the rod is out, and still');
const came = ok(await until('d.all.some((f) => f.perch.hand && f.state === "sit")', 90), 'one comes and sits on its tip');
if (came) {
  await run('const f = d.all.find((f) => f.perch.hand); f.left = 30; t.lookAt(f.x, f.y, f.z); await t.wait(100);'); await wait(1500);
  await until('d.all.some((f) => f.perch.hand && f.state === "sit")', 60);
  await run('const f = d.all.find((f) => f.perch.hand); if (f) f.left = 30;'); await wait(800);
  await page.screenshot({ path: `${out}/rod.png` });
  await page.keyboard.down('KeyW'); await wait(500); await page.keyboard.up('KeyW');
  ok(await run('return !d.all.some((f) => f.perch.hand && f.state === "sit")'), 'one step and it is gone');
}
const notes = await run('return JSON.stringify(Object.entries(localStorage).filter(([k]) => k.startsWith("vc-journal-v1")))');
ok(/demoiselle/.test(notes), 'the field notes have a page about them');

// In rain they sit it out.
await run('__weather.set("rain")'); await wait(1000);
ok(await until('!d.world.awake', 40) && await until('d.all.every((f) => f.state === "sit")', 25), 'in rain they all sit');
console.log(`failed ${failed}, errors ${errors}`);
await browser.close();
process.exit(failed || errors ? 1 : 0);
