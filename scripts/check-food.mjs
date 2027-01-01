// Something to eat, the way a player comes by it, with real keys and clicks: berries off a bush, mushrooms from the foot
// of a tree, a rod made on the stump, a fish out of the water, both over a fire, and the hunger that goes with it.
//   node scripts/check-food.mjs [out dir] [url] [berries|cook|fish]
import { chromium } from 'playwright-core';
import { lay, openStump, take } from './stump.mjs';
import { mkdirSync } from 'node:fs';

const [out = 'output/food', at = 'http://localhost:3000', ...only] = process.argv.slice(2), url = at.replace(/\/$/, '');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'] });
let errors = 0, failed = 0;
const ok = (good, what) => { if (!good) failed++; console.log(`${good ? 'ok  ' : 'FAIL'} ${what}`); return good; };

const open = async (query) => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })).newPage();
  page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
  page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 200)); } });
  const run = (body) => page.evaluate(`(async () => { const t = window.__vcTest; ${body} })()`);
  const g = { page, run };
  g.wait = (ms) => page.waitForTimeout(ms);
  g.click = async (button, wait = 700) => { await page.mouse.down({ button }); await g.wait(60); await page.mouse.up({ button }); await g.wait(wait); };
  g.key = async (k, wait = 700) => { await page.keyboard.press(k); await g.wait(wait); };
  g.shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
  await page.goto(`${url}/?${query}`);
  await page.waitForFunction('!!window.__vcTest');
  await run(`window.__said = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text)); await t.ready(); __body.live(true); __body.around({ temp: 0.7 });`);
  await page.mouse.move(640, 360);
  g.has = (item) => run(`return __inventoryStore.getState().getItemCount('${item}')`);
  g.pouch = (id) => run(`return __materials.getState()['${id}']`);
  g.hold = (item) => run(`const s = __inventoryStore.getState(), i = s.inventorySlots.indexOf('${item}'); s.setSelectedSlotIndex(i); await t.frames(20); return i;`);
  /** One thing out of what is laid down together; closes the stump. */
  g.make = async (item, names, picture) => {
    await run(`__inventoryStore.getState().setSelectedSlotIndex(0)`);
    await openStump(page); await lay(page, ...names); await g.wait(600);
    if (picture) await g.shot(picture);
    const good = await take(page, item);
    if (!good) await page.keyboard.press('Escape');
    await g.wait(500); await page.mouse.move(640, 360); await g.wait(900);
    return good;
  };
  g.close = () => page.context().close();
  return g;
};

