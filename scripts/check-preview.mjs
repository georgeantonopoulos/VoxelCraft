/**
 * Opens the hosted preview the way a visitor does and looks at it:
 *   node scripts/check-preview.mjs <address> <key file> <out dir>
 * Checks that it is shut without the key, then goes from the title screen into
 * a world, and opens one test scene. Writes pictures and prints what failed.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const [address, keyFile, out] = process.argv.slice(2);
const key = (await fs.readFile(keyFile, 'utf8')).trim();
await fs.mkdir(out, { recursive: true });

for (const at of ['/', '/?key=wrong', '/textures/leaves/oak.webp', '/index.html']) {
  const r = await fetch(address + at, { redirect: 'manual' });
  console.log(`without the key ${at}: ${r.status}`);
  if (r.status !== 401) process.exitCode = 1;
}

const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'],
});
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const wrong = [];
page.on('pageerror', (e) => wrong.push(`page: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') wrong.push(m.text()); });
page.on('response', (r) => { if (r.status() >= 400) wrong.push(`${r.status()} ${new URL(r.url()).pathname}`); });
const shot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) });

let t0 = Date.now();
await page.goto(`${address}/?key=${key}`, { waitUntil: 'load' });
console.log(`title page: ${((Date.now() - t0) / 1000).toFixed(1)} s, key left in the address: ${page.url().includes('key=')}`);
await page.waitForTimeout(3000);
await shot('1-title');
console.log('buttons:', await page.locator('button').allInnerTexts());

// Into a new world, the way a player goes.
t0 = Date.now();
await page.getByText('New land').click();
await page.getByText('Begin').click();
await page.waitForSelector('[data-ready]', { timeout: 120000 });
console.log(`a new land is ready after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
await page.locator('[data-ready]').click();
await page.waitForTimeout(5000);
await shot('3-world');

t0 = Date.now();
await page.goto(`${address}/?test=animals`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__vcTest?.isReady === true || typeof window.__vcTest?.isReady === 'function' && window.__vcTest.isReady(), null, { timeout: 120000 });
await page.waitForTimeout(4000);
console.log(`scene ready after ${((Date.now() - t0) / 1000 - 4).toFixed(1)} s`);
await shot('2-scene');
console.log('errors:', wrong.length, wrong.slice(0, 8));
await browser.close();
