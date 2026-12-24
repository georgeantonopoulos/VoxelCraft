#!/usr/bin/env node
/**
 * Mines like a player (real clicks and keys), across a chunk's edge if asked, with the processor slowed if asked, and
 * counts what must never be: the picture's edge behind rock (`cut`), eye or body inside it, leaps, stones lost in it.
 *   URL=http://localhost:3000 node scripts/check-mining.mjs <out dir> <slowdown, 1 = none> <scene> <1 = at a chunk's edge>
 */
import { chromium } from 'playwright-core';
const [out, slow, scene, bx] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-unsafe-webgpu', '--enable-gpu'] });
const page = await (await browser.newContext({ viewport: { width: 1000, height: 600 } })).newPage();
page.on('console', (m) => { if (m.text().includes('[Player]')) console.log(m.text().slice(0, 160)); });
await page.goto(`${process.env.URL ?? 'http://localhost:3000'}/?test=${scene}&give=pickaxe,stone:6&hud=hidden`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__vcTest); await page.evaluate(() => window.__vcTest.ready());
const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: +slow });
await page.evaluate(async (bx) => {
  const { terrainRuntime: land } = await import('/src/features/terrain/logic/TerrainRuntime.ts');
  if (bx) { const p = window.__vcTest.player(), x = Math.round(p.x / 32) * 32; await window.__vcTest.goto(x + 0.1, p.z); await window.__vcTest.settle(); }
  const { physicsItemBodies } = await import('/src/state/physicsItemBodies.ts');
  const W = window.__v = { things: physicsItemBodies, was: new Map(), through: [], fellThrough: [], thingInRock: {}, cut: 0, eyeRock: 0, bodyRock: 0, frames: 0, at: [], leaps: [], behind: 0, worstBehind: 0, last: null, dts: 0, t0: performance.now(), minY: 1e9 };
  const solid = (x, y, z) => land.isSolidAtWorld(x, y, z) === true;
  const tick = () => { const m = window.__three.camera.matrixWorld.elements, t = window.__vcDebug.player().t; W.frames++;
    let cut = 0; for (const [a, b] of [[0,0],[1,1],[-1,1],[1,-1],[-1,-1]]) { const q=[0,1,2].map((k)=>m[12+k]+m[k]*a*0.068+m[4+k]*b*0.041-m[8+k]*0.05), d=[q[0]-t.x,q[1]-t.y,q[2]-t.z], l=Math.hypot(...d); if (window.__vcDebug.groundRay([t.x,t.y,t.z], d.map((v)=>v/l), l) !== null) cut++; }
    if (cut) { W.cut++; if (W.at.length < 6) W.at.push([+(m[13]-t.y).toFixed(2), cut]); }
    if (solid(m[12], m[13], m[14])) W.eyeRock++;
    if (solid(t.x, t.y, t.z)) W.bodyRock++;
    // Ground underfoot by the physics against the ground as dug.
    const h = window.__vcDebug.groundRay([t.x, t.y, t.z], [0, -1, 0], 20); let s = 0; while (s < 20 && !solid(t.x, t.y - s, t.z)) s += 0.1;
    if (Math.abs((h ?? 20) - s) > 0.6) { W.behind++; } 
    if (W.last) { const n = Math.ceil(Math.hypot(t.x-W.last.x,t.y-W.last.y,t.z-W.last.z) / 0.1); for (let i = 1; i < n; i++) { const f = i / n; if (solid(W.last.x+(t.x-W.last.x)*f, W.last.y+(t.y-W.last.y)*f, W.last.z+(t.z-W.last.z)*f)) { W.fellThrough.push([+W.last.y.toFixed(1), +t.y.toFixed(1)]); break; } } }
    if (W.last) { const d = Math.hypot(t.x-W.last.x,t.y-W.last.y,t.z-W.last.z); if (d > 1.3) W.leaps.push([+d.toFixed(1), +(t.y - W.last.y).toFixed(1)]); }
    // Every loose thing: did it go through rock since the last frame, and is it in rock now?
    for (const [id, get] of W.things) { const q = get()?.translation(); if (!q) { W.was.delete(id); continue; } const o = W.was.get(id);
      if (o) { const n = Math.ceil(Math.hypot(q.x-o.x,q.y-o.y,q.z-o.z) / 0.1); let deep = 0; for (let i = 1; i < n; i++) { const f = i / n; if (solid(o.x+(q.x-o.x)*f, o.y+(q.y-o.y)*f+0.15, o.z+(q.z-o.z)*f)) deep++; } if (deep > 3) W.through.push([id.slice(0, 8), +o.y.toFixed(1), +q.y.toFixed(1)]); }
      W.was.set(id, { x: q.x, y: q.y, z: q.z }); if (solid(q.x, q.y + 0.2, q.z)) W.thingInRock[id] = (W.thingInRock[id] ?? 0) + 1; }
    W.last = { ...t }; W.minY = Math.min(W.minY, t.y); requestAnimationFrame(tick); };
  tick();
}, bx === '1');
const slot = await page.evaluate(() => window.__inventoryStore.getState().inventorySlots.findIndex((s) => String(s).includes('pick')));
await page.evaluate((s) => window.__vcTest.select(s + 1), slot);
const y0 = await page.evaluate(() => window.__vcTest.player().y);
for (let i = 0; i < 150; i++) { await page.evaluate(async (i) => { const t = window.__vcTest; const down = i < 60; t.look(down ? i * 31 : Math.floor(i / 14) * 40 + Math.sin(i * 1.3) * 16, down ? -84 + (i % 4) * 7 : [-35, 0, -20, 22, -50, 5][i % 6]); const w = !down || i % 3 === 0 ? t.key('KeyW', 250) : null; await t.click('left', 50); await t.wait(330); await w; if (i % 11 === 10) await t.key('Space', 80); }, i);
  if (i % 30 === 29) await page.screenshot({ path: `${out}/${scene}-${slow}-${i + 1}.png` }); }
await page.evaluate(async () => { const t = window.__vcTest; const n = window.__inventoryStore.getState().inventorySlots.findIndex((s) => s === 'stone'); if (n >= 0) t.select(n + 1); for (let k = 0; k < 5; k++) { t.look(k * 72, -50); await t.click('right', 60); await t.wait(700); } await t.wait(1500); });
await page.evaluate((s) => window.__vcTest.select(s + 1), slot);
for (let i = 0; i < 20; i++) await page.evaluate(async (i) => { const t = window.__vcTest; t.look(i * 47, -65); await t.click('left', 50); await t.wait(400); }, i);
await page.waitForTimeout(2500);
console.log('items', JSON.stringify(await page.evaluate(async () => { const { terrainRuntime: land } = await import('/src/features/terrain/logic/TerrainRuntime.ts'); const { physicsItemBodies: b } = await import('/src/state/physicsItemBodies.ts'); const p = window.__vcDebug.player().t; return [...b.values()].map((g) => { const q = g()?.translation(); return q ? { dy: +(q.y - p.y).toFixed(1), rock: land.isSolidAtWorld(q.x, q.y + 0.2, q.z) } : null; }); })));
console.log(scene, slow, bx, JSON.stringify(await page.evaluate((y0) => { const W = window.__v; const { cut, frames, at, eyeRock, bodyRock, behind, leaps, minY, through, fellThrough, thingInRock } = W; return { fellThrough, through, thingInRock, cut, eyeRock, bodyRock, behind, frames, fps: +(frames / (performance.now() - W.t0) * 1000).toFixed(0), at, leaps, down: +(y0 - minY).toFixed(1) }; }, y0)));
await browser.close();