const parts = {
  berries: async () => {
    const g = await open('test=meadow&time=11');
    const bush = await g.run(`const p = t.player(), far = (f) => Math.hypot(f.x - p.x, f.z - p.z), all = __flowers.meadow.near(p.x, p.z, 58).filter((f) => f.kind === 'bramble').sort((a, b) => far(a) - far(b)); window.__bushes = all.length; return all[0];`);
    console.log(`     ${await g.run('return __bushes')} bushes within 58 m`);
    if (!ok(!!bush, 'a bramble grows near by')) return g.close();
    const go = (away) => g.run(`await t.goto(${bush.x} + ${away}, ${bush.z}); await t.wait(1500); t.lookAt(${bush.x}, ${bush.y + bush.tall * 0.6}, ${bush.z}); await t.frames(60);`);
    await go(4.5); await g.shot('bush-far');
    await go(1.7); await g.shot('bush');
    // Its line waits for the one before it: a flower beside the bush may be new in the field notes.
    const told = async () => (await g.run('return __said')).some((s) => s.includes('Blackberries'));
    for (let i = 0; i < 24 && !(await told()); i++) await g.wait(600);
    ok(await told(), 'the game says what the bush is');
    await g.key('KeyQ', 1200);
    ok(await g.has('berries') === 1, 'Q picks a handful');
    await g.shot('bush-picked');
    await g.key('KeyQ', 800);
    ok(await g.has('berries') === 1, 'picked, it has no more');
    await g.hold('berries'); await g.run(`__body.set({ fed: 0.1 }); await t.wait(2500);`); await g.shot('berries-in-hand-hungry');
    const hungry = await g.run('return __body.get()');
    await g.click('right', 300); await g.shot('eating'); await g.wait(1500);
    ok(await g.has('berries') === 0, 'right click eats them');
    const after = await g.run('return __body.get()');
    ok(after.fed > hungry.fed + 0.15 && after.pace > hungry.pace, `fed ${hungry.fed.toFixed(2)} to ${after.fed.toFixed(2)}, pace ${hungry.pace.toFixed(2)} to ${after.pace.toFixed(2)}`);
    await g.close();
  },
  cook: async () => {
    let g = await open('test=forest&time=12');
    await g.run(`const p = t.player(), d = __three.camera.getWorldDirection(__three.camera.position.clone()); window.__spot = { x: p.x + d.x * 1.8, z: p.z + d.z * 1.8 };
      for (let i = 0; i < 3; i++) __forage.lay('mushroom', __spot.x + i * 0.16 - 0.16, __spot.z + (i % 2) * 0.13, i * 2.1);
      await t.wait(1500); t.lookAt(__spot.x, t.groundAt(__spot.x, __spot.z), __spot.z); await t.frames(40);`);
    await g.shot('mushrooms');
    for (let i = 0; i < 3; i++) { await g.run(`const l = __forage.lying().find((e) => e.key.startsWith('laid')); if (l) t.lookAt(l.x, l.y + 0.05, l.z); await t.frames(30);`); await g.key('KeyQ', 900); }
    ok(await g.pouch('mushroom') === 3, 'Q takes three mushrooms');
    await g.run(`t.give('stick:3'); __materials.getState().add('fish', 1);`);
    ok(!(await g.make('skewer', ['mushroom', 'stick'], 'cook-no-fire')), 'nothing roasts without a fire');
    await g.close();
    g = await open('test=fire');
    await g.run(`t.give('stick:3'); __materials.getState().add('fish', 1); __materials.getState().add('mushroom', 3);`);
    ok(await g.make('skewer', ['mushroom', 'stick'], 'cook-skewer'), 'beside a fire: mushrooms and a stick make a skewer');
    await g.shot('skewer-in-hand');
    ok(await g.make('roast', ['fish', 'stick'], 'cook-fish'), 'fish and a stick make a roast fish');
    await g.shot('roast-in-hand');
    ok(await g.has('stick') === 1 && await g.pouch('mushroom') === 1 && await g.pouch('fish') === 0, 'what went into them is spent');
    await g.run(`__body.set({ fed: 0.1, warmth: 0.4 })`);
    await g.click('right', 1800);
    const b = await g.run('return __body.get()');
    ok(b.fed > 0.7 && b.warmth > 0.7, `the fish fills (${b.fed.toFixed(2)}) and warms (${b.warmth.toFixed(2)})`);
    await g.close();
  },
  fish: async () => {
    const g = await open('test=river&time=10');
    await g.run(`t.give('stick:1', 'rope:1'); __materials.getState().add('feather', 1);`);
    ok(await g.make('rod', ['stick', 'rope', 'feather'], 'rod-stump'), 'a stick, a rope and a feather make a rod');
    await g.shot('rod-in-hand');
    /** The nearest deep water in reach. */
    const spot = await g.run(`const p = t.player(); let best = null; for (let r = 4; r < 11; r++) for (let k = 0; k < 24; k++) { const a = k / 24 * 6.283, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r, y = t.groundAt(x, z); if (y < 3.3 && (!best || r < best.r)) best = { x, z, r, y }; } return best;`);
    if (!ok(!!spot, 'deep water in reach')) return g.close();
    // From the edge of the water, or the bank hides the feather.
    await g.run(`const p = t.player(), dx = ${spot.x} - p.x, dz = ${spot.z} - p.z, r = Math.hypot(dx, dz); let k = 0; while (k < r && t.groundAt(p.x + dx / r * (k + 0.8), p.z + dz / r * (k + 0.8)) > 4.55) k += 0.2; const x = p.x + dx / r * k, z = p.z + dz / r * k; await t.goto(x, z); await t.wait(800); t.lookAt(x + dx / r * 5, 4.5, z + dz / r * 5); await t.frames(30);`);
    await g.click('right', 500); await g.shot('cast'); await g.wait(1600);
    const line = () => g.run('return __fishing.look()');
    ok((await line()).state === 'floating', `the feather floats (${JSON.stringify(await line())})`);
    await g.shot('floating');
    await g.click('right', 700);
    ok((await line()).state === 'in' && await g.pouch('fish') === 0, 'pulled too early: nothing on it');
    await g.click('right', 2000);
    await g.run('__fishing.soon(0.3)');
    await g.page.waitForFunction(`__fishing.look().state === 'under'`, null, { timeout: 8000 });
    await g.wait(500); await g.shot('bite');
    await g.click('right', 380); await g.shot('caught'); await g.wait(1500);
    ok(await g.pouch('fish') === 1, 'pulled while it is under: a fish in the pouch');
    await g.click('right', 2000); await g.run('__fishing.soon(0.2)'); await g.wait(3600);
    ok((await line()).state === 'floating', 'left alone, it lets go and the feather comes up');
    await g.run(`__inventoryStore.getState().setSelectedSlotIndex(0); await t.wait(400);`);
    ok((await line()).state === 'in', 'something else in the hand: the line comes in');
    console.log('     said:', JSON.stringify(await g.run('return __said')));
    await g.close();
  },
};
for (const [name, part] of Object.entries(parts)) if (!only.length || only.includes(name)) { console.log(name); try { await part(); } catch (e) { failed++; console.log('FAIL', name, String(e).slice(0, 400)); } }
await browser.close();
console.log(`failed ${failed}, errors ${errors}`);
process.exit(failed || errors ? 1 : 0);
