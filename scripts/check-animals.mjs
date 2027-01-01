// Do the animals move like animals? Puts every kind down in a wood, on a hillside, by a river and among
// walls, lets them go about, then runs at them (in the open two hunt, and once somebody only stands there and blows the whistle), and records each of them in every drawn frame: where it is,
// where its feet are drawn, what is solid around it. What counts as a fault, and why, stands in
// src/testing/animalFaults.ts (pure, tested in animalFaults.test.ts).
//   node scripts/check-animals.mjs <out dir> [url] [wood hill river yard hunt] [deer hare boar bird fish fox wolf rootling]
// Places and kinds in any order; none named = all of them. One place takes about 55 s.
// For every fault the worst moment is put back as it was and photographed; for one in time (a jump, a slide,
// a spin) several moments stand in one picture. The numbers are kept in <out>/animals-<places>.json.
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { ALLOWED, ENOUGH, FAULTS, LASTING, SAYS, eventsOf, judgedShare, verdictOf } from '../src/testing/animalFaults.ts';

const [out = 'output/animals', given = 'http://localhost:3000', ...rest] = process.argv.slice(2), url = given.replace(/\/$/, '');
const PLACES = { wood: 'forest', hill: 'valley', river: 'river', yard: 'yard', hunt: 'meadow' };
/** Two rounds, so that nobody hunts anybody while they are watched. */
const ROUNDS = [
  { deer: ['stag', 'doe', 'doe'], hare: ['hare', 'hare'], boar: ['boar', 'boar'], bird: ['bird', 'bird', 'bird', 'bird'], fish: ['fish', 'fish', 'fish', 'fish', 'fish'] },
  { fox: ['fox'], wolf: ['wolf', 'wolf', 'wolf'], rootling: ['rootling'] },
];
/** And two hunts, with nobody else about: who is hungry, whom it has seen, and how far off that one is (m). */
const HUNTS = [{ fox: ['fox'], hare: ['hare', 'hare'], hunt: 11 }, { wolf: ['wolf', 'wolf', 'wolf'], deer: ['stag', 'doe'], hunt: 24 }];
/** Then somebody stands quite still and blows the antler whistle, near deer, and near hares with a fox asleep 30 m from them: long enough to see who stares, and who cannot decide. */
const QUIET = { hare: ['hare', 'hare'], fox: ['fox'], deer: ['stag', 'doe', 'doe'], quiet: { hare: [16, 16], fox: [30, -12], deer: [-20, 32] }, lasts: 22 };
/** Two mothers with their young, that play and drink from them. */
const FAMILIES = { deer: ['doe', 'doe', 'fawn'], boar: ['boar', 'piglet', 'piglet', 'piglet'], calmFor: 24 };
/** Deer by themselves, one of them with its feet in the water: it shakes itself once it is out, not for as long as it stands there. */
const WADING = { deer: ['doe', 'doe', 'stag'], shallows: 'doe', lasts: 9 };
const KINDS = ROUNDS.flatMap((r) => Object.keys(r));
for (const r of rest) if (!PLACES[r] && !KINDS.includes(r)) { console.log(`no place and no animal is called ${r}`); process.exit(1); }
const places = rest.filter((r) => PLACES[r]).length ? rest.filter((r) => PLACES[r]) : Object.keys(PLACES);
const kinds = rest.filter((r) => KINDS.includes(r)).length ? rest.filter((r) => KINDS.includes(r)) : KINDS;
/** Seconds they are left alone, and seconds they are run at. */
const CALM = 4.5, CHASE = 7;

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', '--enable-unsafe-webgpu'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
let errors = 0;
page.on('pageerror', (e) => { errors++; console.log('page error:', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('error:', m.text().slice(0, 300)); } });

