// The map the player draws, played with real keys, mouse and fingers: it opens
// on what was walked, grows after another walk, takes strokes, words, rubbing
// out and taking back, moves and zooms under any of them, and is all there
// after a reload. Then the same by touch, and in a world saved before maps.
//   node scripts/check-map.mjs [out dir] [url]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'output/map', url = (process.argv[3] ?? 'http://localhost:3000').replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu'] });
let failed = 0, errors = 0, n = 0, page;
const check = (what, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more !== '' ? `  (${more})` : ''}`); };
const open = async (options, query) => {
  const context = await browser.newContext(options);
  page = await context.newPage();
  page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
  page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 300)); } });
  await arrive(query);
  return context;
};
const arrive = async (query) => {
  await page.goto(`${url}/?test=shore&time=11&${query}`);
  await page.waitForFunction('!!window.__vcTest', null, { timeout: 120000 });
  await page.evaluate('window.__vcTest.ready()');
};
const shot = async (name) => { await page.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.png` }); };
/** What is written down, a moment after it changed. */
const saved = async () => {
  await page.waitForTimeout(2300);
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('vc-map-v1-')), text = key ? localStorage[key] : 'null', m = JSON.parse(text)?.[0];
    const bits = (b64) => [...atob(b64)].reduce((s, c) => { let v = c.charCodeAt(0), k = 0; while (v) { v &= v - 1; k++; } return s + k; }, 0);
    return m && { squares: Object.values(m.seen).reduce((s, b) => s + bits(b), 0), strokes: m.sketch.s.length, colours: m.sketch.s.map((s) => s[0]), words: m.sketch.w.map((w) => w[4]), at: m.sketch.w.map((w) => [w[1], w[2]]), size: text.length, sketch: JSON.stringify(m.sketch) };
  });
};
const drag = async (points, button = 'left') => {
  await page.mouse.move(...points[0]);
  await page.mouse.down({ button });
  for (const p of points.slice(1)) { await page.mouse.move(...p, { steps: 5 }); await page.waitForTimeout(12); }
  await page.mouse.up({ button });
};
const ring = (x, y, r) => Array.from({ length: 15 }, (_, i) => [x + Math.cos(i / 2.2) * (r + i * 0.5), y + Math.sin(i / 2.2) * r * 0.8]);
const take = (what) => page.click(`[data-hold="${what}"]`);
/** How unlike two pictures of the sheet are (mean difference of a pixel, 0..255). */
const sheet = () => page.evaluate(() => { const c = document.querySelector('canvas[data-map]'), s = document.createElement('canvas'); s.width = 200; s.height = 130; const x = s.getContext('2d'); x.drawImage(c, 0, 0, 200, 130); return Array.from(x.getImageData(0, 0, 200, 130).data); });
const unlike = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;

// --- By mouse ---
let context = await open({ viewport: { width: 1280, height: 720 } }, '');
await page.waitForTimeout(2500);
await page.keyboard.press('KeyM');
await page.waitForTimeout(3500);
await shot('at first');
const first = await saved();
check('the map begins with the place one stands on', first?.squares > 20 && first.squares < 60, `${first?.squares} squares`);
await page.keyboard.press('KeyM');
check('M puts it away', await page.locator('canvas[data-map]').count() === 0);
await page.evaluate(`(async () => { const t = window.__vcTest; for (let i = 0; i < 5; i++) { const p = t.player(); await t.goto(p.x - 34, p.z - 26); await t.wait(1700); } })()`);
await page.keyboard.down('KeyW'); await page.waitForTimeout(2500); await page.keyboard.up('KeyW');
await page.waitForTimeout(1600);
await page.keyboard.press('KeyM');
await page.waitForTimeout(1300); const halfway = await sheet(); await shot('being drawn');
await page.waitForTimeout(5500); const whole = await sheet(); await shot('drawn');
check('what was seen since is drawn before one\'s eyes', unlike(halfway, whole) > 0.05, unlike(halfway, whole).toFixed(2));
const walked = await saved();
check('a walk adds to it', walked.squares > first.squares + 30, `${walked.squares} squares`);

