/**
 * Starts a game the way a player does (title, land, begin) and times it:
 *   node scripts/check-start.mjs <address> <out dir>
 * Pictures of each screen, how long each took, and anything that went wrong.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const [address, out] = process.argv.slice(2);
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'],
});
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
// Shaders built on the spot hold a frame up; the count says whether any were left for play.
await page.addInitScript(() => {
  window.__late = [];
  const make = GPUDevice.prototype.createRenderPipeline;
  GPUDevice.prototype.createRenderPipeline = function (d) { window.__late.push(`${Math.round(performance.now())} ${d.label}`); return make.call(this, d); };
});
const wrong = [];
page.on('pageerror', (e) => wrong.push(`page: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') wrong.push(m.text()); });
const shot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) });
const buttons = async () => (await page.locator('button').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);

let t0 = Date.now();
const lap = (what) => { console.log(`${what}: ${((Date.now() - t0) / 1000).toFixed(1)} s`); t0 = Date.now(); };
await page.goto(address, { waitUntil: 'load' });
await page.waitForSelector('button');
lap('first screen');
await page.waitForTimeout(1500);
await shot('1-first');
console.log('buttons:', await buttons());
t0 = Date.now();
await page.getByRole('button', { name: /begin/i }).last().click();
await page.waitForTimeout(1200);
await shot('2-loading');
const enter = page.locator('button.grove-rise');
await enter.waitFor({ timeout: 90000 });
lap('land ready');
await shot('3-ready');
console.log('buttons:', await buttons());
const before = await page.evaluate(() => window.__late.length);
await enter.click();
await page.waitForTimeout(6000);
const late = await page.evaluate((n) => window.__late.slice(n), before);
console.log(`shaders built on the spot: ${before} while loading, ${late.length} after`, late.slice(0, 8));
await shot('4-world');
console.log('errors:', wrong.length, wrong.slice(0, 8));
if (wrong.length) process.exitCode = 1;
await browser.close();