/** All that runs in the page: `window.__watch`. */
const inPage = () => {
  const t = window.__vcTest, dbg = window.__vcDebug, life = window.__wildlife, SEA = 4.5, CHUNK = 32;
  /** Of each body: how far chest and rump are from its middle, how wide and how high its ribs are (m). The outer third may brush past: only a real overlap counts. */
  const TRUNK = { deer: [0.5, 0.5, 0.1, 0.8], hare: [0.14, 0.1, 0.04, 0.14], boar: [0.45, 0.5, 0.12, 0.5], fox: [0.3, 0.25, 0.04, 0.3], wolf: [0.42, 0.4, 0.07, 0.55], rootling: [0.02, 0.02, 0.08, 0.45], bird: [0.03, 0.03, 0, 0.05] };
  /** The young wear their mother's body, smaller (`YOUNG` in wildlife/young.ts). */
  const SMALL = { fawn: 0.55, piglet: 0.45 };
  const LOOSE = new Set(['terrain', 'flora', 'something']);
  const trees = [];
  for (const k of window.__chunkDataManager.getLoadedKeys()) {
    const c = window.__chunkDataManager.getChunk(k), a = c?.treePositions;
    for (let i = 0; a && i + 4 < a.length; i += 5) trees.push({ x: a[i] + c.cx * CHUNK, z: a[i + 2] + c.cz * CHUNK, r: 0.12 * a[i + 4] });
  }
  /** The solid thing at a place (land aside), or ''. */
  const solidAt = (x, y, z) => { const w = dbg.near(x, y, z, 0, 1, 0, 0.001); return w && !LOOSE.has(w) ? w : ''; };
  const landUnder = (x, y, z) => {
    const g = dbg.rayDown(x, y + 1.2, z, 6);
    if (g !== null) return g;
    const up = dbg.groundRay([x, y, z], [0, 1, 0], 30); // under the land altogether?
    return up === null ? null : y + up;
  };
  const chunk = (v) => Math.floor(v / CHUNK);

  // --- the feet as they are drawn: the lowest point of each leg, moved by its bones ---
  const bodies = new Map();
  const bodyOf = (species) => {
    let b = bodies.get(species);
    if (b) return b;
    const mesh = window.__three.scene.getObjectByName(`creature-${species}`);
    if (!mesh) return null;
    const { position: p, aJoint: j, aWeight: w } = mesh.geometry.attributes, at = (a, i) => [a.getX(i), a.getY(i), a.getZ(i), a.itemSize > 3 ? a.getW(i) : 0];
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < p.count; i++) { low = Math.min(low, p.getY(i)); high = Math.max(high, p.getY(i)); }
    const paws = new Map();
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = at(p, i), leg = (x > 0 ? 1 : 0) + (z > 0 ? 2 : 0);
      if (y < low + (high - low) * 0.08 && (!paws.has(leg) || y < paws.get(leg).p[1])) paws.set(leg, { p: [x, y, z], j: at(j, i).map((v) => Math.round(v * 255)), w: at(w, i) });
    }
    const { uBones, uRows } = mesh.material.uniforms;
    b = { mesh, paws: [...paws].sort(([a], [b]) => a - b).map(([, paw]) => paw), // the hind ones first
      bones: uBones.value.image.data, row: uBones.value.image.data.length / uRows.value / 2 };
    bodies.set(species, b);
    return b;
  };
  /** Every drawn body of a species: its feet, and the height it was stood at. */
  const drawn = (species) => {
    const b = bodyOf(species), rows = [];
    if (!b?.mesh.visible) return rows;
    const one = b.mesh.geometry.attributes.aOne.array;
    for (let n = 0; n < b.mesh.geometry.instanceCount && one[n * 4 + 1] === 0; n++) {
      const at = n * b.row, feet = b.paws.map(({ p, j, w }) => {
        const v = [0, 0, 0];
        for (let k = 0; k < 4; k++) if (w[k]) for (let r = 0; r < 3; r++) { const o = at + j[k] * 12 + r * 4; v[r] += w[k] * (b.bones[o] * p[0] + b.bones[o + 1] * p[1] + b.bones[o + 2] * p[2] + b.bones[o + 3]); }
        return v;
      });
      if (feet.length) rows.push({ feet, y: one[n * 4 + 3], x: feet.reduce((s, f) => s + f[0], 0) / feet.length, z: feet.reduce((s, f) => s + f[2], 0) / feet.length });
    }
    return rows;
  };

  let cast = []; // { name, kind, agent, group }
  let last = 0;
  const bodyWas = new WeakMap(); // where each one's body was a moment ago: two that brush past one another must not be taken for each other
  const look = () => {
    const now = window.__three.clock.elapsedTime, dt = Math.min(0.05, now - last), me = t.player();
    last = now;
    // Which drawn body is whose: each is one animal's, or two that run side by side change bodies from frame to frame.
    const mine = new Map(), pairs = [], used = new Set();
    for (const species of new Set(cast.map((c) => c.agent.species))) for (const r of drawn(species)) for (const { agent: a } of cast) {
      if (a.species !== species) continue;
      const d = Math.hypot(r.x - a.x, r.z - a.z);
      if (d >= 0.8) continue;
      const [k, f] = r.feet.length === 4 ? [r.feet.slice(0, 2), r.feet.slice(2)] : [], way = f ? Math.atan2(f[0][0] + f[1][0] - k[0][0] - k[1][0], f[0][2] + f[1][2] - k[0][2] - k[1][2]) - a.yaw : 0;
      pairs.push({ a, r, cost: d + 0.15 * (1 - Math.cos(way)) + (bodyWas.has(a) ? Math.min(1, Math.hypot(r.x - bodyWas.get(a).x, r.y - bodyWas.get(a).y, r.z - bodyWas.get(a).z)) : 0) });
    }
    for (const { a, r } of pairs.sort((p, q) => p.cost - q.cost)) if (!mine.has(a) && !used.has(r)) { mine.set(a, r); used.add(r); bodyWas.set(a, r); }
    return cast.map(({ kind, agent: a, group: g }) => {
      const row = mine.get(a) ?? null;
      const state = kind === 'rootling' ? life.rootling().mode : a.acts ?? g.state; // (one that waits its turn, or has not noticed yet, goes nowhere)
      const free = kind === 'fish' || (kind === 'bird' && !(state === 'ground' && !a.spot?.high));
      const here = Math.abs(chunk(a.x) - chunk(me.x)) < 2 && Math.abs(chunk(a.z) - chunk(me.z)) < 2;
      const air = free ? null : kind === 'bird' ? (Math.abs(a.vy) > 0.2 ? 0.05 : 0) : a.air ?? 0;
      // The number beside the bones is where the grass begins to shade it: lower where the ground is bare (SWARD in creatureBody.ts). The body itself stands higher by that.
      const bare = 0.17 * (1 - window.__groundAtlas.grass(a.x, a.z)), y = row && row.y > -9000 ? row.y + bare : a.y;
      const ground = here ? landUnder(a.x, y - (air ?? 0), a.z) : null;
      const feet = here && row && !free ? row.feet.map(([x, fy, z]) => ({ x, y: fy, z, ground: landUnder(x, fy - (air ?? 0), z) })) : [];
      // What it is in: chest, middle and rump, left and right of the spine.
      let inside = here ? '' : '?';
      const body = TRUNK[kind]?.map((v) => v * (SMALL[a.species] ?? 1)), sin = Math.sin(a.yaw), cos = Math.cos(a.yaw);
      // A bird about to sit, or just off, touches the bough it sits on.
      const perched = kind === 'bird' && (a.sat || (a.spot && Math.hypot(a.spot.x - a.x, a.spot.y - a.y, a.spot.z - a.z) < 0.7) || (state === 'takeoff' && Math.hypot(a.vx, a.vy, a.vz) < 4));
      if (body && !perched && !(a.air < 0)) {
        const [front, back, wide, high] = body, rise = feet.length === 4 ? (Math.max(...feet.map((f) => f.y)) - Math.min(...feet.map((f) => f.y))) / 2 : 0;
        if (here) for (const along of [front, 0, -back]) for (const side of wide ? [-wide, wide] : [0]) if (!inside) inside = solidAt(a.x + sin * along + cos * side, y + high + rise * Math.sign(along) * 0.5, a.z + cos * along - sin * side);
        if (!inside || inside === '?') for (const tree of trees) { // where nothing is solid yet: through the heart of a trunk
          const k = Math.max(-back, Math.min(front, (tree.x - a.x) * sin + (tree.z - a.z) * cos));
          if (Math.hypot(a.x + sin * k - tree.x, a.z + cos * k - tree.z) < tree.r && (kind !== 'bird' || !free)) { inside = 'flora_tree'; break; }
        }
      }
      const goal = kind === 'rootling' ? (state === 'lead' ? Math.hypot(life.rootling().targetX - a.x, life.rootling().targetZ - a.z) : null)
        : kind === 'hare' ? (state === 'flee' ? 30 : null)
        : (kind === 'wolf' || kind === 'deer' || kind === 'boar') && state === 'walk' && a !== g.members[0] ? Math.hypot(g.members[0].x - a.x, g.members[0].z - a.z) // in file: some wait for others to pass
        : (state === 'flee' || state === 'walk' || (kind === 'wolf' && state === 'hunt')) && kind !== 'bird' ? Math.hypot(g.tx - a.x, g.tz - a.z) : null;
      return { t: now, dt, x: a.x, y, z: a.z, yaw: a.yaw, state, air, goal, inside, ground, depth: ground === null ? (kind === 'fish' ? 1 : -1) : SEA - ground, feet, v: Math.hypot(a.vx, a.vz), habit: a.habit?.what, habitFor: a.habit?.t };
    });
  };

  const slope = (x, z) => Math.hypot(t.groundAt(x + 3, z) - t.groundAt(x - 3, z), t.groundAt(x, z + 3) - t.groundAt(x, z - 3)) / 6;
  /** How steep the land is under an animal's own length. */
  const steep = (x, z) => { const h = (dx, dz) => dbg.rayDown(x + dx, 200, z + dz, 260) ?? 999; return Math.max(Math.abs(h(1, 0) - h(-1, 0)), Math.abs(h(0, 1) - h(0, -1))) / 2; };
  /** Where an animal can be put down: dry, clear of everything, no steeper than one would stand (31 degrees), as near to the wish as it goes. */
  const taken = [];
  const free = (x, z, wet) => {
    for (let r = 0; r < (wet ? 30 : 14); r += 0.7) for (let k = 0; k < 10; k++) {
      const px = x + Math.cos(k * 0.63 + r) * r, pz = z + Math.sin(k * 0.63 + r) * r, y = dbg.rayDown(px, 200, pz, 260);
      if (y === null || (wet ? y > SEA - 1.3 : y < SEA + 0.15) || taken.some((q) => Math.hypot(q.x - px, q.z - pz) < (wet ? 0.7 : 1.5)) || (!wet && steep(px, pz) > 0.6)) continue;
      if (!wet && (trees.some((q) => Math.hypot(q.x - px, q.z - pz) < 1.3) || [0.2, 0.6, 1].some((h) => [0, 0.8, -0.8].some((d) => solidAt(px + d, y + h, pz) || solidAt(px, y + h, pz + d))))) continue;
      taken.push({ x: px, z: pz });
      return { x: px, z: pz, y };
    }
    return null;
  };

  /** Ankle-deep water where the bank is flattest, and a side to come from that is far enough from it to feed in peace and near enough for the land there to be solid. */
  const shallow = () => {
    const found = [];
    for (let r = 2; r < 40; r += 0.3) for (let k = 0; k < 48; k++) { // (a band half a metre wide along the bank)
      const x = middle.x + Math.cos(k * 0.131 + r) * r, z = middle.z + Math.sin(k * 0.131 + r) * r, y = dbg.rayDown(x, 200, z, 260);
      if (y !== null && y < SEA - 0.1 && y > SEA - 0.27 && !solidAt(x, y + 0.6, z)) found.push({ x, z, y, steep: steep(x, z) });
    }
    for (const at of found.filter((f) => f.steep < 0.95).sort((a, b) => a.steep - b.steep)) for (let k = 0; k < 24; k++) {
      const way = from + k * 0.262, x = middle.x + Math.sin(way) * 26, z = middle.z + Math.cos(way) * 26;
      if (Math.abs(Math.hypot(at.x - x, at.z - z) - 32) < 2 && t.groundAt(x, z) > SEA + 0.3) { taken.push(at); from = way; return at; }
    }
    return null;
  };

  let from = 0, middle = null;
  window.__watch = {
    /** The middle of the place, and the side the runner comes from. */
    async choose(place) {
      t.fly(true);
      const p = t.player();
      let c = { x: p.x, z: p.z };
      if (place === 'hill') { // a slope of 17 to 33 degrees all round: steep, and still one that deer live on; the cliffs beside it are for going round
        let best = -1;
        for (let dx = -60; dx <= 60; dx += 6) for (let dz = -60; dz <= 60; dz += 6) {
          let n = 0;
          for (let k = 0; k < 16; k++) { const s = slope(p.x + dx + Math.cos(k * 2.4) * k * 0.8, p.z + dz + Math.sin(k * 2.4) * k * 0.8); if (s > 0.3 && s < 0.65) n++; }
          if (n > best) { best = n; c = { x: p.x + dx, z: p.z + dz }; }
        }
      }
      if (place === 'yard') c = { x: window.__yard.x, z: window.__yard.z };
      // On a slope from below, by a river from the land: up the hill and into the water are the ways that go wrong.
      const gx = t.groundAt(c.x + 5, c.z) - t.groundAt(c.x - 5, c.z), gz = t.groundAt(c.x, c.z + 5) - t.groundAt(c.x, c.z - 5);
      from = place === 'river' ? Math.atan2(gx, gz) : Math.atan2(-gx, -gz);
      middle = c;
      await t.goto(c.x, c.z);
      return { slope: +slope(c.x, c.z).toFixed(2), trees: trees.filter((q) => Math.hypot(q.x - c.x, q.z - c.z) < 25).length };
    },
    /** Put them down in a ring, leave them be, run at them: every sample of every one. */
    async play({ hunt, quiet, lasts, calmFor, shallows, ...round }, calm, chase) {
      taken.length = 0;
      if (lasts) { calm = lasts; chase = 0; }
      if (calmFor) calm = calmFor;
      let wading = shallows ? shallow() : null, waits = wading;
      const start = quiet ? { ...middle } : { x: middle.x + Math.sin(from) * 26, z: middle.z + Math.cos(from) * 26 }, at = (p) => t.teleport(p.x, Math.max(SEA, t.groundAt(p.x, p.z)) + 1.2, p.z);
      const groups = Object.entries(round), list = [];
      groups.forEach(([kind, who], i) => {
        const way = from + 1.2 + (i / groups.length) * Math.PI * 2, out = hunt ? hunt * i : 8;
        const [cx, cz] = wading ? [wading.x, wading.z] : quiet ? [middle.x + quiet[kind][0], middle.z + quiet[kind][1]] : [middle.x + Math.sin(hunt ? from + 1.57 : way) * out, middle.z + Math.cos(hunt ? from + 1.57 : way) * out];
        for (const species of who) {
          const p = (shallows === species && waits) || free(cx, cz, kind === 'fish');
          if (p === waits) waits = null;
          if (p) list.push({ kind, x: p.x, z: p.z, yaw: way + 1.3 + list.length, pose: { species, seed: (list.length * 0.37 + 0.2) % 1, t: 0.5 + list.length * 0.3, y: kind === 'fish' ? SEA - 0.8 : p.y } });
        }
      });
      life.hold(list);
      // One group of each kind.
      const all = life.groups;
      for (let i = 0; i < all.length; i++) while (all[i + 1]?.kind === all[i].kind) all[i].members.push(...all.splice(i + 1, 1)[0].members);
      for (const g of all) { g.hunger = 0; g.leave = 60; }
      const hungry = hunt ? all[0] : null;
      life.unseen(!!hunt); // (upwind of them, they would smell whoever watches, and leave)
      const r = life.rootling();
      if (r.active) Object.assign(r, { targetX: middle.x - Math.sin(from) * 70, targetZ: middle.z - Math.cos(from) * 70 });
      for (const g of all) for (const m of g.members) if (m.species === 'fawn' || m.species === 'piglet') Object.assign(m, { mother: g.members[0], playful: 1, hungry: 11 });
      cast = all.flatMap((g) => g.members.map((agent, i) => ({ name: `${g.kind} ${i + 1}`, kind: g.kind, agent, group: g })));
      if (r.active) cast.push({ name: 'rootling', kind: 'rootling', agent: r.agent, group: null });
      at(start); t.lookAt(middle.x, t.groundAt(middle.x, middle.z), middle.z);
      await t.frames(20);
      life.release();
      // The one in the water stays there with its head down, and the others by it: nothing calls them out before they are run at.
      if (wading) for (const g of all) if (g.kind === 'deer') { g.state = 'graze'; g.timer = calm; g.members.sort((a, b) => Math.hypot(a.x - wading.x, a.z - wading.z) - Math.hypot(b.x - wading.x, b.z - wading.z)); g.members[0].holds = calm; }
      if (quiet) { const fox = all.find((g) => g.kind === 'fox'); if (fox) Object.assign(fox, { state: 'lie', timer: 99, fed: 0 }); }
      if (hungry) Object.assign(hungry, { hunger: 1, leave: 0, state: 'stalk', timer: 45 });
      look();
      const tracks = cast.map(({ name, kind, agent }) => ({ name, kind, species: agent.species, seed: agent.seed, samples: [] }));
      const began = last, me = { ...start };
      let after = middle, chosen = 0;
      let blown = !quiet;
      while (last - began < calm + chase) {
        const was = last;
        if (!blown && last - began > 1) { blown = true; window.dispatchEvent(new CustomEvent('vc-audio-whistle')); }
        await t.frames(1);
        look().forEach((s, i) => tracks[i].samples.push(s));
        if (hungry) { // along beside them, near enough for the land there to be solid, too far to matter to them
          const c = cast.map((q) => q.agent), x = c.reduce((n, a) => n + a.x, 0) / c.length, z = c.reduce((n, a) => n + a.z, 0) / c.length, d = Math.hypot(x - me.x, z - me.z), go = Math.min(12 * Math.min(0.05, last - was), Math.max(0, d - 25)) / d;
          me.x += (x - me.x) * go; me.z += (z - me.z) * go;
          at(me); t.lookAt(x, t.groundAt(x, z) + 0.6, z);
          continue;
        }
        if (last - began < calm) continue;
        // Through the middle, then after whoever is nearest, somebody else every two seconds.
        if (Math.hypot(after.x - me.x, after.z - me.z) < 2 || last - chosen > 2) {
          if (after !== middle || Math.hypot(middle.x - me.x, middle.z - me.z) < 2) {
            const others = cast.filter((c) => c.agent !== after && c.kind !== 'bird').map((c) => c.agent).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z));
            after = others[0] ?? middle;
          }
          chosen = last;
        }
        const d = Math.hypot(after.x - me.x, after.z - me.z), step = 7.5 * Math.min(0.05, last - was);
        if (d > 0.5) { me.x += ((after.x - me.x) / d) * step; me.z += ((after.z - me.z) / d) * step; }
        at(me); t.lookAt(after.x, t.groundAt(after.x, after.z) + 0.6, after.z);
      }
      return { tracks, waded: tracks.some((q) => q.kind === 'deer' && q.samples.filter((s) => s.t - began < calm && s.depth > 0.05).reduce((n, s) => n + s.dt, 0) > 2), came: quiet ? cast.filter((c) => c.kind === 'deer').map((c) => Math.hypot(c.agent.x - me.x, c.agent.z - me.z)) : null };
    },
    /** Put the worst moment back, or several of them side by side, and stand where it can be seen. */
    async show(kind, species, seed, moments) {
      const tall = { deer: 1.1, wolf: 0.8, boar: 0.6, rootling: 0.6 }[kind] ?? 0.35, mid = moments[moments.length >> 1], swims = mid.air === null || kind === 'fish';
      const wide = Math.max(...moments.map((p) => Math.hypot(p.x - mid.x, p.z - mid.z)));
      t.teleport(mid.x, mid.y + 3, mid.z); // the land there is solid only near the player
      await t.wait(500);
      const lift = window.__three.camera.position.y - t.player().y;
      life.hold(moments.map((p) => ({ kind, x: p.x, z: p.z, yaw: p.yaw, state: p.state, pose: { species, seed, y: p.y, amp: 0.5, air: p.air || undefined, ...(kind === 'bird' && swims ? { spot: { x: p.x, y: p.y, z: p.z, high: true }, sat: p.state === 'ground' } : {}) } })));
      const agents = kind === 'rootling' ? [life.rootling().agent] : life.groups.flatMap((g) => g.members);
      let going = true;
      const pin = async () => { while (going) { agents.forEach((a, i) => { const p = moments[i]; a.x = p.x; a.z = p.z; a.vx = Math.sin(p.yaw) * p.v; a.vz = Math.cos(p.yaw) * p.v; if (swims) a.y = p.y; }); await t.frames(1); } };
      const pinned = pin();
      window.__letGo = async () => { going = false; await pinned; };
      // From where nothing stands in between, a little above it, from its side if that can be.
      const fish = kind === 'fish', far = 1.2 + tall * 2.4 + wide * 1.3, y = mid.y + (fish ? 0 : tall * 0.6);
      let eye = null, most = -1;
      for (let k = 0; k < 16; k++) {
        const way = mid.yaw + Math.PI / 2 + (k / 16) * Math.PI * 2, ex = mid.x + Math.sin(way) * far, ez = mid.z + Math.cos(way) * far, ey = fish ? Math.max(y + 0.1, t.groundAt(ex, ez) + 0.3) : Math.max(y + 0.5, t.groundAt(ex, ez) + 1.75); // the body hangs below the eye
        const l = Math.hypot(ex - mid.x, ey - y, ez - mid.z);
        const back = dbg.near(ex, ey, ez, (mid.x - ex) / l, (y - ey) / l, (mid.z - ez) / l, l - 0.7), worth = (back === null ? 2 : 0) + Math.abs(Math.cos(way - mid.yaw - Math.PI / 2));
        if (worth > most) { most = worth; eye = [ex, ey, ez]; }
      }
      t.teleport(eye[0], eye[1] - lift, eye[2]);
      await t.wait(400);
      t.lookAt(mid.x, y, mid.z);
      await t.wait(700);
    },
  };
};

