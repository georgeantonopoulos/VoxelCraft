#!/usr/bin/env node
/**
 * Everything that is made by hand, made by hand: laid on the stump with real clicks and drags, and taken up.
 *   node scripts/check-stump.mjs <out dir> <address of the game> [all|ladder|tools|touch]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { drag, lay, openStump, take, takeTool } from './stump.mjs';
const [out, base, only = 'all'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const wants = (part) => only === 'all' || only === part;
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] });
let page, faults = 0;
const check = (what, ok, more = '') => { if (!ok) faults++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${more === '' ? '' : `: ${more}`}`); };
const open = async (viewport, more = {}) => {
  page = await (await b.newContext({ viewport, ...more })).newPage();
  page.on('pageerror', (e) => { faults++; console.log('error', String(e).slice(0, 300)); });
  page.on('console', (m) => { if (m.type() === 'error') { faults++; console.log('console error', m.text().slice(0, 300)); } });
  await page.goto(`${base}/?test=meadow&seed=1337`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 });
  await page.evaluate(() => window.__vcTest.ready());
};
const run = (js) => page.evaluate(`(async () => { const t = window.__vcTest; ${js} })()`);
const shot = (name) => page.screenshot({ path: `${out}/stump-${name}.png` });
/** Exactly this in pack and pouch, and the first of it, or nothing, in the hand. */
const carry = (pack, pouch = {}, tools = [], hand = null) => run(`
  __inventoryStore.getState().loadInventory({ customTools: Object.fromEntries(${JSON.stringify(tools)}.map((a, i) => ['tool_' + i, { id: 'tool_' + i, baseType: 'stick', attachments: a }])), customToolIds: ${JSON.stringify(tools.map((_, i) => `tool_${i}`))} });
  __materials.getState().load(${JSON.stringify(pouch)});
  for (const [k, n] of Object.entries(${JSON.stringify(pack)})) __inventoryStore.getState().addItem(k, n);
  const s = __inventoryStore.getState(); s.setSelectedSlotIndex(${hand ? `s.inventorySlots.indexOf('${hand}')` : 0}); await t.wait(150);`);
const left = () => run(`const s = __inventoryStore.getState(), m = __materials.getState(); return { hand: s.inventorySlots[s.selectedSlotIndex], open: !!document.querySelector('.stump-foot'), tools: Object.values(s.customTools).map((c) => c.attachments),
  ...Object.fromEntries(['stick', 'rope', 'shard', 'stone', 'torch', 'ladder', 'shovel', 'bag', 'glasslamp', 'lantern', 'pitch', 'marker', 'chime', 'whistle', 'hanging', 'antlers'].map((k) => [k, s.getItemCount(k)]).filter(([, n]) => n)), ...Object.fromEntries(['fibre', 'resin', 'glass', 'feather', 'shell', 'antler'].map((k) => [k, m[k]]).filter(([, n]) => n)) };`);

if (wants('all')) {
  await open({ width: 1280, height: 720 });
  for (const [gives, pack, pouch, kinds, rest] of [
    ['rope', {}, { fibre: 9 }, ['fibre'], { fibre: 1 }],
    ['bag', {}, { fibre: 5 }, ['fibre'], { fibre: 1 }],
    ['ladder', { rope: 2, stick: 5 }, { fibre: 3 }, ['rope', 'fibre', 'stick'], { stick: 1, fibre: 1 }],
    ['shovel', { stick: 2, shard: 1 }, { fibre: 2 }, ['stick', 'shard', 'fibre'], { shard: 1 }],
    ['glasslamp', {}, { glass: 2, resin: 2, fibre: 1 }, ['glass', 'resin', 'fibre'], {}],
    ['lantern', { stick: 1 }, { fibre: 3 }, ['fibre', 'stick'], {}],
    ['pitch', { torch: 1 }, { resin: 2 }, ['torch', 'resin'], {}],
    ['marker', { stick: 1 }, { feather: 3, fibre: 1 }, ['feather', 'stick', 'fibre'], {}],
    ['chime', { stick: 1 }, { shell: 4, fibre: 1 }, ['shell', 'fibre', 'stick'], {}],
    ['hanging', { stick: 1 }, { fibre: 5, feather: 3, shell: 2 }, ['stick', 'fibre', 'feather', 'shell'], {}],
    ['antlers', { stick: 1 }, { antler: 2, fibre: 2 }, ['antler', 'stick', 'fibre'], { fibre: 1 }],
    ['whistle', { shard: 1 }, { antler: 1 }, ['antler', 'shard'], { shard: 1 }],
  ]) {
    await carry(pack, pouch);
    await openStump(page);
    await lay(page, ...kinds);
    await page.waitForTimeout(700);
    await shot(gives);
    const got = await take(page, gives), now = await left();
    const { hand, open: still, tools, ...things } = now;
    check(`${gives}, of ${kinds.join(', ')}`, got && JSON.stringify(Object.entries({ ...rest, [gives]: 1 }).sort()) === JSON.stringify(Object.entries(things).sort()) && (gives === 'rope' ? still : !still && hand === gives), JSON.stringify(now));
    if (still) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
  }
  await page.context().close();
}

