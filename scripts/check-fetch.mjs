// A stick thrown for a friend, with real clicks: it runs after it, carries it between its teeth and lays it at one's
// feet, twice over; called away on the way, or left, it never keeps the stick.
//   node scripts/check-fetch.mjs [out dir] [url] [fox|wolf ...]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const [out = 'output/fetch', at = 'http://localhost:3000', ...only] = process.argv.slice(2), url = at.replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'] });
let errors = 0, failed = 0;
const ok = (good, what) => { if (!good) failed++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`); return good; };

for (const who of only.length ? only : ['fox', 'wolf']) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
  page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
  page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 200)); } });
  const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`), wait = (ms) => page.waitForTimeout(ms);
  const mate = () => run(`const g = __wildlife.groups.find((g) => g.bond), a = g.members[0], p = t.player(), s = __itemBodies, thrown = [...s.keys()].filter((k) => k.startsWith('thrown')).map((k) => s.get(k)()).filter((b) => b?.isValid()).map((b) => b.translation());
    return { mood: g.bond.mood, bites: !!a.bites, d: Math.hypot(a.x - p.x, a.z - p.z), x: a.x, y: a.y, z: a.z, stick: thrown[0] && { x: thrown[0].x, y: thrown[0].y, z: thrown[0].z, d: Math.hypot(thrown[0].x - p.x, thrown[0].z - p.z), n: thrown.length } };`);
  const until = async (good, seconds) => { let m; for (let i = 0; i < seconds * 5; i++) { m = await mate(); if (good(m)) return m; await wait(200); } return null; };
  const hurl = async (yaw = 0) => {
    await run(`const p = t.player(), w = ${yaw}; t.lookAt(p.x + Math.sin(w) * 20, p.y + 3.2, p.z + Math.cos(w) * 20); const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.indexOf('stick')); await t.frames(20);`);
    await page.mouse.down({ button: 'right' }); await wait(60); await page.mouse.up({ button: 'right' });
  };
  await page.goto(`${url}/?test=friends&time=10.5&give=stick:3`);
  await page.waitForFunction('!!window.__vcTest'); await run('window.__said = []; addEventListener("vc-hud-note", (e) => __said.push(e.detail.text)); await t.ready();'); await page.mouse.move(640, 360);
  await run(`if (!__inventoryStore.getState().inventorySlots.includes('stick')) __inventoryStore.getState().addItem('stick', 3);
    __animals([{ who: '${who}', ahead: 3, right: 1.5, turn: 2, state: 'graze' }]); __wildlife.release();
    const g = __wildlife.groups[0], a = g.members[0]; g.bond = { id: 'mate', name: 'Ember', meals: 5, follows: true, home: { x: a.x, z: a.z }, mood: 'along', t: 2, left: 70 }; await t.wait(1500);`);
  for (const [i, yaw] of [[1, 0.6], [2, -1.2]]) {
    await hurl(yaw);
    const goes = await until((m) => m.mood === 'fetches', 3); ok(!!goes, `${who} ${i}: it is off after the stick`);
    const has = await until((m) => m.bites, 25);
    if (!ok(!!has, `${who} ${i}: it has the stick (${has?.d.toFixed(1)} m away)`)) { console.log(JSON.stringify(await mate())); await page.screenshot({ path: `${out}/${who}-${i}-lost.png` }); break; }
    ok(!has.stick, `${who} ${i}: and there is none on the ground`);
    const near = await until((m) => m.d < 4.5 || !m.bites, 25); await run(`t.lookAt(${near?.x}, ${near?.y} + 0.4, ${near?.z}); await t.frames(3);`); await page.screenshot({ path: `${out}/${who}-${i}-brings.png` });
    const back = await until((m) => m.mood !== 'fetches' && !m.bites && m.stick, 25); await wait(1200);
    const lies = await mate(); await run(`t.lookAt(${lies.stick?.x ?? 0}, ${lies.stick?.y ?? 0}, ${lies.stick?.z ?? 0}); await t.frames(6);`); await page.screenshot({ path: `${out}/${who}-${i}-laid.png` });
    ok(!!back && lies.stick?.d < 3 && lies.stick.n === 1, `${who} ${i}: laid down ${lies.stick?.d.toFixed(1)} m away`);
    await page.keyboard.press('KeyQ'); await wait(1200);
    ok(!(await mate()).stick, `${who} ${i}: Q takes it up again`);
  }
  // The whistle, on its way back.
  await hurl(2.6); await until((m) => m.bites, 25);
  await run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.indexOf('whistle')); await t.frames(20); const p = t.player(); t.lookAt(p.x, p.y + 30, p.z + 1);`);
  await page.mouse.down({ button: 'right' }); await wait(60); await page.mouse.up({ button: 'right' }); await wait(1500);
  const called = await mate(); ok(!called.bites && called.stick?.n === 1, `${who}: whistled for, it lets go of the stick (${called.mood})`);
  ok((await run('return __said')).some((s) => /Throw the stick/.test(s)), `${who}: the game says that it likes that`);
  await page.context().close();
}
console.log(`failed ${failed}, errors ${errors}`);
await browser.close();
process.exit(failed || errors ? 1 : 0);
