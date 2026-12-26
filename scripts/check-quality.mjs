#!/usr/bin/env node
/**
 * The first start picks a quality for the computer; the second leaves it; what the player chose is never touched.
 *   node scripts/check-quality.mjs <address> [--slow: a processor six times slower]
 */
import { chromium } from 'playwright-core';
const [address] = process.argv.slice(2), slow = process.argv.includes('--slow');
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-unsafe-webgpu', '--enable-gpu'] });
const page = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /QualityPicker/.test(m.text())) errors.push(m.text()); });
const saved = () => page.evaluate(() => { const s = JSON.parse(localStorage['voxel-settings-storage'] ?? '{}').state ?? {}; return { quality: s.qualityPreset, by: s.qualityBy, shadows: s.shadows }; });
const start = async (name) => {
  await page.goto(address, { waitUntil: 'load' });
  await page.waitForSelector('button');
  if (slow) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 6 });
  await page.waitForTimeout(800);
  let t = Date.now(); // before the click: entering blocks the page for a while
  const known = page.getByRole('button', { name: /continue/i }).first();
  if (await known.count()) await page.evaluate(() => [...document.querySelectorAll('button')].find((x) => /continue/i.test(x.innerText)).click());
  else {
    const land = page.getByRole('button', { name: /new land/i });
    if (await land.count()) await land.first().click();
    await page.waitForTimeout(700);
    t = Date.now();
    // A slowed page may not answer for longer than a click waits.
    await page.evaluate(() => document.querySelector('button.menu-begin').click());
  }
  await page.waitForSelector('button[data-ready]', { timeout: 200000 });
  const now = await saved();
  console.log(name, `${((Date.now() - t) / 1000).toFixed(1)} s`, JSON.stringify(now), JSON.stringify(await page.evaluate(() => window.__qualityPicked ?? null)));
  return now;
};
const first = await start('first start'), second = await start('second start');
await page.evaluate(() => { const k = 'voxel-settings-storage', s = JSON.parse(localStorage[k]); Object.assign(s.state, { qualityPreset: 'ultra', qualityBy: 'player' }); localStorage[k] = JSON.stringify(s); });
const mine = await start('chosen by hand');
if (first.by !== 'game') errors.push('nothing was chosen at the first start');
if (slow && first.quality !== 'low') errors.push(`a slow computer got ${first.quality}`);
if (second.quality !== first.quality || second.by !== 'game') errors.push('the second start chose again');
if (mine.quality !== 'ultra' || mine.by !== 'player') errors.push('what the player chose was overruled');
console.log('errors', errors.length, errors.slice(0, 3));
await b.close();
process.exit(errors.length ? 1 : 0);
