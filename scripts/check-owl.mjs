// The tawny owl through a day and an evening: asleep on its bough with small birds scolding it, written into the field
// notes, frightened off by a run at its tree, awake at dusk, on the wing between the trees, and back for the whistle.
//   node scripts/check-owl.mjs [out dir] [url] [seed]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const [out = 'output/owl', at = 'http://localhost:3000', seed] = process.argv.slice(2), url = at.replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'] });
let errors = 0, failed = 0;
const ok = (good, what) => { if (!good) failed++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`); return good; };
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 200)); } });
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest, owl = () => __wildlife.groups.find((g) => g.kind === 'owl'), a = () => owl().members[0];
  const lens = (f) => { __three.camera.fov = f; __three.camera.updateProjectionMatrix(); }, look = () => t.lookAt(a().x, a().y + 0.2, a().z); ${body} })()`), wait = (ms) => page.waitForTimeout(ms);
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const until = async (what, seconds) => { for (let i = 0; i < seconds * 5; i++) { const v = await run(`return ${what}`); if (v) return v; await wait(200); } return null; };

await page.goto(`${url}/?test=owl&time=11${seed ? `&seed=${seed}` : ''}`);
await page.waitForFunction('!!window.__vcTest');
await run(`window.__cries = {}; addEventListener('vc-audio-animal', (e) => { __cries[e.detail.what] = (__cries[e.detail.what] ?? 0) + 1; }); await t.ready();`);
await page.mouse.move(640, 360); await page.mouse.click(640, 360);

// By day.
await run('__wildlife.unseen(true); await t.wait(1500);');
ok(await run('return owl().state === "ground" && a().spot.high && a().head > 0.9'), 'by day it sits on a bough, eyes shut'); await run('__wildlife.unseen(false);');
const seat = await run('return { x: a().x, y: a().y, z: a().z, over: a().y - t.groundAt(a().x, a().z), yaw: a().yaw }');
ok(seat.over > 2.5 && seat.over < 14, `${seat.over.toFixed(1)} m over the ground`);
await run(`await t.goto(a().x + Math.sin(a().yaw) * 7.5, a().z + Math.cos(a().yaw) * 7.5); await t.wait(1200); look(); lens(24); await t.wait(900);`);
await shot('found');
ok(await run('return owl().state === "ground"'), 'somebody who walks up quietly to 7.5 m leaves it where it is');
ok(await run('return a().head < 0.1'), 'but it opens its eyes');
ok(!!(await until(`Object.values(localStorage).some((v) => /"owl"/.test(v))`, 12)), 'the field notes have a page for it');
// The small birds: a flock put in the wood, and its rest over.
// (Where none happen to live near by just now, three are let fly past.)
let scolds = null;
for (let go = 0; go < 2 && !scolds; go++) {
await run(`__wildlife.unseen(true); lens(40); if (!__wildlife.groups.some((g) => g.kind === 'bird' && Math.hypot(g.members[0].x - a().x, g.members[0].z - a().z) < 45)) {
  const o = a(), x = o.x + 25, z = o.z, y = o.y + 9; __wildlife.groups.push({ kind: 'bird', state: 'fly', timer: 3, tx: x, ty: y, tz: z, members: [0, 1, 2].map((i) => ({ ...o, x: x + i, y, z, vx: 0, vy: 0, vz: 0, seed: i / 3, species: 'bird', spot: undefined, sat: false, head: 0, habit: undefined })) }); }
  owl().owl.rest = 0; owl().owl.scolded = 0;`);
scolds = await until('(__cries.chink ?? 0) > 6 && owl().owl.scolded > 0', 60);
}
ok(!!scolds, `small birds have found it and scold (${await run('return __cries.chink ?? 0')} cries)`); await shot('scolded');
await run('__wildlife.unseen(false); owl().owl.scolded = 0;');
await run(`await t.goto(${seat.x} + 1.5, ${seat.z} + 1.5);`);
if (await run(`return Math.hypot(a().x - ${seat.x}, a().z - ${seat.z}) < 1 && ${seat.over} < 5`)) ok(!!(await until('!a().sat', 4)), 'who stands right under it sees it leave');

