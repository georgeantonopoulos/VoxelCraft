#!/usr/bin/env node
/** Continue from near and far saved places must always get past the loading screen: URL=http://localhost:3000/ GEN=<GEN_VERSION> node scripts/check-continue.mjs */
import { chromium } from 'playwright-core';
if (!Number(process.env.GEN)) throw new Error('GEN=<GEN_VERSION in src/constants.ts> is needed: without it the saved place counts as outdated and Continue itself is never tried');
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] });
for (const [x, z] of [[20, 20], [60, 16], [200, 150], [-300, 90], [587, -72]]) {
  const c = await b.newContext({ viewport: { width: 1000, height: 640 } }); const p = await c.newPage();
  await p.goto(process.env.URL, { waitUntil: 'load' });
  await p.evaluate(({ x, z, gen }) => { localStorage.setItem('vc-worlds-v1', JSON.stringify([{ type: 'DEFAULT', seed: 1337, name: 'Fernhollow', lastPlayed: Date.now(), createdAt: 1 }])); localStorage.setItem('vc-place-v1-1337:DEFAULT', JSON.stringify({ x, y: 12, z, yaw: 0, gen })); }, { x, z, gen: Number(process.env.GEN) });
  await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(2500); const t = Date.now(); await p.getByText('Continue').click(); // from the click: entering blocks the page for a while
  const ok = await p.waitForSelector('[data-ready]', { timeout: 30000 }).catch(() => null);
  if (!ok) process.exitCode = 1;
  console.log(`${x},${z}: ${ok ? `ready in ${((Date.now() - t) / 1000).toFixed(1)} s` : 'STUCK'}`); await c.close();
}
await b.close();