/** One kind: ok or what is wrong with it. */
const line = (v) => {
  const bad = Object.entries(v.faults).filter(([, f]) => !f.ok);
  console.log(`${bad.length ? 'FAIL' : 'ok  '} ${v.kind.padEnd(9)} ${bad.map(([name, f]) => `${name} ${f.times}x ${(f.share * 100).toFixed(1)}%`).join(', ') || 'moves well'}`);
};

const all = [], best = {}, took = [];
let unseen = 0;
for (const place of places) {
  const began = Date.now();
  await page.goto(`${url}/?test=${PLACES[place]}&time=11&hud=hidden`);
  await page.waitForFunction('!!window.__vcTest', null, { timeout: 120000 });
  const ready = await page.evaluate('window.__vcTest.ready()');
  if (!ready.ok) { console.log(`FAIL ${place}: ${ready.failed}`); errors++; continue; }
  await page.evaluate(inPage);
  const where = await page.evaluate((p) => window.__watch.choose(p), place), here = [];
  const wanted = new Set();
  let waded = false, came = null;
  for (const round of place === 'hunt' ? [...HUNTS, QUIET] : place === 'river' ? [...ROUNDS, FAMILIES, WADING] : [...ROUNDS, FAMILIES]) {
    const cast = Object.fromEntries(Object.entries(round).filter(([k]) => ['hunt', 'quiet', 'lasts', 'calmFor', 'shallows'].includes(k) || kinds.includes(k) && (k !== 'fish' || place === 'river')));
    const who = Object.keys(cast).filter((k) => KINDS.includes(k));
    if (!who.length || (cast.hunt && who.length < 2)) continue;
    who.forEach((k) => wanted.add(k));
    const played = await page.evaluate(([c, a, b]) => window.__watch.play(c, a, b), [cast, CALM, CHASE]);
    here.push(...played.tracks); waded ||= played.waded; came ??= played.came;
  }
  const frames = here.length ? here[0].samples.length / (CALM + CHASE) : 0;
  console.log(`\n${place}: ${where.trees} trees within 25 m, slope ${where.slope}, ${here.length} animals, ${frames.toFixed(0)} frames a second`);
  for (const kind of kinds) if (here.some((t) => t.kind === kind)) line(verdictOf(kind, here));
  // Nobody seen is no good news.
  for (const kind of wanted) {
    const mine = here.filter((t) => t.kind === kind), share = judgedShare(mine);
    if (!mine.length) { unseen++; console.log(`FAIL ${kind.padEnd(9)} there was no place for it in ${place}`); }
    else if (share < ENOUGH) { unseen++; console.log(`FAIL ${kind.padEnd(9)} its feet were judged only ${(share * 100).toFixed(0)}% of the time in ${place}`); }
  }
  if (place === 'hunt') for (const [kind, prey] of [['fox', 'hare'], ['wolf', 'deer']]) if (wanted.has(kind)) {
    const ran = here.some((t) => t.kind === kind && t.samples.some((q) => q.state === 'hunt')), fled = here.some((t) => t.kind === prey && t.samples.some((q) => q.state === 'flee'));
    console.log(`${ran && fled ? 'ok  ' : 'FAIL'} ${kind} ${ran ? 'runs after' : 'does not run after'} the ${prey}, which ${fled ? 'flees' : 'stays'}`);
    if (!ran || !fled) unseen++;
  }
  if (place === 'river' && wanted.has('deer')) { console.log(waded ? 'ok   one of the deer stood in the shallows' : 'FAIL there were no shallows for a deer to stand in'); if (!waded) unseen++; }
  if (came?.length) { const near = Math.min(...came); console.log(`${near < 28 ? 'ok  ' : 'FAIL'} whistled for, the deer ${near < 28 ? 'came' : 'did not come'} (${came.map((d) => d.toFixed(0)).join(', ')} m)`); if (near >= 28) unseen++; }
  // The worst moment of every fault, unless an earlier place had a worse one.
  const worst = {};
  // A hare or a bird that is altogether inside something makes no picture: there a larger one goes first.
  for (const track of here) for (const e of eventsOf(track).map((e) => e.fault === 'solid' && ['hare', 'bird'].includes(track.kind) ? { ...e, worst: e.worst / 100 } : e)) if (e.worst > (worst[e.fault]?.e.worst ?? 0)) worst[e.fault] = { e, track };
  for (const [fault, { e, track }] of Object.entries(worst)) {
    if (best[fault] && best[fault].worst * 1.5 > e.worst) continue;
    const s = track.samples, copies = { fox: 2, wolf: 5, rootling: 1 }[track.kind] ?? 5;
    const spots = ['jump', 'jolt', 'snap'].includes(fault) ? [e.at - 1, e.at, e.at + 1].slice(0, copies)
      : ['slides', 'stuck', 'spin', 'shakes', 'skates', 'dithers', 'fidgets'].includes(fault) ? Array.from({ length: copies }, (_, i) => Math.round(e.from + ((e.to - e.from) * i) / Math.max(1, copies - 1))) : [e.at];
    const file = `${out}/${fault}.png`;
    await page.evaluate(([k, sp, seed, m]) => window.__watch.show(k, sp, seed, m), [track.kind, track.species, track.seed, [...new Set(spots)].filter((i) => s[i]).map((i) => s[i])]);
    await page.screenshot({ path: file });
    await page.evaluate('window.__letGo()');
    best[fault] = { worst: e.worst, file, who: `${track.name}, ${place}, ${s[e.at].state}` };
  }
  await page.evaluate('window.__wildlife.hold([])');
  all.push(...here.map((t) => ({ ...t, place })));
  took.push(`${place} ${((Date.now() - began) / 1000).toFixed(0)} s`);
}
await browser.close();

