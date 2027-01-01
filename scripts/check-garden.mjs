// A garden, the way a player comes by it, with real keys and clicks: an acorn found and pressed in, a flower taken up with
// its root and set before a wall, berries in dug earth, rain, and what the save holds of it.
//   node scripts/check-garden.mjs [out dir] [url] [tree|flower|berries|find|touch]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const [out = 'output/garden', at = 'http://localhost:3000', ...only] = process.argv.slice(2), url = at.replace(/\/$/, '');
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
  g.click = async (button, wait = 900) => { await page.mouse.down({ button }); await g.wait(60); await page.mouse.up({ button }); await g.wait(wait); };
  g.key = async (k, wait = 900) => { await page.keyboard.press(k); await g.wait(wait); };
  g.shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
  g.start = async () => {
    await page.goto(`${url}/?${query}`);
    await page.waitForFunction('!!window.__vcTest');
    await run(`window.__said = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text)); await t.ready();
      /** Follows a flower's head in the wind for a while, as an eye does. */
      window.__aim = async (x, z) => { for (let i = 0; i < 90; i++) { const f = __flowers.meadow.near(x, z, 0.03)[0]; if (!f) return; const h = __flowers.head(f); t.lookAt(h.x, h.y, h.z); await t.frames(1); } };`);
    await page.mouse.move(640, 360);
  };
  await g.start();
  g.has = (item) => run(`return __inventoryStore.getState().getItemCount('${item}')`);
  /** Lines come one at a time: this one may still wait for its turn. */
  g.said = async (part) => { for (let i = 0; i < 30; i++) { if ((await run('return __said')).some((s) => s.includes(part))) return true; await g.wait(500); } return false; };
  g.hold = (item) => run(`const s = __inventoryStore.getState(), i = s.inventorySlots.indexOf('${item}'); s.setSelectedSlotIndex(i); await t.frames(20); return i;`);
  /** Stands before a place and looks at the ground there. */
  g.at = (x, z, up = 0, away = 1.7) => run(`await t.goto(${x}, ${z} + ${away}); await t.wait(700); t.lookAt(${x}, t.groundAt(${x}, ${z}) + ${up}, ${z}); await t.frames(40);`);
  g.trees = () => run('return __youngTrees.trees.all.filter((t) => t.hand)');
  g.sown = () => run('return __flowers.sown.all.filter((s) => s.hand)');
  g.empty = () => run(`__youngTrees.trees.kept.set([]); __flowers.sown.load(null); await t.wait(300);`);
  g.close = () => page.context().close();
  return g;
};

