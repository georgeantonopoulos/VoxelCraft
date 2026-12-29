// Making friends with animals, with real clicks: one comes to the food in a quiet hand and eats, is a friend after a few
// meals, comes along when stroked, stays when stroked again, comes to the whistle, and is there again after a reload.
//   node scripts/check-friends.mjs [out dir] [url] [doe|hare|fox|boar|wolf ...]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const [out = 'output/friends', at = 'http://localhost:3000', ...only] = process.argv.slice(2), url = at.replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'] });
let errors = 0, failed = 0;
const ok = (good, what) => { if (!good) failed++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`); return good; };
const EATS = { doe: 'berries', stag: 'berries', hare: 'berries', boar: 'berries', fox: 'roast', wolf: 'roast' }, FAR = { hare: 8, wolf: 24 };

for (const who of only.length ? only : ['doe', 'fox']) {
  console.log(who);
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
  page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
  page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 200)); } });
  const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`);
  const wait = (ms) => page.waitForTimeout(ms), shot = (name) => page.screenshot({ path: `${out}/${who}-${name}.png` });
  const click = async (button) => { await page.mouse.down({ button }); await wait(60); await page.mouse.up({ button }); };
  const hold = (item) => run(`const s = __inventoryStore.getState(), i = s.inventorySlots.indexOf('${item}'); s.setSelectedSlotIndex(i); await t.frames(20); return i;`);
  // The one that knows the player, or is about to.
  const mate = () => run(`const g = __wildlife.groups.find((g) => g.bond), p = t.player(); if (!g) return null; const a = g.members[0]; return { mood: g.bond.mood, meals: g.bond.meals, name: g.bond.name, follows: g.bond.follows, d: Math.hypot(a.x - p.x, a.z - p.z), x: a.x, y: a.y, z: a.z, low: a.low, down: a.down };`);
  const look = async () => { const m = await mate(); if (m) await run(`t.lookAt(${m.x}, ${m.y} + ${{ hare: 0.2, fox: 0.4, boar: 0.6, wolf: 0.65 }[who] ?? 1}, ${m.z}); await t.frames(4);`); return m; };
  const until = async (good, seconds, each) => { for (let i = 0; i < seconds * 2; i++) { const m = await look(); if (each) await each(m); if (m && good(m)) return m; await wait(500); } return null; };
  const start = async () => {
    await page.goto(`${url}/?test=friends&keep&time=${who === 'wolf' ? 19.3 : 10.5}`);
    await page.waitForFunction('!!window.__vcTest');
    await run('window.__said = []; addEventListener("vc-hud-note", (e) => __said.push(e.detail.text)); await t.ready();');
    await page.mouse.move(640, 360);
  };
  await start();
  await hold(EATS[who]); // before anybody is there: a wolf does not wait beside an empty hand
  if (who !== 'doe') await run(`__animals([{ who: '${who}', ahead: ${FAR[who] ?? 12}, turn: 1.2, state: 'graze' }]); __wildlife.release();`);
  await wait(1500); await shot('before');
  const seen = new Set();
  const first = await until((m) => m.meals > 0, 75, async (m) => { if (m && !seen.has(m.mood)) { seen.add(m.mood); await shot(`1-${m.mood}`); } });
  if (ok(!!first, `it comes and eats (${[...seen].join(', ')})`)) {
    await wait(700); await shot('2-eaten');
    const friend = await until((m) => !!m.name, 200);
    ok(!!friend, `a friend after ${friend?.meals} meals: ${friend?.name}`);
    await wait(2500); await shot('3-friend');
    await hold('whistle');
    await until((m) => m.mood === 'about' || m.mood === 'along', 20);
    let m = await look();
    if (m.d > 2.3) { await run(`const p = t.player(), k = 1.9 / ${m.d}; await t.goto(${m.x} + (p.x - ${m.x}) * k, ${m.z} + (p.z - ${m.z}) * k);`); await wait(600); await look(); }
    await click('right'); await wait(900); await shot('4-stroked');
    m = await mate(); ok(m.follows && m.mood === 'leans', `stroked, it comes along (${m.mood})`);
    await wait(2500);
    // A walk with real keys.
    const from = await run('return t.player()');
    await run('t.lookAt(t.player().x + (t.player().x - ' + m.x + ') * 40, t.player().y, t.player().z + (t.player().z - ' + m.z + ') * 40); await t.frames(5);');
    await page.keyboard.down('KeyW'); await wait(9000); await page.keyboard.up('KeyW');
    const went = await run(`const p = t.player(); return Math.hypot(p.x - ${from.x}, p.z - ${from.z});`);
    await wait(3500); m = await look(); await wait(300); await shot('5-along');
    ok(went > 12 && m && m.d < 11, `after a walk of ${went.toFixed(0)} m it is ${m?.d.toFixed(1)} m away`);
    // A fox may have something to show first, and waits there.
    const rests = (x) => x.low > 0.9 || x.mood === 'along' && x.down >= 0.5;
    const rested = await until(rests, 75); await shot('6-settled');
    ok(!!rested, 'it lies down, or sits, by somebody who stays');
    // Told to stay: the whistle brings it.
    m = await until((x) => x.mood === 'along', 5);
    if (m.d > 2.3) { await run(`const p = t.player(), k = 1.8 / ${m.d}; await t.goto(${m.x} + (p.x - ${m.x}) * k, ${m.z} + (p.z - ${m.z}) * k);`); await wait(600); await look(); }
    // Something solid between: the click is not for the animal behind it.
    m = await mate();
    await run(`const p = t.player(), x = (p.x + ${m.x}) / 2, z = (p.z + ${m.z}) / 2, a = Math.atan2(${m.x} - p.x, ${m.z} - p.z) + Math.PI / 2, y = t.groundAt(x, z), s = Math.SQRT1_2;
      const q = [s * Math.cos(a), 0, -s * Math.sin(a), s]; window.__wall = Array.from({ length: 5 }, (_, i) => 'fence-' + i);
      __logStore.getState().addLogs(__wall.map((id, i) => ({ id, kind: 'log', state: 'placed', length: 3, radius: 0.2, bark: '#5b4a38', position: [x, y + 0.2 + i * 0.38, z], rotation: q }))); await t.wait(900);`);
    await look(); await shot('6-fence'); await click('right'); await wait(500);
    ok((await mate()).follows, 'a click through a wall is not for it');
    await run('for (const id of __wall) __logStore.getState().removeLog?.(id); await t.wait(500);');
    m = await look(); if (m.d > 2.3) { await run(`const p = t.player(), k = 1.8 / ${m.d}; await t.goto(${m.x} + (p.x - ${m.x}) * k, ${m.z} + (p.z - ${m.z}) * k);`); await wait(600); await look(); }
    await click('right'); await wait(600); ok(!(await mate()).follows, 'stroked again, it stays');
    await wait(3000);
    await run(`const p = t.player(); await t.goto(p.x + 32, p.z); await t.frames(20);`); await wait(4000);
    const far = await mate();
    await run('t.lookAt(t.player().x, t.player().y + 1, t.player().z + 30); await t.frames(5);'); await click('right');
    const came = await until((x) => x.d < 7, 25);
    ok(far.d > 20 && !!came, `the whistle brings it from ${far.d.toFixed(0)} m`);
    await wait(2500); await shot('7-called');
    const name = (await mate()).name;
    console.log('     said:', (await run('return __said')).join(' | '));
    await start(); await wait(2500);
    const again = await until((x) => x.name === name, 10); await shot('8-again');
    ok(!!again, `${name} is there after a reload`);
  }
  await page.context().close();
}
await browser.close();
console.log(`failed ${failed}, errors ${errors}`);
process.exit(failed || errors ? 1 : 0);
