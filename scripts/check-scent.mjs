// Does the wind carry one's scent to the animals: walks up to a doe with real keys, once with the wind behind and once
// into it, crouched, and says how near one came before it looked up.
//   node scripts/check-scent.mjs [out dir] [url]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const [out = 'output/scent', at = 'http://localhost:3000'] = process.argv.slice(2), url = at.replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
let errors = 0, failed = 0;
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 200)); } });
const ok = (good, what) => { if (!good) failed++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`); };
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`);
const wait = (ms) => page.waitForTimeout(ms), shot = (name) => page.screenshot({ path: `${out}/${name}.png` });

await page.goto(`${url}/?test=animals&time=10`);
await page.waitForFunction('!!window.__vcTest');
await run('window.__said = []; addEventListener("vc-hud-note", (e) => __said.push(e.detail.text)); await t.ready();');
await page.mouse.move(640, 360);
const from = await run('const p = t.player(); return { x: p.x + 0.382 * 12, z: p.z - 0.924 * 12 };'); // (clear of the trees)

/** Walks at a doe `far` metres off, the wind going the same way (1) or against (-1), until it minds. */
const comeUp = async (way, far, low, name) => {
  await run(`await t.goto(${from.x - way * 0.924 * far / 2}, ${from.z - way * 0.382 * far / 2}); await t.frames(20); const p = t.player(); t.lookAt(p.x + ${way * 92.4}, p.y + 1, p.z + ${way * 38.2}); await t.frames(5);
    __animals([{ who: 'doe', ahead: ${far}, turn: 1.2, state: 'graze' }]); __wildlife.release(); const g = __wildlife.groups.find((g) => g.kind === 'deer'); g.timer = 999; g.fed = 0; g.tires = 999;`);
  if (low) { await page.keyboard.down('KeyZ'); await wait(400); }
  await page.keyboard.down('KeyW');
  let seen = null, near = Infinity;
  for (let i = 0; i < 300 && !seen; i++) {
    const m = await run(`const g = __wildlife.groups.find((g) => g.kind === 'deer'), a = g.members[0], p = t.player(); if (g.state === 'graze') { g.timer = 999; g.needs.thirst = 0; } t.lookAt(a.x, a.y + 1, a.z); return { state: g.state, smells: !!g.smells, nosing: !!a.nosing, d: Math.hypot(a.x - p.x, a.z - p.z) };`);
    near = Math.min(near, m.d);
    if (m.state !== 'graze') seen = m; else if (m.d < 3) break;
    await wait(80);
  }
  await page.keyboard.up('KeyW');
  await wait(900); await run('const c = __three.camera; c.zoom = 5; c.updateProjectionMatrix(); await t.frames(12);'); await shot(`${name}-close`);
  await run('const c = __three.camera; c.zoom = 1; c.updateProjectionMatrix(); await t.frames(12);'); await shot(name);
  if (low) await page.keyboard.up('KeyZ');
  return { ...seen, near };
};

const down = await comeUp(1, 44, false, '1-wind-behind');
ok(down.smells && down.near > 29, `with the wind behind it smells one at ${down.near.toFixed(1)} m (${down.state}, nose ${down.nosing ? 'up' : 'down'})`);
await wait(2500);
const said = await run('return __said');
ok(said.some((l) => /wind took your scent/.test(l)), `and the game says how it goes (${said.join(' | ')})`);
await shot('2-said');
const up = await comeUp(-1, 30, true, '3-into-the-wind');
ok(!up.smells && up.near < 15, `into the wind, crouched, one comes to ${up.near.toFixed(1)} m (${up.state ?? 'never seen'})`);
console.log(`failed ${failed}, errors ${errors}`);
await browser.close();
process.exitCode = failed || errors ? 1 : 0;
