#!/usr/bin/env node
/**
 * Do things leave trails? Moves the view past close trees, stops the world dead in the middle of it, and compares the
 * picture as it was in motion with the same view once it has settled. Trails are what is only in the first.
 *
 *   URL=http://localhost:3000 [SHARE=0.67] node scripts/check-trails.mjs <out dir>
 * SHARE: the scene drawn with so many of the picture's pixels per side (`t.sharpness`).
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-unsafe-webgpu', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
p.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
const png = async (name) => { const s = await p.screenshot({ path: `${out}/${name}.png` }); return s.toString('base64'); };
for (const [scene, query] of [['forest', 'forest&time=11&give=axe'], ['meadow', 'meadow&time=16&give=lamp']]) {
  await p.goto(`${process.env.URL ?? 'http://localhost:3000'}/?test=${query}`);
  await p.waitForFunction('!!window.__vcTest');
  await p.evaluate('window.__vcTest.ready().then(() => 1)');
  await p.addStyleTag({ content: '#vc-hud{display:none}' });
  await p.evaluate((share) => window.__vcTest.sharpness(share), Number(process.env.SHARE ?? 1));
  await p.evaluate(async () => { const t = window.__vcTest; for (let i = 1; i <= 14; i++) { t.select(i); if (t.state().selected) break; } await t.wait(1500); });
  for (const [move, key, turn] of [['aside', 'KeyD', 0], ['turning', null, 0.02], ['ahead', 'KeyW', 0]]) {
    const start = await p.evaluate(() => { const c = window.__vcTest.player(); return { x: c.x, z: c.z }; });
    if (key) await p.keyboard.down(key);
    if (turn) await p.evaluate((turn) => { let yaw = 0.4; window.__turning = true; const go = () => { if (!window.__turning) return; yaw += turn; window.__vcDebug.look(yaw, -0.12); requestAnimationFrame(go); }; go(); }, turn);
    await p.waitForTimeout(700);
    await png(`${scene}-${move}`);
    if (key) await p.keyboard.up(key);
    await p.evaluate(() => { window.__turning = false; });
    await p.waitForTimeout(900);
    await png(`${scene}-${move}-settled`);
    const end = await p.evaluate(() => { const c = window.__vcTest.player(); return { x: c.x, z: c.z }; });
    console.log(scene, move, `${Math.hypot(end.x - start.x, end.z - start.z).toFixed(1)} m`);
  }
}
console.log('errors', errors.length, errors.slice(0, 2));
await b.close();
