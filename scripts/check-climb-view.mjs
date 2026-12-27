// How the view behaves while climbing a rope: per drawn frame, how much the eye
// shakes (its speed changing sign or jumping) and whether rock comes nearer than
// the picture can draw (then one sees through it). Real clicks and keys.
//   node scripts/check-climb-view.mjs [out dir] [url] [seed]
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const out = process.argv[2] ?? 'output/climb-view', url = (process.argv[3] ?? 'http://localhost:3000').replace(/\/$/, ''), seed = process.argv[4] ?? '1337';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const errors = [];
page.on('pageerror', (e) => { errors.push(e.message); console.log('page error:', e.message); });
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`);
const click = async (button, wait = 0) => { await page.mouse.move(640, 360); await page.mouse.down({ button }); await page.waitForTimeout(60); await page.mouse.up({ button }); await page.waitForTimeout(wait); };
const rope = () => run('return __ropes.all[0]?.state ?? "none";');
const until = async (states) => { for (let i = 0; i < 90; i++) { const s = await rope(); if (states.includes(s)) return s; await page.waitForTimeout(100); } return rope(); };

await page.goto(`${url}/?test=cliff&time=11&seed=${seed}`);
await page.waitForFunction('!!window.__vcTest', null, { timeout: 60000 });
await run('await t.ready(); await t.wait(1800);');
const { yawDeg: yaw } = await run('return t.camera();');
let state = 'none';
for (const over of [6, 10, 3, 14]) {
  await run(`for (let p = -10; p < 80; p += 1.5) { t.look(${yaw}, p); await t.frames(1); if (!t.aim() || t.aim().distance > 30) { t.look(${yaw}, p + ${over}); await t.frames(2); break; } } await t.wait(200);`);
  await click('right', 450);
  await until(['lying']);
  await click('right', 200);
  state = await until(['held', 'none']);
  if (state === 'held') break;
  await page.waitForTimeout(500);
}
if (state !== 'held') { console.log('the hook never held'); await browser.close(); process.exit(1); }
await run(`t.look(${yaw}, 25); await t.wait(400);`);
// Every drawn frame: where the eye is, and how deep the corners of the picture's near edge are in rock (over 0: one sees through it).
await run(`window.__eye = []; window.__eyeOn = true; let seen = -1; const { camera, THREE, clock } = __three, p = new THREE.Vector3(), { climber, around } = __ropes;
  const look = () => { if (!window.__eyeOn) return; if (clock.elapsedTime === seen) { requestAnimationFrame(look); return; } seen = clock.elapsedTime; let deep = -9;
    for (const [x, y] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) { p.set(x, y, camera.coordinateSystem === 2001 ? 0 : -1).unproject(camera); deep = Math.max(deep, around.density(p.x, p.y, p.z) - 0.5); }
    camera.getWorldPosition(p);
    __eye.push([clock.elapsedTime * 1000, p.x, p.y, p.z, deep, climber.hanging ? 1 : 0, climber.line ? 1 : 0, climber.over ? 1 : 0, __vcDebug.eyeGap ? __vcDebug.eyeGap().gap - __vcDebug.eyeGap().least : 9]); requestAnimationFrame(look); };
  requestAnimationFrame(look);`);
await page.keyboard.down('KeyW');
for (let i = 0; i < 6; i++) {
  // Looking about, as one does.
  await run(`t.look(${yaw} + ${[0, 50, -50, 0, 70, -70][i]}, ${[25, -10, -10, -35, 40, 40][i]});`);
  await page.waitForTimeout(1300);
  await page.screenshot({ path: `${out}/${i}.png` });
}
await page.keyboard.up('KeyW');
const eye = await run('window.__eyeOn = false; return __eye;');
writeFileSync(`${out}/eye.json`, JSON.stringify(eye));
const on = eye.filter((e) => e[6]), frames = [];
for (let i = 1; i < on.length; i++) { const dt = Math.max(0.004, (on[i][0] - on[i - 1][0]) / 1000); frames.push({ dt, v: [1, 2, 3].map((k) => (on[i][k] - on[i - 1][k]) / dt) }); }
// Shake: how unsteady the speed is from one frame to the next, by the game's own clock (m/s), and how often it halves or doubles.
let sum = 0, worst = 0, lurches = 0;
for (let i = 1; i < frames.length; i++) {
  const change = Math.hypot(...frames[i].v.map((v, k) => v - frames[i - 1].v[k])); sum += change * change; worst = Math.max(worst, change);
  if (change > 0.6) lurches++;
}
const rough = Math.sqrt(sum / Math.max(1, frames.length));
const ms = frames.map((f) => f.dt * 1000).sort((a, b) => a - b), through = on.filter((e) => e[4] > 0);
console.log(`on the rope for ${on.length} frames (hanging in ${on.filter((e) => e[5]).length}), a frame every ${ms[ms.length >> 1]?.toFixed(0)} ms, slowest ${ms.at(-1)?.toFixed(0)}; up ${on.length ? (on.at(-1)[2] - on[0][2]).toFixed(1) : 0} m`);
console.log(`shake: the speed changes by ${rough.toFixed(2)} m/s from frame to frame, worst ${worst.toFixed(1)}, lurches in ${lurches} frames of ${frames.length}`);
console.log(`the picture's near edge was inside rock in ${through.length} frames`);
console.log(`nearest solid thing: ${(Math.min(...on.map((e) => e[8] ?? 9)) * 100).toFixed(1)} cm beyond the near edge`);
await browser.close();
const bad = [...errors, ...(on.length < 100 ? ['hardly climbed'] : []), ...(through.length ? ['the view went into rock'] : []), ...(lurches > frames.length * 0.02 ? ['the view lurched'] : [])];
console.log(bad.length ? `FAIL ${bad.join('; ')}` : 'fine');
process.exit(bad.length ? 1 : 0);
