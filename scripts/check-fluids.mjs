// Water, fire and gas that are worked out, asked in the running game:
//   node scripts/check-fluids.mjs [out dir] [url] [webgl]
// Water: a stone makes waves that run outward and die down. Fire: it burns, leans with the wind, a stick laid on it with
// a real click makes it burn higher and is gone after a while. Gas: smoke gathers under a roof, and rain ends it in steam.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'output/fluids', url = process.argv[3] ?? 'http://localhost:3000';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu'] });
let bad = 0;
const say = (good, what) => { if (!good) bad++; console.log(good ? 'ok  ' : 'FAIL', what); };
const open = async (query) => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on('pageerror', (e) => say(false, `page error: ${e.message}`));
  await page.goto(`${url}/?test=${query}${process.argv[4] === 'webgl' ? '&gpu=webgl' : ''}`);
  await page.waitForFunction('!!window.__vcTest');
  const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`);
  await run('await t.ready();');
  return { page, run };
};

{
  const { page, run } = await open('shore');
  await run(`const y = t.camera().yaw, P = t.player(); window.F = [-Math.sin(y), -Math.cos(y)]; let d = 2; while (4.5 - t.groundAt(P.x + F[0] * d, P.z + F[1] * d) < 0.6) d += 0.5;
    window.W = [P.x + F[0] * d, P.z + F[1] * d]; t.fly(true); t.teleport(W[0] - F[0] * 2.4, 5.5, W[1] - F[1] * 2.4); t.look(t.camera().yawDeg, -28); await t.wait(600);
    window.rough = async (ms, r) => { let most = 0; for (const till = performance.now() + ms; performance.now() < till;) { await t.frames(1); for (let a = 0; a < 6.2; a += 0.5) most = Math.max(most, Math.abs(__liveWater.heave(W[0] + Math.cos(a) * r, W[1] + Math.sin(a) * r))); } return most; };`);
  const calm = await run('return rough(500, 1);');
  await run('__stirs.drop(W[0], W[1], 0.2, 0.08);');
  const [near, later] = [await run('return rough(900, 0.5);'), await run('return rough(1500, 1.8);')];
  await page.screenshot({ path: `${out}/1-water.png` });
  // Felt where it is, not mirrored: something lifted 4 m to one side of the player, and nothing on the other.
  const sides = await run(`const P = t.player(), one = async (s) => { let here = 0, there = 0; __stirs.drop(P.x, P.z + s * 4, 0.3, 0.1); for (let i = 0; i < 14; i++) { await t.frames(1); here = Math.max(here, Math.abs(__liveWater.heave(P.x, P.z + s * 4))); there = Math.max(there, Math.abs(__liveWater.heave(P.x, P.z - s * 4))); } await t.wait(5000); return [here, there]; }; return [await one(1), await one(-1)];`);
  say(sides.some(([here]) => here > 0.004) && sides.every(([here, there]) => here < 0.004 || there < here / 4), `it is felt where it is (${sides.map((s) => s.map((v) => (v * 1000).toFixed(1)).join(' / ')).join(', ')} mm)`);
  await page.waitForTimeout(9000);
  const after = await run('return rough(500, 1);');
  say(near > calm + 0.003 && later > 0.0008 && after < near / 4, `a drop makes waves (${(calm * 1000).toFixed(1)} mm before, ${(near * 1000).toFixed(1)} near, ${(later * 1000).toFixed(1)} at 1.8 m, ${(after * 1000).toFixed(1)} mm after)`);
  await page.close();
}
{
  const { page, run } = await open('fire&time=15&give=stick:3');
  await run(`window.H = [...__burners.hearths.values()][0]; const p = t.player(), x = H.x - p.x, z = H.z - p.z, l = Math.hypot(x, z); t.teleport(H.x - x / l * 1.8, H.y + 1, H.z - z / l * 1.8); t.lookAt(H.x, H.y + 0.05, H.z);
    window.mean = async (n) => { const all = []; for (let i = 0; i < n; i++) { all.push(await __air.stats(__three.gl)); await t.wait(150); } const m = (k) => all.reduce((s, a) => s + a[k], 0) / n; return { flame: m('flame'), smoke: m('smoke'), steam: m('steam'), smokeAt: m('smokeAt') }; }; await t.wait(4000);`);
  const plain = await run('return mean(16);');
  await page.screenshot({ path: `${out}/2-fire.png` });
  say(plain.flame > 0.45 && plain.flame < 3 && plain.smoke > 20, `it burns ${plain.flame.toFixed(2)} m high and smokes`);
  await run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.indexOf('stick')); await t.frames(10);`);
  const items = await run('return __itemBodies.size;');
  for (let i = 0; i < 2; i++) { await page.mouse.move(640, 360); await page.mouse.down({ button: 'right' }); await page.waitForTimeout(60); await page.mouse.up({ button: 'right' }); await page.waitForTimeout(700); }
  const laid = await run('return __itemBodies.size;');
  await page.waitForTimeout(2800);
  const fed = await run('return mean(16);');
  await page.screenshot({ path: `${out}/3-fed.png` });
  await page.waitForTimeout(14000);
  const left = await run('return __itemBodies.size;');
  say(laid === items + 2 && left === items, `two sticks laid on it (${items} things, ${laid}, ${left} after)`);
  say(fed.flame > plain.flame * 1.08, `it burns higher for them (${plain.flame.toFixed(2)} m, ${fed.flame.toFixed(2)} m)`);

  // Walked past, once each way: it leans after the walker.
  const pulled = [], ways = [], stood = await run('const p = t.player(); return [p.x, p.y, p.z];');
  for (const d of [1, -1]) {
    const lean = 'const s = []; for (let i = 0; i < 5; i++) { s.push((await __air.stats(__three.gl)).leans[1]); await t.wait(60); } return s.reduce((a, b) => a + b) / 5;';
    await run(`t.teleport(H.x - 0.85, H.y + 0.9, H.z - ${d} * 2.6); await t.wait(700); t.lookAt(H.x - 0.85, H.y + 0.9, H.z + ${d} * 9); await t.wait(1500);`);
    const was = await run(lean);
    await page.keyboard.down('w'); await page.waitForTimeout(1100); await page.keyboard.up('w'); await page.waitForTimeout(450);
    pulled.push((await run(lean) - was) * d); ways.push(await run('return t.player().z - H.z;'));
  }
  say(pulled[0] + pulled[1] > 0.12, `it leans after somebody who walks past (${pulled.map((v) => (v * 100).toFixed(0)).join(', ')} cm; they came to ${ways.map((v) => v.toFixed(1)).join(', ')} m)`);
  await run(`t.teleport(${stood}); t.lookAt(H.x, H.y + 0.05, H.z);`);
  await run(`window.__logStore.getState().addLogs(Array.from({ length: 14 }, (_, i) => ({ id: 'roof' + i, kind: 'plank', state: 'placed', length: 3, radius: 0.14, bark: '#5b4a38', position: [H.x - 1.8 + i * 0.27, H.y + 2.3, H.z], rotation: [0.7071, 0, 0, 0.7071] }))); await t.wait(9000);`);
  const roofed = await run('return mean(8);');
  await page.screenshot({ path: `${out}/4-roof.png` });
  say(roofed.smokeAt < 2.5, `under a roof its smoke stays below it (hangs at ${roofed.smokeAt.toFixed(2)} m, in the open at ${plain.smokeAt.toFixed(2)})`);
  await run(`const s = window.__logStore.getState(); s.removeLogs ? s.removeLogs(Array.from({ length: 14 }, (_, i) => 'roof' + i)) : Array.from({ length: 14 }, (_, i) => s.removeLog('roof' + i)); __weather.set('rain');`);
  await page.waitForFunction('__burners.hearths.size === 0', null, { timeout: 90000 }).catch(() => say(false, 'the rain never put it out'));
  await page.waitForTimeout(700);
  const steam = await run('return __air.stats(__three.gl);');
  await page.screenshot({ path: `${out}/5-steam.png` });
  say(steam.steam > 60, `it goes out in steam (${steam.steam.toFixed(0)})`);
  await page.waitForTimeout(26000);
  say(await run('return !__air.picture.visible;'), 'and in the end nothing is worked out any more');
}
await browser.close();
process.exit(bad ? 1 : 0);
