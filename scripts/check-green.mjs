#!/usr/bin/env node
/**
 * Copper in a world one comes back to: on the title screen, Continue; then to rock that wears copper's green on the screen (read from
 * the mesh that is drawn), and real blows at it. What looks like copper has to give copper, within a few blows.
 *   node scripts/check-green.mjs <address of the game> <out dir> [seed:TYPE ...]     TOOL=pick (a flint pick, default) | pickaxe
 *   ASK='?key=..&log'  added to the address the first time
 *   AT=x,y,z           only the green nearest to this place, with a picture and what was struck after every blow
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const [url, out, ...asked] = process.argv.slice(2), worlds = asked.length ? asked : ['1337:DEFAULT'];
const BLOWS = 5, SPOTS = 14;
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] });
let faults = 0;
for (const world of worlds) {
  const [seed, type] = world.split(':');
  const p = await (await b.newContext({ viewport: { width: 1100, height: 660 } })).newPage();
  p.on('pageerror', (e) => { faults++; console.log('error', String(e).slice(0, 200)); });
  await p.goto(url + (process.env.ASK ?? ''), { waitUntil: 'load' });
  await p.evaluate(({ seed, type, tool }) => {
    localStorage.setItem('vc-worlds-v1', JSON.stringify([{ type, seed: +seed, name: 'Fernhollow', lastPlayed: Date.now(), createdAt: 1 }]));
    const id = 'tool_check';
    localStorage.setItem(`vc-inventory-v1-${seed}:${type}`, JSON.stringify(tool === 'pickaxe' ? { hasPickaxe: true, customTools: {}, customToolIds: [] }
      : { hasPickaxe: false, customToolIds: [id], customTools: { [id]: { id, baseType: 'stick', attachments: { side_left: 'shard', side_right: 'shard' } } } }));
  }, { seed, type, tool: process.env.TOOL });
  /** In by Continue, twice over: the second time it is a world one comes back to. */
  for (let i = 0; i < 2; i++) {
    await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(2000);
    await p.getByText('Continue').click();
    await p.waitForSelector('[data-ready]', { timeout: 60000 }); await p.waitForTimeout(400);
    await p.locator('[data-ready]').first().click().catch(() => {});
    const step = p.getByText('Step in'); if (await step.count()) await step.first().click({ timeout: 4000 }).catch(() => {}); // the first click may have been enough
    await p.waitForFunction(() => window.__vcDebug?.player?.(), null, { timeout: 30000 }); await p.waitForTimeout(3000);
  }
  const held = await p.evaluate(() => { const s = window.__inventoryStore.getState(), n = s.inventorySlots.findIndex((x) => String(x).startsWith('tool_') || String(x).includes('pick')); s.setSelectedSlotIndex(n); return s.inventorySlots[n]; });
  // Hovering before the rock: standing, one fell or was let out of a tight place between the look and the blow, and struck something else.
  await p.keyboard.press('/'); await p.waitForTimeout(300); await p.keyboard.type('/fly'.slice((await p.evaluate(() => document.activeElement?.value ?? '')).length)); await p.keyboard.press('Enter'); await p.waitForTimeout(400);
  /** Every blow that broke ground, from the game's own diary. */
  const digs = () => p.evaluate(() => (window.__log?.lines ?? []).filter((l) => l.what === 'dig'));
  if (!await p.evaluate(() => Array.isArray(window.__log?.lines))) { faults++; console.log('no diary to judge by'); }
  const only = process.env.AT?.split(',').map(Number);
  const spots = await p.evaluate(({ most, only }) => {
    const found = [];
    for (const { chunk: c } of window.__chunkDataManager.chunks.values()) {
      const pos = c.meshPositions, nor = c.meshNormals, green = c.meshLightColors;
      if (!pos || !green) continue;
      for (let i = 0; i < pos.length / 3; i++) if (green[i * 4 + 3] > 0.45) found.push({ x: pos[i * 3] + c.cx * 32, y: pos[i * 3 + 1], z: pos[i * 3 + 2] + c.cz * 32, n: [nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]], v: green[i * 4 + 3] });
    }
    if (only) return { all: found.length, kept: [found.sort((f, g) => Math.hypot(f.x - only[0], f.y - only[1], f.z - only[2]) - Math.hypot(g.x - only[0], g.y - only[1], g.z - only[2]))[0]] };
    // Anywhere, not only the richest: every third metre or so.
    const kept = [];
    for (let k = 0; k < found.length && kept.length < most * 4; k++) { const f = found[(k * 7919) % found.length]; if (kept.every((g) => Math.hypot(g.x - f.x, g.y - f.y, g.z - f.z) > 3)) kept.push(f); }
    return { all: found.length, kept };
  }, { most: SPOTS, only });
  let tried = 0, gave = 0, blows = 0, missed = 0;
  const bad = [];
  for (const s of spots.kept) {
    if (tried >= SPOTS) break;
    const before = await p.evaluate(() => window.__materials.getState().mined);
    const last = (await digs()).at(-1)?.s ?? -1;
    let n = 0, got = false, hit = false;
    for (; n < BLOWS && !got; n++) {
      const ok = await p.evaluate(async (s) => {
        const d = window.__vcDebug, [a, b, c] = s.n, back = 1.5;
        // The eye is about 0.8 m over the middle of the body.
        d.teleport(s.x + a * back, s.y + b * back - 0.6, s.z + c * back);
        await new Promise((r) => setTimeout(r, 60));
        const eye = window.__three?.camera?.position ?? null, at = d.player().t, e = eye ?? { x: at.x, y: at.y + 0.8, z: at.z };
        const dx = s.x - a * 0.3 - e.x, dy = s.y - b * 0.3 - e.y, dz = s.z - c * 0.3 - e.z;
        d.look(Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)));
        await new Promise((r) => setTimeout(r, 40));
        const aim = d.aim(4.5);
        return { aim, near: Math.hypot(dx, dy, dz) };
      }, s);
      if (n === 0) { hit = JSON.stringify(ok.aim ?? null).includes('terrain') && ok.near < 3; if (!hit) break; }
      if (ok.near > 4) { hit = false; break; } // it stood in rock and was let out into the open: not this place's fault
      await p.mouse.down(); await p.waitForTimeout(60); await p.mouse.up(); await p.waitForTimeout(560);
      got = await p.evaluate((m) => window.__materials.getState().mined > m, before);
      if (only) console.log("  ", await p.evaluate(() => JSON.stringify(window.__log?.lines?.filter((l) => l.what === "dig").slice(-1) ?? "no diary")));
      if (only) { console.log(`  blow ${n + 1}: ${got ? 'copper' : 'nothing'}, looked at ${JSON.stringify(ok)}`); await p.screenshot({ path: `${out}/${seed}-${type}-blow-${n + 1}.png` }); }
    }
    // The last blow may still be on its way when the machine is busy; and a picture of rock at rest is wanted, not of a blow half shown.
    if (hit && !got) { await p.waitForTimeout(2000); got = await p.evaluate((m) => window.__materials.getState().mined > m, before); }
    if (!hit && !n) continue; // no room to stand before it
    // Only what struck the green one looked at says anything about it. Struck there and not green is the game's fault as well.
    const struck = (await digs()).filter((l) => l.s > last && Math.hypot(l.at[0] - s.x, l.at[1] - s.y, l.at[2] - s.z) < 0.9);
    if (!got && struck.length < 3) { missed++; continue; }
    tried++; blows += n;
    if (got) gave++; else {
      bad.push({ at: [s.x, s.y, s.z].map((v) => +v.toFixed(1)), green: +s.v.toFixed(2) });
      if (bad.length < 4) await p.screenshot({ path: `${out}/${seed}-${type}-nothing-${bad.length}.png` });
    }
  }
  if (tried) await p.screenshot({ path: `${out}/${seed}-${type}.png` });
  const kept = await p.evaluate(() => window.__materials.getState());
  await p.waitForTimeout(400);
  const saved = await p.evaluate((seed) => JSON.parse(localStorage.getItem(`vc-materials-v1-${seed}`) ?? 'null'), seed);
  console.log(`${world}, ${held}: ${spots.all} green points; ${gave} of ${tried} places gave copper, ${tried ? (blows / tried).toFixed(1) : '-'} blows each; pouch ${kept.copper}, saved ${saved?.copper}`);
  if (bad.length) console.log('  nothing at', JSON.stringify(bad.map((x) => x.at)));
  if (missed) console.log(`  ${missed} more places not judged: fewer than three blows struck there`);
  if (!only && tried < 4) { faults++; console.log('  too few places judged'); }
  if (bad.length || (tried && saved?.copper !== kept.copper)) faults++;
  await p.context().close();
}
await b.close();
console.log(faults ? `FAULTS: ${faults}` : 'all well');
process.exit(faults ? 1 : 0);