const parts = {
  tree: async () => {
    const g = await open('test=garden&time=11'), p = await g.run('const p = t.player(); return { x: p.x, z: p.z }');
    await g.empty();
    await g.hold('acorn');
    const x = p.x + 1, z = p.z - 1.5;
    await g.at(x, z); await g.shot('acorn-in-hand');
    await g.click('right', 250); await g.shot('pressing-in'); await g.wait(1200);
    ok(await g.has('acorn') === 4 && (await g.trees()).length === 1, 'right click presses an acorn in');
    ok(await g.said('comes up within a minute'), 'the game says what comes of it');
    await g.shot('planted');
    await g.click('right');
    ok(await g.has('acorn') === 4 && await g.said('Something is growing here already'), 'the same place takes no second one, and says so');
    await g.at(p.x, p.z - 4.55); await g.click('right');
    ok(await g.has('acorn') === 4 && await g.said('Too close to what stands here'), 'not right by the wall');
    await g.at(p.x, p.z - 3.4); await g.click('right');
    ok(await g.has('acorn') === 3 && (await g.trees()).length === 2, 'a step and a half from the wall it takes');
    await g.wait(4000);
    ok((await g.trees()).length === 2, 'and stays there');
    await g.run(`t.look(0, 40); await t.frames(10);`); await g.click('right', 1500);
    ok(await g.has('acorn') === 3 && (await g.trees()).length === 2, 'aimed at the sky nothing is lost');

    await g.at(x, z);
    for (const [name, minutes] of [['tree-1-minute', 1], ['tree-5-minutes', 4], ['tree-20-minutes', 15], ['tree-an-hour', 39.5]]) {
      await g.run(`__youngTrees.pass(${minutes}); await t.wait(1500);`);
      if (minutes > 10) await g.run(`await t.goto(${x}, ${z} + 4.5); await t.wait(600); t.lookAt(${x}, t.groundAt(${x}, ${z}) + 1.1, ${z}); await t.frames(40);`);
      await g.shot(name);
    }
    // Rain: the same seconds bring more.
    await g.empty(); await g.hold('pinecone'); await g.at(x, z); await g.click('right', 500);
    const born = (await g.trees())[0]?.born;
    ok(!!born, 'a pine cone is pressed in');
    await g.wait(12000);
    ok((await g.trees())[0].born === born, 'dry, it grows by the clock');
    await g.run(`__weather.set('rain'); await t.wait(26000);`);
    ok((await g.trees())[0].born < born - 20000, `rain made it ${Math.round((born - (await g.trees())[0].born) / 1000)} s older in 26 s`);
    await g.shot('in-the-rain');
    await g.close();
  },
  flower: async () => {
    const g = await open('test=garden&time=11'), p = await g.run('const p = t.player(); return { x: p.x, z: p.z }');
    await g.empty();
    const pick = () => g.run(`const f = __flowers.meadow.near(${p.x}, ${p.z}, 14).filter((f) => ['daisy', 'buttercup', 'poppy', 'cornflower', 'knapweed'].includes(f.kind) && f.age === 1 && !f.hand && __flowers.meadow.near(f.x, f.z, 0.5).length < 4).sort((a, b) => b.tall - a.tall)[0]; return f && { ...f };`);
    const f = await pick();
    if (!ok(!!f, 'a flower grows near by')) return g.close();
    const aim = () => g.run(`await t.goto(${f.x}, ${f.z} + 1.1); await t.wait(900); await __aim(${f.x}, ${f.z});`);
    await aim(); await g.shot('wild-flower');
    ok(await g.said('takes a flower up with its root'), 'looked at for a while, the game says it can be moved');
    const before = await g.has(f.kind), count = () => g.run(`return __flowers.meadow.near(${f.x}, ${f.z}, 1).length`), stood = await count();
    await aim(); await g.key('KeyQ', 260); await g.shot('lifting'); await g.wait(1400);
    ok(await g.has(f.kind) === before + 1, `Q takes the ${f.kind} up`);
    ok(await count() === stood - 1, 'one less stands there');
    await g.hold(f.kind); await g.shot('flower-in-hand');
    const x = p.x + 0.4, z = p.z - 4.45;
    await g.at(x, z, 0, 1.5); await g.click('right', 1300);
    ok(await g.has(f.kind) === before && (await g.sown()).length === 1, 'right click sets it before the wall');
    for (const [i, kind] of ['poppy', 'daisy', 'poppy', 'daisy'].entries()) { await g.hold(kind); await g.at(x + 0.35 * (i + 1), z + 0.12 * (i % 2), 0, 1.5); await g.click('right', 700); }
    const row = (await g.sown()).length; ok(row >= 4, `a row of ${row}`);
    await g.at(x + 0.8, z, 0.2, 1.6); await g.wait(1600); await g.shot('bed-by-the-wall');
    await g.wait(2500);
    const kept = await g.run(`const all = (name) => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith(name))) ?? '[]'); return { set: all('vc-flowers-v1-').filter((s) => s.hand).length, lifted: all('vc-lifted-v1-').length };`);
    ok(kept.set === row && kept.lifted === 1, `saved: ${kept.set} set, ${kept.lifted} lifted`);
    const s = (await g.sown())[1];
    await g.run(`const f = __flowers.meadow.near(${s.x}, ${s.z}, 0.05).find((f) => f.hand); await t.goto(f.x, f.z + 1.1); await t.wait(700); await __aim(f.x, f.z);`);
    await g.key('KeyQ', 1200);
    ok((await g.sown()).length === row - 1, 'what was set can be taken up again');
    ok(!!(await g.run(`return __flowers.meadow.pick ? __flowers.meadow.near(${x}, ${z}, 1.6).filter((f) => f.hand && f.age === 1).length === ${row - 1} : false`)), 'they stand open, for the butterflies too');
    await g.close();
  },
  berries: async () => {
    const g = await open('test=garden&time=11'), p = await g.run('const p = t.player(); return { x: p.x, z: p.z }');
    await g.empty();
    const x = p.x + 0.6, z = p.z - 1.6;
    await g.hold('berries'); await g.at(x, z); await g.click('right', 1500);
    ok(await g.has('berries') === 3 && !(await g.sown()).length, 'on grass berries are eaten');
    await g.hold('shovel'); await g.at(x, z); await g.click('left', 1800);
    await g.hold('berries'); await g.run(`t.lookAt(${x}, t.groundAt(${x}, ${z}), ${z}); await t.wait(1500);`);
    ok(await g.said('here plants them'), 'before bare earth the game says that they can be planted');
    await g.shot('berries-before-earth');
    await g.click('right', 1400);
    ok(await g.has('berries') === 2 && (await g.sown())[0]?.kind === 'bramble', 'in dug earth they are planted');
    await g.shot('berries-planted');
    for (const [name, m] of [['bush-4-minutes', 4], ['bush-bearing', 9]]) {
      await g.run(`__flowers.sown.water(${m} * 60000); await t.wait(1800);`); await g.shot(name);
    }
    const bush = await g.run(`return __flowers.meadow.near(${x}, ${z}, 1).find((f) => f.kind === 'bramble')`);
    if (ok(bush?.age === 1, 'the bush is grown')) {
      await g.run(`await t.goto(${bush.x}, ${bush.z} + 1.7); await t.wait(700); t.lookAt(${bush.x}, ${bush.y + bush.tall * 0.6}, ${bush.z}); await t.frames(40);`);
      await g.key('KeyQ', 1200);
      ok(await g.has('berries') === 3, 'and bears: Q picks a handful');
    }
    await g.close();
  },
  /** Under the trees lie their seeds. */
  find: async () => {
    const g = await open('test=forest&time=12');
    const lies = () => g.run(`await t.wait(4000); return __forage.lying().filter((l) => ['acorn', 'pinecone', 'seedpod', 'gumnut'].includes(l.kind)).map((l) => ({ kind: l.kind, x: l.x, y: l.y, z: l.z }));`);
    const near = await lies();
    if (ok(near.length > 0, `${near.length} seeds lie under the trees around`)) {
      const s = near[0];
      await g.run(`await t.goto(${s.x} + 0.2, ${s.z} + 1.2); await t.wait(1200); t.lookAt(${s.x}, ${s.y} + 0.03, ${s.z}); await t.frames(50);`); await g.shot('seed-on-the-ground');
      await g.key('KeyQ', 1600);
      ok(await g.has(s.kind) === 1, `Q takes the ${s.kind} into the pack`);
      ok(await g.said('presses it in') || await g.said('presses one in'), 'and the game says what to do with it');
    }
    await g.close();
  },
  touch: async () => {
    const g = await open('test=garden&time=11'), p = await g.run('const p = t.player(); return { x: p.x, z: p.z }');
    await g.empty();
    await g.run(`__settings.getState().setInputMode('touch'); await t.wait(600);`);
    await g.hold('acorn'); await g.at(p.x + 0.8, p.z - 1.5);
    const press = async (name) => { const b = g.page.getByText(name, { exact: true }).first(); if (!await b.count()) return false; const r = await b.boundingBox(); await g.page.mouse.click(r.x + r.width / 2, r.y + r.height / 2); await g.wait(1100); return true; };
    await g.shot('touch');
    ok(await press('Plant') && (await g.trees()).length === 1, 'the button says Plant, and plants');
    await g.close();
  },
};
for (const [name, play] of Object.entries(parts)) { if (only.length && !only.includes(name)) continue; console.log(name); await play(); }
await browser.close();
console.log(failed || errors ? `${failed} failed, ${errors} errors` : 'all good');
process.exit(failed || errors ? 1 : 0);
