// The body as a player feels it: out of air it goes up by itself, cold and hunger slow
// it, a fire mends it. Walks and swims with real keys and measures; pictures of each.
//   node scripts/check-body.mjs [out dir] [url]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? 'output/body', url = (process.argv[3] ?? 'http://localhost:3000').replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
let errors = 0, failed = 0;
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 300)); } });
const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest, b = window.__body; ${body} })()`);
const ok = (is, what) => { if (!is) failed++; console.log(`${is ? 'ok  ' : 'FAIL'} ${what}`); };
const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
const go = async (query) => { await page.goto(`${url}/?test=${query}`); await page.waitForFunction('!!window.__vcTest', null, { timeout: 120000 }); await run('await t.ready();'); };
/** Metres a second over two seconds of walking, there and back. */
const speed = async () => {
  const one = async (key) => {
    await page.keyboard.down(key);
    await page.waitForTimeout(900);
    const v = await run('const a = t.player(), s = performance.now(); await t.wait(700); const e = t.player(); return Math.hypot(e.x - a.x, e.z - a.z) / ((performance.now() - s) / 1000);');
    await page.keyboard.up(key);
    await page.waitForTimeout(500);
    return v;
  };
  return Math.max(await one('KeyW'), await one('KeyS'));
};

// On land.
await go('meadow&time=14');
await run('b.live(true); b.around({ temp: 0.1, fire: 0 });');
const well = await speed();
await shot('1-well');
await run('b.set({ fed: 0 }); await t.wait(5000);');
const hungry = await speed();
await shot('2-hungry');
await run('b.set({ fed: 1, warmth: 0 }); b.around({ temp: -0.7, snow: 0.6 }); await t.wait(5500);');
const cold = await speed();
await shot('3-cold');
ok(well > 4.5, `well: ${well.toFixed(2)} m/s`);
ok(hungry < well * 0.86 && hungry > well * 0.6, `hungry: ${hungry.toFixed(2)} m/s`);
ok(cold < well * 0.86 && cold > well * 0.5, `cold: ${cold.toFixed(2)} m/s`);
await run('b.around({ temp: -0.7, fire: 1 }); await t.wait(24000);');
ok((await run('return b.get().chilled;')) < 0.1, 'a fire warms one through in under half a minute');

// Under water.
await go('pike&time=13');
await run('t.fly(false); b.live(true); await t.wait(600);');
const surface = await run('return t.camera().y ?? 0;');
await page.keyboard.down('ShiftLeft');
await page.waitForTimeout(2500);
const deep = await run('return { y: t.player().y, ...b.get() };');
await shot('4-under');
ok(deep.around.under, `under water at ${deep.y.toFixed(2)}`);
await run('b.set({ air: 0.12 });');
await page.waitForTimeout(1500);
await shot('5-short-of-air');
const low = await run('return { y: t.player().y, ...b.get() };');
// Still holding the key to go down.
let up = null;
for (let k = 0; k < 60 && !up; k++) { await page.waitForTimeout(250); const now = await run('return { y: t.player().y, ...b.get() };'); if (now.spent && !now.around.under) up = now; if (k === 17) await shot('6-going-up'); }
await shot('7-gasping');
ok(!!up, `out of air it came up by itself, from ${low.y.toFixed(2)} to ${up?.y.toFixed(2)}, with the key for down held`);
await page.keyboard.up('ShiftLeft');
await run('await t.wait(9000);');
const after = await run('return b.get();');
ok(!after.spent && after.breathless < 0.05, 'and gets its breath back');
await shot('8-breath-back');
console.log(`failed: ${failed}, errors: ${errors}`);
await browser.close();
process.exit(failed || errors ? 1 : 0);
