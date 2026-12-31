#!/usr/bin/env node
/**
 * The spyglass, played with real keys and clicks.
 *   node scripts/check-glass.mjs <out dir> <address of the game> [make|look|door] [seed]
 */
import { chromium } from 'playwright-core';
import { makeByHand } from './stump.mjs';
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
const shot = (name) => page.screenshot({ path: `${out}/glass-${name}.png` });
const go = async (query) => {
  await page.goto(`${base}/?${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__vcTest, null, { timeout: 60000 });
  await run(`window.__said = []; addEventListener('vc-hud-note', (e) => __said.push(e.detail.text)); await t.ready();`);
};
const select = (item) => run(`const s = __inventoryStore.getState(); s.setSelectedSlotIndex(s.inventorySlots.findIndex((i) => i && String(i).startsWith('${item}'))); await t.wait(500);`);
const click = async (button = 'left', then = 1100) => { await page.mouse.click(640, 360, { button }); await page.waitForTimeout(then); };
/** How many squares of land are on the map, as the save has it (written two seconds after a change). */
const mapped = async () => { await page.waitForTimeout(2600); return run(`const k = Object.keys(localStorage).find((k) => k.startsWith('vc-map-v1-')); let n = 0;
  for (const text of Object.values(JSON.parse(localStorage.getItem(k) ?? 'null')?.[0]?.seen ?? {})) for (const c of atob(text)) for (let i = c.charCodeAt(0); i; i &= i - 1) n++; return n;`); };
const heard = async (words) => { for (let i = 0; i < 24; i++) { if ((await run('return __said;')).some((s) => words.test(s))) return true; await page.waitForTimeout(500); } return false; };

if (wants('make')) {
  await go(`test=kiln&seed=${seed}`);
  await run(`const k = __kilns.byId('k-hot'); __materials.setState({ bronze: 1, crystal: 2 }); t.give('stone:1'); await t.wait(200); t.lookAt(k.at.x, k.at.y + 0.6, k.at.z);`);
  await select('stone');
  check('a bar of bronze, two crystals and a stone by a fire make a spyglass', await makeByHand(page, 'spyglass', () => shot('stump')) && await run('const m = __materials.getState(); return m.bronze === 0 && m.crystal === 0;'));
  await page.waitForTimeout(900);
  await shot('in-hand');
}

if (wants('door')) {
  // Before a door the button first takes the glass down, and only then opens it. From a cave no land is seen.
  await go(`test=hut&seed=${seed}&give=spyglass`);
  const door = `const d = Object.values(__logStore.getState().logs).find((l) => l.kind === 'door');`;
  const found = await run(`${door} const p = { x: d.position[0], y: d.position[1], z: d.position[2] }, e = __three.camera.position, a = Math.atan2(e.x - p.x, e.z - p.z); t.teleport(p.x + Math.sin(a) * 1.7, e.y + 0.1, p.z + Math.cos(a) * 1.7); await t.wait(700); t.lookAt(p.x, p.y, p.z); await t.wait(300); return { open: !!d.open, away: Math.hypot(p.x - __three.camera.position.x, p.z - __three.camera.position.z) };`);
  await select('spyglass');
  await run('__glass.setState({ up: true }); await t.wait(900);');
  await click('right', 900);
  check('before a door the click takes the glass down', await run('return !__glass.getState().up;') && await run(`${door} return !!d.open;`) === found.open);
  await click('right', 900);
  check('and the next one is for the door', await run(`${door} return !!d.open;`) !== found.open);
  await go(`test=cave&seed=${seed}&give=spyglass`);
  await select('spyglass');
  const squares = await mapped();
  await click('right', 900);
  for (const yaw of [0, 90, 180, 270]) await run(`t.look(${yaw}, 0); await t.wait(1900);`);
  check('from a cave no land goes onto the map', await mapped() === squares && await run('return __glass.getState().up;'));
}

if (wants('look')) {
  await go(`test=animals&seed=${seed}&give=spyglass,stone`);
  const fov = () => run('return __three.camera.fov;');
  const met = () => run(`const k = Object.keys(localStorage).find((k) => k.startsWith('vc-journal-v1-')); return (JSON.parse(localStorage.getItem(k) ?? '[]') ?? []).map((n) => n.page);`);
  const bare = await fov();
  // Hills one after another: the first place further off than the notes reach with the bare eye (32 m) where the animal can be seen.
  const spots = await run(`const eye = __three.camera.position.clone(), out = [];
    for (const ahead of [36, 40, 44]) for (let right = -30; right <= 30; right += 5) {
      __animals([{ who: 'boar', ahead, right, turn: 1.4 }]);
      const a = __wildlife.groups[0].members[0]; let free = Infinity;
      for (let s = 2; s < 17; s++) { const k = s / 20, y = __vcDebug.rayDown(eye.x + (a.x - eye.x) * k, eye.y + 20, eye.z + (a.z - eye.z) * k); free = Math.min(free, y === null ? 0 /* that land has no body yet */ : eye.y + (a.y + 0.6 - eye.y) * k - y); }
      out.push({ ahead, right, free });
    }
    out.sort((a, b) => b.free - a.free); const h = out.at(-1); __animals([{ who: 'boar', ahead: h.ahead, right: h.right, turn: 1.4 }]); return out;`);
  const rise = spots.at(-1).free < -0.1;
  await select('spyglass');
  await run('const a = __wildlife.groups[0].members[0]; t.lookAt(a.x, a.y + 0.5, a.z); await t.wait(1800);');
  await shot('bare');
  const before = await met(), seen = await mapped();
  await click('right', 2600);
  check('right click puts it to the eye', await fov() < bare / 3, `${bare.toFixed(0)} to ${(await fov()).toFixed(0)} degrees`);
  await shot('through');
  await page.waitForTimeout(2500);
  if (rise) check('what a rise hides is not written down', !(await met()).includes('boar'));
  let far = null;
  for (const { ahead, right } of spots.slice(0, 8)) {
    await run(`__animals([{ who: 'boar', ahead: ${ahead}, right: ${right}, turn: 1.4 }]); const a = __wildlife.groups[0].members[0]; t.lookAt(a.x, a.y + 0.5, a.z); await t.wait(2200);`);
    if ((await met()).includes('boar')) { far = ahead; break; }
  }
  await shot('boar');
  const after = await met();
  check('a boar far off is written down only through the glass', !before.includes('boar') && after.includes('boar'), `${far} m, ${before} / ${after}`);
  await run('const p = t.player(); t.look(p.yaw ?? 0, -2); await t.wait(3000);');
  for (const yaw of [60, 120, 180, 240, 300]) await run(`t.look(${yaw}, -2); await t.wait(2600);`);
  const now = await mapped();
  check('land it rests on is drawn onto the map', now > seen, `${seen} to ${now} squares`);
  await shot('land');
  const at = await run('return t.player();');
  await page.keyboard.down('KeyW'); await page.waitForTimeout(1500); await page.keyboard.up('KeyW');
  const slow = await run('return t.player();');
  await click('right', 900);
  check('another right click takes it down, and the eye is as it was', Math.abs(await fov() - bare) < 0.01);
  await run(`t.teleport(${at.x}, ${at.y}, ${at.z}); await t.wait(500);`);
  const from = await run('return t.player();');
  await page.keyboard.down('KeyW'); await page.waitForTimeout(1500); await page.keyboard.up('KeyW');
  const fast = await run('return t.player();'), way = (a, c) => Math.hypot(a.x - c.x, a.z - c.z);
  check('one walks slowly with it at the eye', way(at, slow) < way(from, fast) * 0.7, `${way(at, slow).toFixed(1)} m against ${way(from, fast).toFixed(1)} m`);
  await run(`__animals([{ who: 'doe', ahead: 2, right: 0, turn: 1.4 }]);`);
  await click('right', 900);
  check('it goes up with an animal close by', await fov() < bare / 3);
  await run(`__animals([]);`);
  await click('right', 900);
  check('and comes down', Math.abs(await fov() - bare) < 0.01);
  await click('right', 900);
  await select('stone');
  await page.waitForTimeout(700);
  check('taking something else in hand takes it down too', Math.abs(await fov() - bare) < 0.01);
}

await b.close();
process.exit(faults ? 1 : 0);