if (wants('ladder')) {
  await open({ width: 1280, height: 720 });
  await carry({ stick: 5, rope: 1 }, { fibre: 3 }, [], 'stick');
  await openStump(page);
  await shot('bare-stick');
  await drag(page, 'rope');
  const piles = () => page.evaluate(() => [...document.querySelectorAll('.stump-pile')].map((p) => [p.dataset.part, p.querySelectorAll('[data-there="true"]').length, p.querySelectorAll('.stump-thing').length]).sort());
  const both = await piles();
  await shot('ladder-or-rod');
  check('a stick and a rope could be a ladder or a rod: nothing is said yet', JSON.stringify(both) === JSON.stringify([['rope', 1, 1], ['stick', 1, 1]]), JSON.stringify(both));
  await lay(page, 'fibre'); await page.waitForTimeout(400);
  const faint = await piles();
  await shot('ladder-begun');
  check('with fibre it is a ladder, and shows what is missing', JSON.stringify(faint) === JSON.stringify([['fibre', 2, 2], ['rope', 1, 2], ['stick', 4, 4]]), JSON.stringify(faint));
  check('the fibre lies there', await page.locator('.stump-pile[data-part="fibre"][data-laid="true"]').count() === 1);
  await page.locator('.stump-pile[data-part="fibre"]').click(); await page.waitForTimeout(400);
  check('and a click takes it back', await page.locator('.stump-pile[data-part="fibre"][data-laid="true"]').count() === 0);
  check('with one rope there is no ladder to take', !(await take(page, 'ladder')));
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  const same = await left();
  check('leaving costs nothing', same.stick === 5 && same.rope === 1 && same.fibre === 3 && !same.open, JSON.stringify(same));

  // The trap there was: the rope of a tool, untied for the ladder.
  await carry({ stick: 5, rope: 1 }, { fibre: 3 }, [{ tail: 'rope', side_right: 'shard' }], 'tool_0');
  await openStump(page);
  for (let y = 380; y < 560 && (await left()).rope < 2; y += 12) for (let x = 500; x < 780 && (await left()).rope < 2; x += 14) await page.mouse.click(x, y);
  const untied = await left();
  check('the rope comes off the hook', untied.rope === 2, JSON.stringify(untied));
  await lay(page, 'rope', 'stick', 'fibre');
  await page.waitForTimeout(700); await shot('ladder-from-hook');
  await take(page, 'ladder');
  const after = await left();
  check('and the ladder is there, the flint still on its stick', after.ladder === 1 && !after.rope && after.stick === 1 && after.tools.length === 1 && !after.tools[0].tail, JSON.stringify(after));
  await page.context().close();
}

if (wants('tools')) {
  await open({ width: 1280, height: 720 });
  await carry({ stick: 2, shard: 2 }, { fibre: 1 }, [], 'stick');
  await openStump(page);
  const tie = async (id) => {
    await page.locator('.grove-slot[data-item="shard"]').click();
    await page.waitForTimeout(300);
    for (let i = 0; i < 4; i++) { // the stick turns slowly: ask again just before each try
      const p = (await run('return window.__stumpPoints();')).find((q) => q.id === id);
      if (p) { await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.up(); }
      await page.waitForTimeout(250);
      if ((await left()).shard === 1) return true;
    }
    return false;
  };
  check('a flint is bound to a glowing point', await tie('side_right'), JSON.stringify(await left()));
  await page.waitForTimeout(500); await shot('tool');
  await takeTool(page);
  const t = await left();
  check('and the tool is taken up by its name', !t.open && t.tools.length === 1 && Object.values(t.tools[0]).includes('shard') && t.stick === 1 && !t.fibre, JSON.stringify(t));
  // Changed, put away for something else, and left: the tool is as it was.
  await carry({ stone: 1 }, { fibre: 3 }, [{ side_left: 'shard' }], 'tool_0');
  await openStump(page);
  for (let y = 150; y < 330 && !(await left()).shard; y += 12) for (let x = 560; x < 780 && !(await left()).shard; x += 14) { await page.mouse.click(x, y); if (!(await page.locator('.stump-foot').count())) await openStump(page); }
  const off = await left();
  await lay(page, 'fibre');
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  const whole = await left();
  check('a tool taken apart is whole again when one leaves', off.shard === 1 && !whole.shard && !whole.stick && whole.fibre === 3 && JSON.stringify(whole.tools) === JSON.stringify([{ side_left: 'shard' }]), JSON.stringify([off, whole]));
  await page.context().close();
}

if (wants('touch')) {
  await open({ width: 844, height: 390 }, { hasTouch: true });
  await carry({ rope: 2, stick: 4 }, { fibre: 2 });
  await openStump(page);
  for (const n of ['rope', 'stick', 'fibre']) {
    await page.locator(`.grove-slot[data-item="${n}"], .grove-pouch-thing[data-thing="${n}"]`).first().tap(); await page.waitForTimeout(350);
    await page.touchscreen.tap(330, 60); await page.waitForTimeout(350);
  }
  await page.waitForTimeout(700); await shot('touch');
  check('on a phone, with taps', await take(page, 'ladder'), JSON.stringify(await left()));
  await page.context().close();
}
console.log(faults ? `${faults} faults` : 'all well');
await b.close();
process.exit(faults ? 1 : 0);
