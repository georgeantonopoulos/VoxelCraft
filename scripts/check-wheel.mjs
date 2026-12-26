#!/usr/bin/env node
/**
 * The hotbar under real wheel events: a slow Mac wheel, a fast Windows wheel, a trackpad flick with its glide.
 *   node scripts/check-wheel.mjs <address>
 */
import { chromium } from 'playwright-core';
const [address] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-unsafe-webgpu', '--enable-gpu'] });
const page = await (await b.newContext({ viewport: { width: 1000, height: 600 } })).newPage();
let failed = 0;
try {
  await page.goto(`${address}/?test=meadow&give=all`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__vcTest);
  await page.evaluate(() => window.__vcTest.ready());
  await page.mouse.move(500, 300);
  await page.evaluate(() => {
    window.__steps = 0;
    window.__inventoryStore.subscribe((s, was) => { if (s.selectedSlotIndex !== was.selectedSlotIndex) window.__steps++; });
  });
  const MAC = 4.000244140625;
  const flick = [1, 3, 8, 30, 48, 60, ...Array.from({ length: 50 }, (_, i) => Math.max(1, Math.round(57 * 0.94 ** i)))];
  for (const [name, deltas, every, want, sideways] of [
    ['slow wheel on a Mac, 5 clicks', Array(5).fill(MAC), 200, 5],
    ['fast wheel, 6 clicks', Array(6).fill(100), 45, 6],
    ['trackpad flick', flick, 12, 1],
    ['trackpad flick sideways', flick, 12, 1, true],
  ]) {
    await page.waitForTimeout(400);
    await page.evaluate(() => { window.__steps = 0; });
    // Real events take 50 ms each from here: too slow for fingers, so a flick is played inside the page.
    if (every < 40) await page.evaluate(([list, ms, flat]) => new Promise((done) => {
      const from = performance.now();
      let i = 0;
      const tick = () => {
        let d = 0;
        while (i < list.length && performance.now() - from >= i * ms) d += list[i++];
        if (d) document.querySelector('canvas').dispatchEvent(new WheelEvent('wheel', { deltaX: flat ? d : 0, deltaY: flat ? 0 : d, bubbles: true, cancelable: true }));
        if (i < list.length) requestAnimationFrame(tick); else done();
      };
      tick();
    }), [deltas, every, !!sideways]);
    else for (const d of deltas) { await page.mouse.wheel(0, d); await page.waitForTimeout(every); }
    const got = await page.evaluate(() => window.__steps);
    if (got !== want) failed++;
    console.log(`${got === want ? 'ok  ' : 'FAIL'} ${name}: ${got} steps (${want} wanted)`);
  }
} finally { await b.close(); }
process.exit(failed ? 1 : 0);