await take('charcoal'); await drag(ring(560, 300, 46));
await take('ochre'); await drag([[700, 420], [740, 380], [790, 410], [830, 370], [870, 400]]);
await take('berry'); await drag([[430, 420], [470, 460]]); await drag([[470, 420], [430, 460]]);
await take('words'); await page.mouse.click(640, 500); await page.keyboard.type('good fishing'); await page.keyboard.press('Enter');
let now = await saved();
check('strokes in three colours, and words', now.strokes === 4 && now.colours.join() === '0,1,2,2' && now.words.join() === 'good fishing', `${now.strokes} strokes, "${now.words}"`);
await shot('sketched');
check('typing did not put the map away', await page.locator('canvas[data-map]').count() === 1);
await page.keyboard.press('Meta+KeyZ');
await take('undo');
now = await saved();
check('taken back: the words, then a stroke', now.strokes === 3 && now.words.length === 0, `${now.strokes} strokes`);
await take('rub'); await drag([[785, 340], [785, 450]]);
now = await saved();
check('rubbing cuts a stroke in two', now.strokes === 4 && now.colours.filter((c) => c === 1).length === 2, now.colours.join());
await take('undo'); now = await saved();
check('one rub is taken back as one', now.strokes === 3);

const before = await sheet();
await take('charcoal'); await drag([[640, 360], [500, 300]], 'right'); await page.waitForTimeout(400);
const moved = await sheet();
await page.mouse.move(640, 360); await page.mouse.wheel(0, -300); await page.waitForTimeout(600);
const nearer = await sheet();
await take('hand'); await drag([[500, 300], [640, 360]]); await page.waitForTimeout(400);
now = await saved();
check('the right button moves it with a stick in hand, the wheel looks closer, and nothing is drawn', unlike(before, moved) > 0.5 && unlike(moved, nearer) > 0.5 && now.strokes === 3, `${unlike(before, moved).toFixed(1)}, ${unlike(moved, nearer).toFixed(1)}`);
await take('words'); await page.mouse.click(700, 260); await page.keyboard.type('home, more or less'); await page.keyboard.press('Enter');
const kept = await saved();
await page.keyboard.press('Escape');
check('Escape puts it away', await page.locator('canvas[data-map]').count() === 0);

await arrive('keep');
await page.waitForTimeout(2000);
await page.keyboard.press('KeyM'); await page.waitForTimeout(5000);
await shot('after a reload');
const again = await saved();
check('after a reload the drawing and the strokes are back', again.sketch === kept.sketch && again.squares >= kept.squares, `${again.squares} squares, ${again.strokes} strokes, ${again.words.length} words, ${again.size} characters`);
await page.keyboard.press('KeyM');

// A world from before there were maps.
await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('vc-map-v1-')) localStorage.removeItem(k); });
await arrive('keep'); await page.waitForTimeout(2500);
const old = await saved();
check('an old save gets a map that begins where one stands', old?.squares > 20 && old.squares < 60 && old.strokes === 0, `${old?.squares} squares`);
await context.close();

// --- By touch ---
context = await open({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' }, '');
await page.waitForTimeout(2500);
await page.tap('button[aria-label="Map"]');
await page.waitForTimeout(4500);
await shot('touch');
const cdp = await context.newCDPSession(page);
const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
await page.tap('[data-hold="berry"]');
await touch('touchStart', [400, 150]);
for (let i = 1; i < 12; i++) { await touch('touchMove', [400 + i * 9, 150 + Math.sin(i / 2) * 22]); await page.waitForTimeout(16); }
await touch('touchEnd');
now = await saved();
check('a finger draws', now?.strokes === 1, `${now?.strokes} strokes`);
const wide = await sheet();
await touch('touchStart', [380, 180]); await touch('touchStart', [380, 180], [460, 180]);
for (let i = 1; i < 10; i++) { await touch('touchMove', [380 - i * 8, 180], [460 + i * 8, 180]); await page.waitForTimeout(16); }
await touch('touchEnd');
await page.waitForTimeout(500);
const close = await sheet();
now = await saved();
check('two fingers look closer and draw nothing', unlike(wide, close) > 0.5 && now.strokes === 1, unlike(wide, close).toFixed(1));
await shot('touch pinched');
await page.getByRole('button', { name: 'close', exact: true }).tap();
check('close puts it away', await page.locator('canvas[data-map]').count() === 0);
await browser.close();
console.log(`${failed} failed, ${errors} errors`);
process.exit(failed || errors ? 1 : 0);
