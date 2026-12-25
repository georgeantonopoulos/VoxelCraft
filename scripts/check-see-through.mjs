// Pushes the player's face into solid things (trunks, boulders, standing stones, cave walls, low roofs)
// while looking about, and says in how many frames one of them came inside the picture's near edge: there one sees through it.
//   node scripts/check-see-through.mjs [out dir] [url] [scene ...]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'output/see-through', url = (process.argv[3] ?? 'http://localhost:3000').replace(/\/$/, ''), scenes = process.argv.length > 4 ? process.argv.slice(4) : ['stones', 'forest', 'cave', 'dug'];
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu'] });
let failed = 0;
const press = async (scene) => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`);
  await page.goto(`${url}/?test=${scene === 'dug' ? 'cliff' : scene}&time=12${process.env.QUERY ?? ''}`);
  await page.waitForFunction('!!window.__vcTest', null, { timeout: 60000 });
  await run(`await t.ready(); await t.wait(500);
    window.__seen = []; const { camera, THREE } = __three, eye = new THREE.Vector3(), at = new THREE.Vector3(), d = new THREE.Vector3();
    const look = () => { requestAnimationFrame(look); camera.getWorldPosition(eye); let worst = null;
      // Rays from the eye to the corners, edges and middle of the near edge, and a ring between.
      for (let i = 0; i < 17; i++) { const a = (i / 16) * Math.PI * 2, r = i === 16 ? 0 : 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
        at.set(Math.cos(a) * r, Math.sin(a) * r, camera.coordinateSystem === 2001 ? 0 : -1).unproject(camera); d.copy(at).sub(eye); const far = d.length(); d.divideScalar(far);
        const hit = __vcDebug.near(eye.x, eye.y, eye.z, d.x, d.y, d.z, far) ?? (__ropes.around?.density(at.x, at.y, at.z) > 0.5 ? 'drawn rock' : null); if (hit) worst = hit; }
      __seen.push(worst); };
    look();`);
  if (scene === 'dug') {
    // Into the rock with a pickaxe, down and along, pressed against what is left of it.
    await run(`t.give('pickaxe'); const inv = __inventoryStore.getState(), id = Object.keys(inv.customTools).at(-1); t.select(inv.inventorySlots.indexOf('pickaxe') + 1 || inv.inventorySlots.indexOf(id) + 1); await t.wait(900);`);
    const { yawDeg: yaw } = await run('return t.camera();');
    await page.keyboard.down('KeyW'); await page.mouse.move(640, 360);
    for (let i = 0; i < 30; i++) {
      await run(`t.look(${yaw} + ${[0, 25, -25, 0, 60, -60][i % 6]}, ${[-60, -25, -35, 10, -10, 35][(i * 5) % 6]});`);
      await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up(); await page.waitForTimeout(430);
      if (i % 5 === 4) await page.keyboard.press('Space', { delay: 60 });
      if (i % 10 === 9) await page.screenshot({ path: `${out}/${scene}-${i}.png` });
    }
    await page.keyboard.up('KeyW');
  } else
  // Eight ways out from here, each walked for a while against whatever stands there.
  for (let i = 0; i < 8; i++) {
    await run(`const c = t.camera(); t.look(${i * 45 + 10}, 5); await t.frames(2);`);
    await page.keyboard.down('KeyW');
    for (const [turn, pitch] of [[0, 5], [35, 30], [-35, -20]]) { await page.waitForTimeout(300); await page.keyboard.press('Space', { delay: 60 }); await page.waitForTimeout(250); await run(`t.look(${i * 45 + 10} + ${turn}, ${pitch});`); }
    await page.waitForTimeout(250);
    await page.keyboard.up('KeyW');
  }
  const seen = await run('return __seen;'), bad = seen.filter(Boolean), kinds = [...new Set(bad)];
  await page.screenshot({ path: `${out}/${scene}.png` });
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${scene}: inside the near edge in ${bad.length} of ${seen.length} frames ${kinds.join(', ')}`);
  if (bad.length) failed++;
  await page.close();
};
// Two at a time.
const waiting = [...scenes];
await Promise.all([0, 1].map(async () => { for (let s; (s = waiting.shift()); ) await press(s).catch((e) => { failed++; console.log(`FAIL ${s}: ${String(e).slice(0, 160)}`); }); }));
await browser.close();
process.exit(failed ? 1 : 0);
