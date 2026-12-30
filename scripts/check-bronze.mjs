#!/usr/bin/env node
/**
 * From a black stone in a brook to a bronze pick, played with real keys and clicks.
 *   node scripts/check-bronze.mjs <out dir> <address of the game> [find|melt|tool] [seed]
 * The burning is hurried along (`__kilns.step`); all else takes the time it takes.
 */
import { chromium } from 'playwright-core';
import { makeByHand, takeTool } from './stump.mjs';
import fs from 'node:fs';
const [out, base, only, seed = 1337] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const wants = (part) => !only || only === part;
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] });
const page = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
let faults = 0;
page.on('pageerror', (e) => { faults++; console.log('error', String(e).slice(0, 300)); });
page.on('console', (m) => { if (m.type() === 'error') { faults++; console.log('console error', m.text().slice(0, 300)); } });
const check = (what, ok, more = '') => { if (!ok) faults++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more === '' ? '' : `: ${more}`}`); return ok; };
const run = (js) => page.evaluate(`(async () => { const t = window.__vcTest; ${js} })()`);
const shot = (name) => page.screenshot({ path: `${out}/bronze-${name}.png` });
const go = async (query) => {
  await page.goto(`${base}/?${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 });
  await run(`window.__said = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text)); await t.ready();`);
};
const select = (item) => run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.findIndex((i) => i && String(i).startsWith('${item}'))); await t.wait(500);`);
const click = async (button = 'right', then = 700) => { await page.mouse.click(640, 360, { button }); await page.waitForTimeout(then); };
const pouch = () => run('const { copper, tinstone, bronze, sand } = __materials.getState(); return { copper, tinstone, bronze, sand };');
const said = () => run('return __said.at(-1) ?? "";');

if (wants('find')) for (const [scene, place] of [['brook', 'a brook'], ['river', 'a river']]) {
  await go(`test=${scene}&seed=${seed}&time=12`);
  const before = (await pouch()).tinstone;
  const got = await run(`
    const o = t.player();
    for (let ring = 0; ring < 10; ring++) {
      if (ring) { const a = ring * 0.7; await t.goto(o.x + Math.cos(a) * 34 * Math.ceil(ring / 3), o.z + Math.sin(a) * 34 * Math.ceil(ring / 3)); }
      await t.wait(5000);
      const p = t.player(), all = __forage.places().filter((f) => f.kind === 'tinstone').sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      for (const f of all.slice(0, 3)) {
        await t.goto(f.x + 1.0, f.z + 1.0); await t.wait(1500);
        const l = __forage.lying().find((e) => e.key === f.key);
        if (!l) continue;
        t.lookAt(l.x, l.y, l.z); await t.frames(30);
        return { ...l, near: all.length, moved: ring };
      }
    }
    return null;`);
  if (!check(`a tinstone lies by ${place}`, !!got, got ? `${got.near} within reach of the chunks around, after ${got.moved} moves` : '')) continue;
  await shot(`lies-${scene}`);
  await page.keyboard.press('KeyQ', { delay: 60 }); await page.waitForTimeout(1500);
  check('Q takes it into the pouch', (await pouch()).tinstone === before + 1, (await run('return __said;')).join(' | '));
}

if (wants('melt')) {
  await go(`test=kiln&seed=${seed}`);
  await run(`const k = __kilns.byId('k-hot'), s = k.state; s.sand = 0; s.melt = 0; s.heat = 0.5; s.fuel = 30; __materials.setState({ copper: 3, tinstone: 0, bronze: 0, sand: 2 }); t.give('stone:1'); await t.wait(200); t.lookAt(k.at.x, k.at.y + 0.6, k.at.z); await t.wait(300);`);
  await select('stone');
  await click();
  check('copper alone does not go in, and the kiln says what it lacks', (await pouch()).copper === 3 && /black, heavy stones where water runs/.test(await said()), await said());
  await run(`__materials.setState({ copper: 7, tinstone: 3 });`);
  await click();
  check('it first says what would go in, and takes nothing', (await pouch()).copper === 7 && /once more/.test(await said()), await said());
  await click();
  check('copper and tinstone go in, as much as fits', await run(`return __kilns.byId('k-hot').state.ore === 2;`) && (await pouch()).copper === 1 && (await pouch()).tinstone === 1, await said());
  await shot('ore');
  await select('bag');
  await click();
  check('no sand goes on top of it', (await pouch()).sand === 2, await said());
  await select('stick');
  await click(); await click();
  await run('__kilns.step(25); await t.wait(300); __kilns.step(18); await t.wait(700);');
  await shot('melting');
  await run('for (let i = 0; i < 40; i++) __kilns.step(1); await t.wait(600);');
  check('it says when the bronze is ready', (await run('return __said;')).some((s) => s.includes('The bronze is ready')));
  await shot('ready');
  await click();
  check('right click takes two bars out', (await pouch()).bronze === 2, await said());
  await select('stone');
  for (const n of [1, 2]) check(`bronze and a stone beside the kiln make blade ${n}`, await makeByHand(page, 'bronzeblade', () => shot(`stump-${n}`)) && await run(`return __inventoryStore.getState().getItemCount('bronzeblade') === ${n};`), await said());
  await page.waitForTimeout(900);
  await shot('blade-in-hand');
  await page.keyboard.press('KeyJ', { delay: 80 }); await page.waitForTimeout(900);
  const title = page.getByText('Copper into bronze');
  for (let i = 0; i < 16 && !(await title.isVisible().catch(() => false)); i++) { await page.keyboard.press('ArrowRight', { delay: 60 }); await page.waitForTimeout(350); }
  check('the sketchbook has a page for it', await title.isVisible().catch(() => false));
  await page.waitForTimeout(500); await shot('page');
}

if (wants('tool')) {
  await go(`test=meadow&seed=${seed}&time=14&give=bronzeblade:2,stick:1`);
  await run(`const s = __inventoryStore.getState(); for (const id of Object.keys(s.customTools)) s.removeCustomTool(id); __materials.getState().add('fibre', 2);`);
  await select('stick');
  await page.keyboard.press('KeyC', { delay: 80 }); await page.waitForTimeout(1500);
  const put = async (what, dx, dy) => {
    if (what) await page.locator(`.grove-slot[data-item="${what}"]`).first().click();
    await page.waitForTimeout(400);
    // The stick lies askew on the stump, by 0.6 of a radian; a metre there is 347 pixels.
    const x = 640 + (dx * Math.cos(0.6) + dy * Math.sin(0.6)) * 347, y = 360 - (dy * Math.cos(0.6) - dx * Math.sin(0.6) + 0.08) * 347;
    await page.mouse.move(x, y); await page.waitForTimeout(150); await page.mouse.click(x, y); await page.waitForTimeout(500);
  };
  await put('bronzeblade', 0.12, 0.35);
  await put(null, -0.12, 0.35);
  await shot('tied');
  const name = await page.getByTestId('take-tool').innerText();
  check('it is called a bronze pick', /bronze pick/i.test(name), name.replace(/\n/g, ' '));
  await takeTool(page); await page.waitForTimeout(1200);
  await shot('pick-in-hand');
  const depth = {};
  for (const pick of ['copperpick', 'bronzepick']) {
    await go(`test=cave&seed=${seed}&give=${pick}`);
    await select(`tool_test_${pick}_`);
    // How much is gone, asked of the ground itself: whoever digs at their own feet goes down with it.
    await run(`const q = t.player(); window.__at = { x: q.x, z: q.z, y: q.y + 0.6 }; t.look(t.camera().yawDeg, -60); await t.wait(400);`);
    const heights = () => run(`const out = [], o = window.__at; for (let dx = -3; dx <= 3; dx += 0.25) for (let dz = -3; dz <= 3; dz += 0.25) out.push(__vcDebug.rayDown(o.x + dx, o.y, o.z + dz)); return out;`);
    const was = await heights();
    for (let i = 0; i < 2; i++) await click('left', 850);
    await page.waitForTimeout(900);
    const now = await heights();
    depth[pick] = +was.reduce((sum, h, i) => sum + (h !== null && now[i] !== null && h > now[i] ? (h - now[i]) / 16 : 0), 0).toFixed(2);
    await shot(`hole-${pick}`);
  }
  check('bronze takes more of the rock than copper', depth.copperpick > 0 && depth.bronzepick > depth.copperpick, `two blows: ${JSON.stringify(depth)} m3`);
}
console.log(faults ? `FAULTS: ${faults}` : 'all well');
await b.close();
process.exit(faults ? 1 : 0);