console.log(`\nall together, in ${places.join(', ')}  (times it happened, share of the time watched, worst against the limit)`);
const table = [];
let failed = 0;
for (const kind of kinds) {
  const v = verdictOf(kind, all);
  if (!v.watched) { console.log(`     ${kind}: not here`); continue; }
  table.push(v);
  const faults = FAULTS.filter((f) => v.faults[f]), bad = faults.some((f) => !v.faults[f].ok);
  if (bad) failed++;
  console.log(`${bad ? 'FAIL' : 'ok  '} ${kind} (${v.watched.toFixed(0)} s watched, ${v.judged.toFixed(0)} s of them near enough for its feet)`);
  for (const f of faults) { const { times, share, worst, ok } = v.faults[f]; console.log(`     ${ok ? 'ok  ' : 'FAIL'} ${SAYS[f]}: ${times}x, ${(share * 100).toFixed(1)}%${ALLOWED[f] ? ` (${ALLOWED[f] * 100}% allowed)` : ''}, ${LASTING.has(f) ? `the longest ${worst.toFixed(1)} s` : `worst ${worst.toFixed(1)}x the limit`}`); }
}
if (Object.keys(best).length) console.log('\npictures of the worst:');
for (const [fault, b] of Object.entries(best)) console.log(`  ${b.file}  ${SAYS[fault]} (${b.who})`);
writeFileSync(`${out}/animals-${places.join('-')}.json`, JSON.stringify({ places, table, best }, null, 1));
if (process.env.RAW) writeFileSync(`${out}/raw.json`, JSON.stringify(all));
console.log(`\n${took.join(', ')}. ${failed} kinds failed, ${unseen} not seen well enough, ${errors} errors`);
process.exit(failed || errors || unseen ? 1 : 0);
