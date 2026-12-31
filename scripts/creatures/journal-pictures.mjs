#!/usr/bin/env node
/**
 * Photographs the game's own animals, flowers, old places and finds for the field notes:
 * src/assets/journal/<page>.webp. Run again when one changes its looks
 * (needs `npm run dev`).
 *
 *   node scripts/creatures/journal-pictures.mjs [--url http://localhost:3000] [page ...]
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const args = process.argv.slice(2);
const at = args.indexOf('--url');
const url = at >= 0 ? args.splice(at, 2)[1] : 'http://localhost:3000';
/** Who stands there, how, and how many metres the picture is wide; `up` is the middle of the picture above its feet. */
const ANIMALS = {
  deer: { who: 'stag', ahead: 6, turn: 2.0, wide: 3.0, up: 1.05 },
  hare: { who: 'hare', ahead: 3, turn: 2.1, wide: 1.0, up: 0.3 },
  boar: { who: 'boar', ahead: 5, turn: 2.0, wide: 1.7, up: 0.45 },
  fox: { who: 'fox', ahead: 4, turn: 2.0, wide: 1.45, up: 0.32 },
  wolf: { who: 'wolf', ahead: 5, turn: 2.0, wide: 2.1, up: 0.58 },
  bird: { who: 'bird', ahead: 2.5, turn: 2.1, wide: 0.34, up: 0.07, state: 'ground' },
  owl: { who: 'owl', ahead: 2.5, turn: 2.6, wide: 0.62, up: 0.24, state: 'ground', pose: { sat: true } },
  butterfly: { who: 'butterfly', ahead: 2, turn: 2.6, wide: 0.2, up: 0.02, lift: 0.75, state: 'fly', pose: { sat: true } },
  rootling: { who: 'rootling', ahead: 4, turn: 2.8, wide: 1.4, up: 0.45, state: 'wait' },
};
const FLOWERS = ['daisy', 'buttercup', 'poppy', 'cornflower', 'knapweed', 'bluebell', 'anemone', 'fern', 'brittlebush', 'needlegrass', 'bramble', 'sedge', 'fanpalm', 'laurel'];
/** Taken whole, not by their heads: metres across. */
/** What lives in the water, taken there: how wide the picture is (metres). */
const WET = { fish: 0.7, pike: 1.3, ribbonweed: 2.6 };
/** In the river, from its side. */
const STREAM = { trout: 0.72 };
const WHOLE = { fern: 1.1, brittlebush: 1.15, needlegrass: 0.75, bramble: 1.5, sedge: 1.1, fanpalm: 2.0, laurel: 2.2 };
/** The finds, and how many metres of ground the picture shows. */
const FINDS = { flute: 0.36, comb: 0.32, amber: 0.22, whorl: 0.22, arrowhead: 0.22 };
/** What lives in the caves, and how wide the picture is. */
const DARK = { bat: 0.5, glowworm: 0.5 };
const wanted = args.length ? args : [...Object.keys(ANIMALS), ...Object.keys(DARK), ...Object.keys(WET), ...Object.keys(STREAM), ...FLOWERS, 'stones', 'heart', 'frog', ...Object.keys(FINDS)];
const out = new URL('../../src/assets/journal/', import.meta.url).pathname;
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 720, height: 720 } });
page.on('pageerror', (e) => console.error(String(e)));

/** Kept until the end: the dev server reloads the page when a picture changes. */
const taken = new Map();

const open = async (scene, more = '') => {
  await page.goto(`${url}/?test=${scene}${more}`);
  await page.waitForFunction('!!window.__vcTest');
  await page.evaluate('window.__vcTest.ready().then(() => 1)');
  await page.addStyleTag({ content: 'body *:not(:has(canvas)):not(canvas) { visibility: hidden !important; }' });
};
/** Look at a place through a long lens, `wide` metres across, and take the picture. */
const shoot = async (name, spot, wide) => {
  await page.evaluate(({ spot, wide }) => {
    const { camera } = window.__three, e = camera.matrixWorld.elements;
    const dx = spot.x - e[12], dy = spot.y - e[13], dz = spot.z - e[14], flat = Math.hypot(dx, dz);
    window.__vcDebug.look(Math.atan2(-dx, -dz), Math.atan2(dy, flat));
    camera.fov = (2 * Math.atan(wide / 2 / Math.hypot(flat, dy)) * 180) / Math.PI;
    camera.updateProjectionMatrix();
  }, { spot, wide });
  await page.waitForTimeout(1800);
  const png = (await page.screenshot()).toString('base64');
  const webp = await page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = new OffscreenCanvas(400, 400), g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, 400, 400);
    const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: 0.8 })).arrayBuffer());
    let s = '';
    for (const x of b) s += String.fromCharCode(x);
    return btoa(s);
  }, png);
  taken.set(name, Buffer.from(webp, 'base64'));
  console.log(name);
};

