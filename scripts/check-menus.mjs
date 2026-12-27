#!/usr/bin/env node
/**
 * Walks the real menus (test mode skips them), one picture per screen: title, lands, settings,
 * loading, the first view, pause.
 *
 *   URL=http://localhost:3000/ node scripts/check-menus.mjs <out dir> [1440x900] [titles]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [out, size = '1440x900', only = ''] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] });
const p = await b.newPage({ viewport: { width, height } });
const errors = [];
p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
p.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
const shot = (n) => p.screenshot({ path: `${out}/${n}.png` });
await p.goto(process.env.URL ?? 'http://localhost:3000/', { waitUntil: 'load' });
await p.waitForTimeout(3500); await shot('1-first');
const now = Date.now();
await p.evaluate((w) => localStorage.setItem('vc-worlds-v1', JSON.stringify(w)), [
  { type: 'DEFAULT', seed: 1337, name: 'Fernhollow', lastPlayed: now - 7.2e6, created: now - 9e8 },
  { type: 'FROZEN', seed: 42, name: 'Stillmere', lastPlayed: now - 9e7, created: now - 9e8 },
  { type: 'SKY_ISLANDS', seed: 77, name: 'Highloft', lastPlayed: now - 4e8, created: now - 9e8 }]);
await p.reload({ waitUntil: 'load' });
await p.waitForTimeout(3500); await shot('2-title');
await p.getByText('Your lands').click(); await p.waitForTimeout(1300); await shot('3-saved');
await p.keyboard.press('Escape'); await p.waitForTimeout(900);
await p.getByText('New land').click(); await p.waitForTimeout(3200); await shot('4-lands');
await p.keyboard.press('ArrowRight'); await p.waitForTimeout(900); await shot('5-jungle');
await p.keyboard.press('Escape'); await p.waitForTimeout(900);
await p.getByText('Credits').click(); await p.waitForTimeout(1200); await shot('5b-credits');
await p.keyboard.press('Escape'); await p.waitForTimeout(900);
await p.getByText('Settings').click(); await p.waitForTimeout(1200); await shot('6-settings');
if (!only) {
  await p.keyboard.press('Escape'); await p.waitForTimeout(600);
  await p.getByText('Continue').click(); await p.waitForTimeout(1500); await shot('7-loading');
  await p.waitForSelector('[data-ready]', { timeout: 60000 }).catch(() => errors.push('never ready'));
  await p.waitForTimeout(800); await shot('8-ready');
  await p.locator('[data-ready]').click(); await p.waitForTimeout(3500); await shot('9-in'); await p.waitForTimeout(16000); await shot('9b-later');
  await p.evaluate(() => document.exitPointerLock()); await p.waitForTimeout(1500); await shot('10-pause');
  await p.getByText('Settings', { exact: true }).last().click().catch(() => {}); await p.waitForTimeout(1200); await shot('11-pause-settings');
  await p.getByText('Credits', { exact: true }).last().click().catch((e) => errors.push(String(e).slice(0, 200))); await p.waitForTimeout(900); await shot('12-pause-credits');
}
console.log(errors.length ? errors.join('\n') : 'no errors');
await b.close();
process.exit(errors.length ? 1 : 0);
