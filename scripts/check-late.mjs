#!/usr/bin/env node
/**
 * A page opened while a new version goes up: its files are not there for the first few seconds.
 *   node scripts/check-late.mjs <out dir> <address of the built game>
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [out, base] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] });
let faults = 0;
const check = (what, ok) => { if (!ok) faults++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); };
for (const [name, away] of [['one part', 2], ['every part', 2], ['never', 99]]) {
  const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  let loads = 0;
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) loads++; });
  await page.route(/\/assets\/.*\.js/, (r) => (loads <= away && (name !== 'one part' || /index-/.test(r.request().url())) ? r.fulfill({ status: 404, contentType: 'text/plain', body: 'Not here (yet).' }) : r.continue()));
  await page.goto(base, { waitUntil: 'load' });
  if (name === 'never') {
    const said = await page.getByText('could not be reached').waitFor({ timeout: 90000 }).then(() => true, () => false), at = loads;
    await page.waitForTimeout(9000);
    check('files that never come: it says so and stops trying', said && loads === at);
  } else {
    await page.waitForTimeout(900);
    check(`${name} missing: it says that it is on its way`, await page.getByText('still arriving').count() > 0);
    await page.screenshot({ path: `${out}/late.png` });
    check(`${name} missing: the title comes by itself`, await page.getByText('New land').waitFor({ timeout: 40000 }).then(() => true, () => false));
  }
  await page.close();
}
{
  // One part fails to come beforehand, but the game gets it a moment later: nobody is thrown out.
  const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  let loads = 0;
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) loads++; });
  await page.addInitScript(() => addEventListener('DOMContentLoaded', () => { const l = document.createElement('link'); l.rel = 'modulepreload'; l.href = '/assets/not-here.js'; document.head.appendChild(l); }));
  await page.route(/not-here/, (r) => r.fulfill({ status: 404, contentType: 'text/plain', body: 'Not here (yet).' }));
  await page.route(/\/assets\/index-.*\.js/, async (r) => { await new Promise((d) => setTimeout(d, 600)); await r.continue(); });
  await page.goto(base, { waitUntil: 'load' });
  await page.getByText('New land').waitFor({ timeout: 40000 });
  await page.waitForTimeout(6000);
  check('a running game is never loaded again, and nothing lies over it', loads === 1 && await page.getByText('still arriving').count() === 0);
  await page.close();
}
console.log(faults ? `FAULTS: ${faults}` : 'all well');
await b.close();
process.exit(faults ? 1 : 0);