if (wanted.includes('stones')) {
  await open('stones', '&time=9');
  const spot = await page.evaluate(async () => {
    const t = window.__vcTest, p = t.player(), r = window.__stoneRings.found().sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    const s = [...r.stones].sort((a, b) => b.tall - a.tall)[0];
    await t.goto(s.x + 3, s.z + 9);
    return { x: s.x, y: s.y + s.tall * 0.46, z: s.z };
  });
  await shoot('stones', spot, 5.8);
}

if (wanted.includes('heart')) {
  await open('heart', '&time=9');
  await page.waitForFunction('!!window.__heart');
  await shoot('heart', await page.evaluate(() => { const { x, y, z } = window.__heart.at; return { x, y: y + 11.5, z }; }), 37);
}

const finds = wanted.filter((n) => FINDS[n]);
if (finds.length) {
  await open('stones', '&time=9.5');
  await page.waitForFunction(() => window.__finds.lying().length > 0);
  // Where one lies, the grass is short. Each of them in turn is laid there, and what lies there is put away.
  const spot = await page.evaluate(async () => {
    const t = window.__vcTest, p = window.__finds.lying()[0].at.position.clone();
    await t.goto(p.x + 0.55, p.z + 0.75);
    return { x: p.x, y: p.y, z: p.z };
  });
  for (const name of finds) {
    await page.evaluate(({ spot, name }) => window.__finds.show(spot, name), { spot, name });
    await shoot(name, spot, FINDS[name]);
  }
}

const animals = wanted.filter((n) => ANIMALS[n]);
if (animals.length) await open('animals', '&time=10');
for (const name of animals) {
  const { wide, up, lift, ...cast } = ANIMALS[name];
  const spot = await page.evaluate(async ({ cast, lift }) => {
    window.__animals([cast]);
    await window.__vcTest.wait(400);
    const a = window.__wildlife.groups[0]?.members[0] ?? window.__wildlife.rootling().agent;
    if (lift) a.y += lift;
    return { x: a.x, y: a.y, z: a.z };
  }, { cast, lift });
  await shoot(name, { ...spot, y: spot.y + up }, wide);
}

