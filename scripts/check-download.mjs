// What a new player downloads before play begins: every answer of the server up to the first step into a new land, by kind.
//   npm run build && npx vite preview --port 4173 &  node scripts/check-download.mjs [url]
import { chromium } from 'playwright-core';
const url = process.argv[2] ?? 'http://localhost:4173';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--use-angle=metal', '--enable-unsafe-webgpu'] });
const page = await (await browser.newContext()).newPage(), got = new Map(), waits = [];
page.on('response', (r) => waits.push(r.body().then((b) => got.set(r.url(), b.length)).catch(() => {})));
const tell = async (when) => {
  await Promise.all(waits);
  const kinds = {}; let all = 0;
  for (const [u, n] of got) { const k = new URL(u).pathname.split('.').pop(); kinds[k] = (kinds[k] ?? 0) + n; all += n; }
  console.log(`${when}: ${(all / 1e6).toFixed(1)} MB in ${got.size} files`, Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([k, n]) => `${k} ${(n / 1e6).toFixed(1)}`).join(', '));
};
await page.goto(url); await page.waitForSelector('text=New land', { timeout: 60000 }); await page.waitForTimeout(3000); await tell('title');
await page.goto(`${url}/?test=meadow`); await page.waitForFunction('!!window.__vcTest', null, { timeout: 60000 }); await page.evaluate('window.__vcTest.ready()'); await page.waitForTimeout(3000); await tell('in play');
for (const [u, n] of [...got].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`  ${(n / 1e6).toFixed(1)} ${new URL(u).pathname}`);
await browser.close();
