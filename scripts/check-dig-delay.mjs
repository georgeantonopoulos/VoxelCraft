#!/usr/bin/env node
/** How long after a blow the ground shows it (ms), and whether any blow is never shown: URL=http://localhost:3000 node scripts/check-dig-delay.mjs [slowdown] */
import { chromium } from 'playwright-core';
const slow = +(process.argv[2] ?? 1);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-unsafe-webgpu', '--enable-gpu'] });
const page = await (await browser.newContext({ viewport: { width: 1000, height: 600 } })).newPage();
page.on('console', (m) => { if (/error|failed/i.test(m.type() + m.text())) console.log('LOG', m.text().slice(0, 200)); });
await page.goto(`${process.env.URL ?? 'http://localhost:3000'}/?test=meadow&give=pickaxe&hud=hidden`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__vcTest); await page.evaluate(() => window.__vcTest.ready());
const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow });
const r = await page.evaluate(async () => {
  const t = window.__vcTest, p = t.player(), x = Math.round(p.x / 32) * 32; await t.goto(x + 0.1, p.z); await t.settle();
  t.select(window.__inventoryStore.getState().inventorySlots.findIndex((s) => String(s).includes('pick')) + 1);
  const born = new Map(), took = [], seen = new Map(); let run = true, frames = 0; const t0 = performance.now();
  const tick = () => { frames++; const now = performance.now(), sh = window.__vcDiagnostics?.shapes;
    for (const [k, e] of window.__chunkDataManager.chunks) { const v = e.chunk.terrainVersion ?? 0; if (!e.modifiedVoxels.size) continue; if ((seen.get(k) ?? 0) < v) { seen.set(k, v); born.set(k + '@' + v, now); } const s = sh?.shown.get(k) ?? 0; for (const [q, b] of born) { const [kk, vv] = q.split('@'); if (kk === k && +vv <= s) { took.push(Math.round(now - b)); born.delete(q); } } }
    if (run) requestAnimationFrame(tick); }; tick();
  for (let i = 0; i < 60; i++) { t.look(i * 31, -84 + (i % 4) * 7); const w = i % 3 === 0 ? t.key('KeyW', 250) : null; await t.click('left', 50); await t.wait(330); await w; }
  const digging = took.length, left = born.size; await t.wait(4000); run = false; took.sort((a, b) => a - b);
  return { fps: Math.round(frames / (performance.now() - t0) * 1000), blows: took.length, shownWhileDigging: digging, waitingAtTheEnd: left, never: born.size, middle: took[took.length >> 1], slowest10: took[Math.floor(took.length * 0.9)], worst: took.at(-1) };
});
console.log(slow, JSON.stringify(r)); if (r.never || !r.blows) process.exitCode = 1; await browser.close();