const flowers = wanted.filter((n) => FLOWERS.includes(n));
for (const scene of flowers.length ? ['meadow', 'forest', 'desert', 'brook'] : []) {
  const left = flowers.filter((n) => !taken.has(n));
  if (!left.length) break;
  await open(scene, '&time=10');
  for (const name of left) {
    // Go and stand by the best of its kind within the ground known here.
    const f = await page.evaluate(async (kind) => {
      const t = window.__vcTest, p = t.player(), all = window.__flowers.meadow.near(p.x, p.z, 90).filter((o) => o.kind === kind && o.age > 0.95);
      if (!all.length) return null;
      const crowd = (o) => all.filter((q) => Math.hypot(q.x - o.x, q.z - o.z) < 0.5).length;
      const best = kind === 'brittlebush' || kind === 'bramble' ? all.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0] : all.sort((a, b) => crowd(b) - crowd(a))[0]; // a bush alone is enough, on the sand
      await t.goto(best.x + 0.9, best.z + 0.9);
      await t.wait(1500);
      return { x: best.x, y: best.y, z: best.z, tall: best.tall };
    }, name);
    if (!f) { console.log(`${name}: none in ${scene}`); continue; }
    await shoot(name, { ...f, y: f.y + f.tall * (WHOLE[name] ? 0.5 : 0.85) }, WHOLE[name] ?? 0.34);
  }
}
const wet = wanted.filter((n) => WET[n]);
if (wet.length) await open('pike', '&time=11');
for (const name of wet) {
  const spot = await page.evaluate(async (name) => {
    const t = window.__vcTest;
    if (name !== 'ribbonweed') {
      window.__pike(name === 'fish' ? 6 : 2.2, name === 'fish' ? 1.4 : 9);
      await t.wait(600);
      const { x, y, z } = window.__wildlife.groups.find((g) => g.kind === name).members[0];
      return { x, y, z };
    }
    // Beside the thickest of it, the current running across the picture.
    const p = t.player(), all = window.__flowers.meadow.near(p.x, p.z, 60).filter((f) => f.kind === name);
    const crowd = (o) => all.filter((q) => Math.hypot(q.x - o.x, q.z - o.z) < 1).length, best = all.sort((a, b) => crowd(b) - crowd(a))[0], a = best.drawn.way;
    t.teleport(best.x + Math.sin(a) * 2.2, best.y + 0.3, best.z + Math.cos(a) * 2.2);
    await t.wait(2500);
    return { x: best.x + Math.cos(a) * 0.4, y: best.y + best.tall * 0.4, z: best.z - Math.sin(a) * 0.4 };
  }, name);
  await shoot(name, spot, WET[name]);
}
if (wanted.includes('frog')) {
  await open('pebbles', '&time=9.5');
  await page.waitForFunction('!!window.__frogs');
  await shoot('frog', await page.evaluate(async () => {
    const t = window.__vcTest, p = t.player(), a = (t.camera().yawDeg * Math.PI) / 180;
    window.__frogs.hold = true;
    const f = window.__frogs.put(p.x - Math.sin(a) * 0.9, p.z - Math.cos(a) * 0.9, a + 0.95);
    f.own = 0.3; window.__wildlife.unseen(true);
    await t.wait(1500);
    return { x: f.x, y: f.y + 0.026, z: f.z };
  }), 0.17);
}
if (wanted.includes('demoiselle')) {
  await open('demoiselles', '&time=10.5');
  await shoot('demoiselle', await page.evaluate(async () => {
    const t = window.__vcTest, d = window.__demoiselles;
    d.hold = true; window.__wildlife.unseen(true);
    const f = await window.__demoiselleHere(0.8);
    f.yaw = (t.camera().yawDeg * Math.PI) / 180 + 1.25; d.all.splice(1);
    await t.wait(1500);
    return { x: f.x, y: f.y + 0.022, z: f.z };
  }), 0.16);
}
if (wanted.includes('trout')) {
  await open('trout', '&time=11');
  await shoot('trout', await page.evaluate(async () => {
    const t = window.__vcTest, a = window.__trout()[0];
    window.__wildlife.unseen(true); t.fly(true);
    t.teleport(a.x + Math.cos(a.yaw) * 0.95, a.y - 1.45, a.z - Math.sin(a.yaw) * 0.95);
    for (const g of window.__wildlife.groups) for (const m of g.members) m.wait = m.t = 99; // neither a rise nor a bite just now
    await t.wait(2500);
    const b = window.__trout()[0];
    return { x: b.x, y: b.y, z: b.z };
  }), STREAM.trout);
}
const dark = wanted.filter((n) => DARK[n]);
if (dark.length) await open('bats');
for (const name of dark) {
  const spot = await page.evaluate(async (name) => {
    const t = window.__vcTest, land = window.__terrainRuntime, all = [...window.__caves.known.values()];
    // The thickest crowd with room before it to stand in and look a little upward.
    const things = name === 'bat'
      ? all.flatMap((k) => k.colony?.bats ?? []).map((b) => ({ x: b.perch.x, y: b.perch.y - 0.07, z: b.perch.z }))
      : all.flatMap(({ growth: g }) => { const o = []; for (let i = 0; i < (g?.worms.length ?? 0); i += 11) o.push({ x: g.worms[i], y: g.worms[i + 1] - 0.12, z: g.worms[i + 2] }); return o; });
    const crowd = (o) => things.filter((q) => Math.hypot(q.x - o.x, q.y - o.y, q.z - o.z) < 0.25).length;
    t.fly(true);
    for (const o of things.map((o) => ({ ...o, n: crowd(o) })).sort((a, b) => b.n - a.n).slice(0, 60)) for (let k = 0; k < 16; k++) for (const down of [0.25, 0.5]) {
      const a = k * 0.3927, e = { x: o.x + Math.cos(a) * 1.9, y: o.y - down, z: o.z + Math.sin(a) * 1.9 };
      let clear = true;
      for (let s = 0; s <= 0.94 && clear; s += 0.06) clear = land.isSolidAtWorld(e.x + (o.x - e.x) * s, e.y + (o.y - e.y) * s, e.z + (o.z - e.z) * s) === false;
      for (const [x, y, z] of [[0.4, 0, 0], [-0.4, 0, 0], [0, 0, 0.4], [0, 0, -0.4], [0, -1.5, 0]]) if (land.isSolidAtWorld(e.x + x, e.y + y, e.z + z) !== false) clear = false;
      if (!clear) continue;
      t.teleport(e.x, e.y - 0.7, e.z);
      await t.wait(2500);
      return o;
    }
    return null;
  }, name);
  if (spot) await shoot(name, spot, DARK[name]);
  else console.log(`${name}: no room to stand`);
}
await browser.close();
for (const [name, picture] of taken) fs.writeFileSync(`${out}${name}.webp`, picture);