// At dusk. Every frame of three glides is watched, by the game's own clock: between two pictures of an uneven second the wall's says anything.
await run('__owl(); __wildlife.unseen(true); t.setTime(18.6); await t.wait(1500); owl().timer = 1; ');
await run(`window.__fly = { most: 0, low: 99, landed: [], glides: 0, inside: 0 }; let p = null, was = 'ground', then = __three.clock.elapsedTime; const watch = () => {
  const o = owl(), now = __three.clock.elapsedTime; if (o && now !== then) { const b = o.members[0], dt = Math.max(0.004, now - then); then = now;
    if (p && p.b === b) __fly.most = Math.max(__fly.most, Math.hypot(b.x - p.x, b.y - p.y, b.z - p.z) / Math.max(dt, 1 / 60));
    p = { b, x: b.x, y: b.y, z: b.z }; if (o.state !== 'ground') { __fly.low = Math.min(__fly.low, b.y - t.groundAt(b.x, b.z)); if (was === 'ground') __fly.glides++; }
    else if (was !== 'ground') __fly.landed.push(b.spot.high ? 'bough' : 'mouse'); was = o.state; }
  requestAnimationFrame(watch); }; watch();`);
await until('owl().state === "fly"', 20); await wait(900); await run('look(); lens(30); await t.frames(4);'); await shot('glide');
for (let i = 0; i < 4; i++) { await until('owl().state === "ground"', 40); await run('owl().timer = Math.min(owl().timer, 1.5)'); await until('owl().state !== "ground"', 12); }
await until('owl().state === "ground" && a().spot.high', 90);
const f = await run('return __fly');
ok(f.glides >= 3 && f.landed.length >= 3, `it goes from place to place: ${f.landed.join(', ')}`);
ok(f.most < 11, `without a jump (never faster than ${f.most.toFixed(1)} m/s)`);
await run('look(); lens(22); await t.wait(700);'); await shot('perched');
await run('__cries.hoot = 0; __cries.kewick = 0; owl().owl.calls = 0.5; owl().timer = 60;');
ok(!!(await until('(__cries.hoot + __cries.kewick) > 0', 12)), 'it calls');
// The whistle.
await run(`__cries.hoot = 0; owl().owl.calls = 60; owl().tired = 0; owl().timer = 60; const w = a(); await t.goto(w.x + 38, w.z + 10); await t.wait(1500); dispatchEvent(new CustomEvent('vc-audio-whistle'));`);
const came = await until('(() => { const p = t.player(), d = Math.hypot(a().x - p.x, a().z - p.z); return a().sat && a().spot.high && d < 27 ? d.toFixed(1) : 0; })()', 40);
const wolves = await run("return __wildlife.groups.some((g) => g.kind === 'wolf')"); // where a pack hears it, that answers and the owl keeps still
const answers = !came && (wolves || await run('return __cries.hoot > 0'));
ok(!!came || answers, came ? `whistled for in the dark it comes, and sits ${came} m off` : wolves ? 'whistled for where wolves live, those answer' : 'whistled for where there is no good bough, it answers from its own'); if (!came && !answers) console.log('     ', await run('const p = t.player(); return JSON.stringify([owl().state, a().spot, owl().called, owl().tired, Math.hypot(a().x - p.x, a().z - p.z), p, __cries])')); await run('look(); lens(26); await t.wait(700);'); await shot('came');
// Its tree is felled under it, by somebody it does not mind.
await run(`await until0(); async function until0() { for (let i = 0; i < 200 && !(owl().state === 'ground' && a().spot.high); i++) await t.wait(200); } owl().timer = 60; const r = a().spot.root;
  for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) { const cx = Math.floor(r.x / 32) + dx, cz = Math.floor(r.z / 32) + dz, c = __chunkDataManager.getChunk(cx + ',' + cz); if (!c?.treePositions) continue;
    const p = c.treePositions, keep = []; for (let i = 0; i < p.length; i += 5) if (Math.hypot(cx * 32 + p[i] - r.x, cz * 32 + p[i + 2] - r.z) > 0.1) keep.push(...p.slice(i, i + 5)); c.treePositions = new Float32Array(keep); }`);
ok(!!(await until('owl().state !== "ground"', 4)), 'its tree gone, it does not stay sitting in the air');
await browser.close();
console.log(`failed ${failed}, errors ${errors}`);
process.exit(failed || errors ? 1 : 0);
