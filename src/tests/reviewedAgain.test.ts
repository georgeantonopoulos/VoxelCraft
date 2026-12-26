import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/state/WorldDB', () => ({ saveChunkModificationsBulk: async () => {}, getChunkModifications: async () => [] }));
import { WATER_LEVEL } from '@/constants';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { answerCall } from '@features/creatures/wildlife/called';
import { gapTo, move, MOVERS, type Solid } from '@features/creatures/wildlife/going';
import { threatTo, updateFox } from '@features/creatures/wildlife/hunting';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { depthOver, forget, keepUp, leanOf } from '@features/creatures/wildlife/inTheWay';
import { eventsOf, type Track } from '@/testing/animalFaults';
import { makeAgent, updateBirds, updateBoars, updateDeer, updateHares, type Agent, type Group, type GroupKind, type PlayerInfo, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { lookUp } from '@features/creatures/wildlife/ways';
import { mulberry32 } from './random';

/** What the second independent reader found by letting the rules run, held down one by one. */

const DT = 1 / 60;
const land = (more: Partial<WildlifeWorld> = {}): WildlifeWorld => ({ groundAt: () => 10, waterAt: () => null, habitat: () => 1, food: () => 1, conditions: { daylight: 1, rain: 0 }, ...more });
const group = (kind: GroupKind, at: [number, number][], rand: () => number, more: Partial<Group> = {}): Group => ({ kind, state: 'graze', timer: 20, tx: 0, ty: 0, tz: 0, fed: 0, members: at.map(([x, z]) => makeAgent(x, 10, z, 0, rand)), ...more });
const away = (a: Agent, p: { x: number; z: number }) => Math.hypot(a.x - p.x, a.z - p.z);

it('1: whistled deer come, all of them, look long, and do not dither between coming and looking', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const rand = mulberry32(seed), world = land(), g = group('deer', [[45, 0], [46, 2], [47, -2]], rand, { needs: { thirst: 0, aim: 'eat' } }), p: PlayerInfo = { x: 0, y: 10, z: 0, speed: 0 };
    answerCall([g], p, 1, 0, rand);
    let was = g.state, changes = 0, looks = 0;
    for (let t = 0; t < 75; t += DT) {
      updateDeer(g, DT, p, world, rand);
      if (g.state !== was) { changes++; was = g.state; }
      if (g.state === 'alert' && g.members.every((a) => away(a, p) < 30)) looks += DT;
    }
    expect(changes, `seed ${seed}`).toBeLessThan(10);
    expect(looks, `seed ${seed}`).toBeGreaterThan(6);
  }
});

describe('2: a hare and a fox', () => {
  it('one that only lies there is looked at now and then, not for good', () => {
    const rand = mulberry32(7), world = land(), h = group('hare', [[0, 0]], rand), f = group('fox', [[30, 0]], rand, { state: 'lie' }), p: PlayerInfo = { x: 0, y: 10, z: 200, speed: 0 };
    let stood = 0, spell = 0, longest = 0;
    for (let t = 0; t < 600; t += DT) { updateHares(h, DT, threatTo(h, [f], p), world, rand); if (h.state === 'stand') { stood += DT; spell += DT; longest = Math.max(longest, spell); } else spell = 0; }
    expect(stood).toBeGreaterThan(3);
    expect(stood).toBeLessThan(120);
    expect(longest).toBeLessThan(10);
  });
  it('one that creeps about for minutes, never near, is not stood before for minutes', () => {
    const rand = mulberry32(5), h = group('hare', [[0, 0]], rand), world = land(), a = h.members[0];
    let long = 0, longest = 0, stood = 0;
    for (let t = 0; t < 120; t += 1 / 30) {
      updateHares(h, 1 / 30, { x: a.x + 27, y: 10, z: a.z, speed: 0.8, beast: true, hunts: true }, world, rand);
      if (h.state === 'stand') { long += 1 / 30; stood++; } else long = 0;
      longest = Math.max(longest, long);
    }
    expect(stood).toBeGreaterThan(0);
    expect(longest).toBeLessThan(13);
  });
  it('the fox still gets to run after them, about as often as before hares could see it (25 times in 200 minutes, then 37; with the fault 7)', () => {
    let hunts = 0, stalks = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const rand = mulberry32(seed), h = group('hare', [[0, 0], [1.5, 1]], rand), f = group('fox', [[30, 0]], rand), p: PlayerInfo = { x: 0, y: 10, z: 500, speed: 0 };
      const world = land({ prey: (x, z, reach) => h.members.filter((a) => Math.hypot(a.x - x, a.z - z) < reach).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0] ?? null });
      let was = '';
      for (let t = 0; t < 1200; t += 1 / 30) { updateHares(h, 1 / 30, threatTo(h, [f], p), world, rand); updateFox(f, 1 / 30, p, world, rand); if (f.state !== was) { was = f.state; if (was === 'hunt') hunts++; if (was === 'stalk') stalks++; } }
    }
    expect(hunts).toBeGreaterThan(27);
    expect(stalks, 'and it is often seen in time').toBeGreaterThan(hunts * 1.2);
  });
  it('how long it was looked at the last time is not held against a new try', () => {
    const rand = mulberry32(3), f = group('fox', [[0, 0]], rand, { timer: 0, hunger: 1, leave: 0, seen: 2.4 }), hare = makeAgent(30, 10, 0, 0, rand);
    f.needs = { thirst: 0, aim: 'eat' };
    for (let i = 0; i < 5 && f.state !== 'stalk'; i++) updateFox(f, DT, { x: 0, y: 10, z: 300 }, land({ prey: () => hare }), rand);
    expect(f.state).toBe('stalk');
    expect(f.seen).toBe(0);
  });
});

it('3: a cornered hare makes up its mind once, not in every frame', () => {
  let asked = 0, alarms = 0;
  const rand = mulberry32(5), world = land({ waterAt: (x, z) => { asked++; return Math.hypot(x, z) > 5 ? 4.5 : null; }, groundAt: () => { asked++; return 10; } }), g = group('hare', [[3, 0], [3, 1.5]], rand);
  for (let i = 0; i < 600; i++) { updateHares(g, DT, { x: 0, y: 10, z: 0, speed: 1 }, world, rand); if (g.alarm) { alarms++; g.alarm = false; } expect(g.state).toBe('alert'); }
  expect(alarms).toBeLessThan(8);
  expect(asked / 600).toBeLessThan(10);
});

it('4: standing in the shallows it does not shake itself; once out, it does', () => {
  const rand = mulberry32(3), shaken = (depth: number, soaked: boolean) => {
    const g = group('deer', [[0, 0]], rand), a = g.members[0], world = land({ depthAt: () => depth }); a.soaked = soaked; a.small = 1e9;
    let times = 0, was = false;
    for (let t = 0; t < 60; t += DT) { g.timer = 5; updateDeer(g, DT, { x: 0, y: 10, z: 200, speed: 0 }, world, rand); const on = a.habit?.what === 'shake'; if (on && !was) times++; was = on; }
    return times;
  };
  expect(shaken(0.15, false)).toBe(0);
  expect(shaken(-1, true)).toBeGreaterThan(0);
  expect(shaken(-1, true)).toBeLessThan(4);
});

it('5: on at a trot after the look back, they run when somebody runs at them', () => {
  for (const kind of ['deer', 'hare'] as const) {
    let trotted = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const rand = mulberry32(seed), world = land(), g = group(kind, [[0, 0]], rand), [a] = g.members, p: PlayerInfo = { x: 0, y: 10, z: -4, speed: 3 }, near = kind === 'deer' ? 24 : 13;
      let ran = false, chased = 0;
      for (let t = 0; t < 60 && chased < 6; t += DT) {
        const trots = g.state === 'flee' && !!g.pace, d = away(a, p);
        if (trots || chased) { chased += DT; p.speed = 8; p.x += ((a.x - p.x) / d) * 8 * DT; p.z += ((a.z - p.z) / d) * 8 * DT; if (d < near - 1 && trots) expect.fail(`${kind} ${seed} trots on with somebody ${d.toFixed(1)} m behind it`); } else p.speed = t < 0.2 ? 3 : 0;
        (kind === 'deer' ? updateDeer : updateHares)(g, DT, p, world, rand);
        ran ||= chased > 0 && g.state === 'flee' && !g.pace;
      }
      if (chased) { trotted++; expect(ran, `${kind} ${seed}`).toBe(true); }
    }
    expect(trotted).toBeGreaterThan(3);
  }
});

it('7: one cut off by a river feeds on its own side, and comes when there is a way', () => {
  let bridge = false;
  const rand = mulberry32(4), world = land({ waterAt: (_x, z) => (!bridge && z > 6 && z < 14 ? 4.5 : null) }), g = group('deer', [[0, 0], [2, 0], [0, 20]], rand), one = g.members[2], p: PlayerInfo = { x: 0, y: 10, z: 500, speed: 0 };
  let walked = 0, fed = 0;
  for (let t = 0; t < 600; t += DT) { updateDeer(g, DT, p, world, rand); const s = one.acts ?? g.state; if (s === 'walk') walked += DT; if (s === 'graze' || s === 'lie') fed += DT; }
  expect(walked).toBeLessThan(260);
  expect(fed).toBeGreaterThan(300);
  bridge = true;
  let together = false;
  for (let t = 0; t < 400 && !together; t += DT) { updateDeer(g, DT, p, world, rand); together = away(one, g.members[0]) < 9; }
  expect(together).toBe(true);
});

describe('8: water', () => {
  afterEach(() => { vi.restoreAllMocks(); forget(); });
  it('that runs into a pit after a dig is known to be there', () => {
    forget();
    let version = 1, wet = false;
    vi.spyOn(terrainRuntime, 'knows').mockReturnValue(true);
    vi.spyOn(terrainRuntime, 'topAt').mockReturnValue(WATER_LEVEL - 2);
    vi.spyOn(chunkDataManager, 'getChunk').mockImplementation(() => ({ terrainVersion: version }) as ReturnType<typeof chunkDataManager.getChunk>);
    vi.spyOn(terrainRuntime, 'getSeaSurfaceYAtWorld').mockImplementation(() => (wet ? WATER_LEVEL : null));
    expect(depthOver(20.5, 3.2)).toBeLessThanOrEqual(0);
    version = 2; wet = true;
    keepUp(9, 20, 3);
    expect(depthOver(20.5, 3.2)).toBeGreaterThan(1.5);
  });
});

it('one that has not heard yet goes on with what it was at itself, not with what the others were at', () => {
  const rand = mulberry32(2), world = land(), g = group('deer', [[0, 0], [30, 0]], rand, { state: 'walk', leaving: true, tx: 0, tz: 40, timer: 20 }), late = g.members[1], p: PlayerInfo = { x: 0, y: 10, z: -30, speed: 0 };
  late.wait = 30;
  updateDeer(g, DT, p, world, rand);
  expect(late.acts).toBe('alert');
  p.z = -6; p.x = 4; p.speed = 7; // now they run
  for (let i = 0; i < 6; i++) { updateDeer(g, DT, p, world, rand); if (late.lag) expect(late.acts, `frame ${i}`).toBe('alert'); }
  expect(g.state).toBe('flee');
  expect(late.lag).toBeGreaterThan(0);
});

it('news from another herd does not lift every head for one frame', () => {
  const rand = mulberry32(5), g = group('boar', [[0, 0], [3, 1]], rand), seen = () => g.members.map((a) => a.acts ?? g.state);
  lookUp(g, { x: 9, z: 9 }, 5, rand, 0.4);
  expect(seen()).toEqual(['graze', 'graze']);
  updateBoars(g, DT, { x: 0, y: 10, z: 90, speed: 0 }, land(), rand);
  expect(seen()).toEqual(['graze', 'graze']);
});

it('a trunk that leans is in the way where it leans, for one that stands uphill of its foot', () => {
  // As the tree the boar of the check had its snout in: foot at 21, the boar at 22.65.
  const y = 21, tree: Solid = { ax: 0, az: 0, bx: 0, bz: 0, r: 1.62, low: y - 2, top: y + 12, boughs: new Float32Array([0, y - 0.65, 0, 1.64, y + 5.85, 1.59, 0.79]) };
  const lean = leanOf(tree, y)!, h = (22.65 + 0.5 - (y - 0.65)) / 6.5, snout = { x: 1.64 * h + 0.75 * Math.SQRT1_2, z: 1.59 * h + 0.75 * Math.SQRT1_2 }; // 4 cm deep in the wood
  expect(gapTo(tree, snout.x, snout.z), 'its foot does not reach there').toBeGreaterThan(0);
  expect(gapTo(lean, snout.x, snout.z)).toBeLessThan(0);
  expect(leanOf({ ...tree, boughs: new Float32Array([0, y - 0.65, 0, 0.2, y + 5.85, 0, 0.79]) }, y)).toBeUndefined();
});

it('one that lets it be because another stands in between feeds there, and is not said to walk', () => {
  const a = makeAgent(0, 10, 0, 0, mulberry32(3)), world = land({ solids: (_x, _z, _r, out) => { out.length = 0; out.push({ ax: 0, az: 1.1, bx: 0, bz: 1.1, r: 0.5, low: 8, top: 14 }); return out; } });
  for (let t = 0; t < 1.5; t += DT) move(a, MOVERS.deer, { way: Math.atan2(-a.x, 2 - a.z), far: Math.hypot(a.x, 2 - a.z), speed: 1, settles: true }, DT, world);
  expect(Math.hypot(a.vx, a.vz)).toBe(0);
  expect(a.going!.rests).toBeGreaterThan(0.3);
});

it('between trunks it changes sides once where the first leads only back, and is not held by a finger\'s breadth', () => {
  // Four trunks of a real nook, as wide as they stand there.
  const wood = [[270.46, -336.54, 1.55], [269.5, -338.13, 1.67], [270.08, -338.78, 1.17], [270.53, -338.17, 0.85], [275.47, -338.05, 1.93], [275.09, -336.29, 1.45]].map(([x, z, r]) => ({ ax: x, az: z, bx: x, bz: z, r, low: 8, top: 24 }));
  const world = land({ solids: (_x, _z, _r, out) => { out.length = 0; out.push(...wood); return out; } });
  let slow = 0;
  for (let k = 0; k < 48; k++) for (const yaw of [-2.4, -0.8, 0, 0.8, 2.4]) {
    const way = k / 48 * Math.PI * 2, a = Object.assign(makeAgent(272.1, 10, -337.9, 0, mulberry32(k)), { yaw }), gx = a.x + Math.sin(way) * 21, gz = a.z + Math.cos(way) * 21, was: number[][] = [];
    let held = false;
    for (let t = 0; t < 6; t += DT) {
      move(a, MOVERS.deer, { way: Math.atan2(gx - a.x, gz - a.z), far: Math.hypot(gx - a.x, gz - a.z), speed: 1.3 }, DT, world);
      was.push([a.x, a.z]);
      if (was.length > 90 && was.slice(-90).every(([x, z]) => Math.hypot(a.x - x, a.z - z) < 0.35)) held = true;
    }
    if (held) slow++;
  }
  expect(slow, 'ways of 240 on which it gets nowhere for a second and a half (9 before)').toBeLessThan(6);
});

describe('at a run', () => {
  it('one that overtakes another is moved aside, neither pushed on nor held back', () => {
    const slow = Object.assign(makeAgent(0.02, 10, 1.2, 0, mulberry32(3)), { yaw: 0, vz: 3 }), a = Object.assign(makeAgent(0, 10, 0, 0, mulberry32(2)), { yaw: 0, vz: 7 }), world = land();
    let was = 7, worst = 0;
    for (let i = 0; i < 90; i++) {
      const x = a.x, z = a.z;
      slow.z += 3 * DT; slow.x = a.x + 0.02; // dead ahead, whatever it does
      move(a, MOVERS.deer, { way: 0, far: 90, speed: 7, quick: true, mates: [a, slow] }, DT, world);
      const v = ((a.x - x) * Math.sin(a.yaw) + (a.z - z) * Math.cos(a.yaw)) / DT;
      worst = Math.max(worst, Math.abs(v - was)); was = v;
    }
    expect(worst).toBeLessThan(0.9);
  });
  it('nobody who runs right up to one that stands shoves it along sideways', () => {
    for (const kind of ['deer', 'boar', 'wolf'] as const) for (const speed of [0, 0.3, 1]) {
      const a = Object.assign(makeAgent(0, 10, 0, 0, mulberry32(2)), { yaw: 0 }), world = land();
      for (let i = 0; i < 90; i++) {
        const x = a.x, z = a.z;
        move(a, MOVERS[kind], { way: a.yaw, speed, quick: true, shun: [{ x: a.x + 0.1, y: 10, z: a.z }] }, DT, world);
        const v = Math.hypot(a.x - x, a.z - z) / DT, off = Math.atan2(a.x - x, a.z - z) - a.yaw;
        if (v > 0.6) expect(Math.abs(Math.atan2(Math.sin(off), Math.cos(off))), `${kind} at ${speed}`).toBeLessThan(0.6);
      }
    }
  });
  it('a trunk seen too late takes its pace over several frames, short frames and long', () => {
    for (const dt of [1 / 60, 1 / 25]) {
      const a = Object.assign(makeAgent(0, 10, 0, 0, mulberry32(3)), { yaw: 0, vz: 9 }), trunk: Solid = { ax: 0, az: 60, bx: 0, bz: 60, r: 0.5, low: 8, top: 16 };
      const world = land({ solids: (_x, _z, _r, out) => { out.length = 0; out.push(trunk); return out; } });
      let v = 9, worst = 0;
      for (let t = 0; t < 1.5; t += dt) {
        const x = a.x, z = a.z;
        move(a, MOVERS.deer, { way: 0, far: 90, speed: 9, quick: true }, dt, world);
        if (a.z > 2 && trunk.az === 60) trunk.az = trunk.bz = a.z + 1.6;
        const now = Math.hypot(a.x - x, a.z - z) / dt;
        worst = Math.max(worst, (v - now) / (2 + 60 * dt)); v = now;
      }
      expect(worst, `${dt}`).toBeLessThan(1);
    }
  });
});

it('a flock that has come to where it was going flies on, and does not turn on the spot there', () => {
  let slow = 0, spins = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const rand = mulberry32(seed), world = land(), g = group('bird', [[0, 0], [1.2, 0.4], [-0.8, 1.1], [0.3, -1.4]], rand, { state: 'fly', tx: 9, ty: 17, tz: 3, timer: 14 });
    for (const a of g.members) Object.assign(a, { y: 16, vx: rand() * 4, vz: rand() * 4 });
    const tracks: Track[] = g.members.map((_, i) => ({ name: `bird ${i}`, kind: 'bird', samples: [] }));
    for (let t = 0; t < 13; t += DT) {
      updateBirds(g, DT, { x: 60, y: 10, z: 60, speed: 0 }, world, rand);
      g.members.forEach((a, i) => tracks[i].samples.push({ t, dt: DT, x: a.x, y: a.y, z: a.z, yaw: a.yaw, state: g.state, air: null, goal: null, inside: '', ground: 10, depth: -1, feet: [] }));
      if (t > 3 && Math.hypot(...(['vx', 'vz'] as const).map((k) => g.members.reduce((n, a) => n + a[k], 0) / 4)) < 1.5) slow++;
    }
    spins += tracks.flatMap((q) => eventsOf(q)).filter((e) => e.fault === 'spin').length;
  }
  expect(spins).toBe(0);
  expect(slow / (40 * 10 / DT), 'share of the time the flock as a whole hangs about').toBeLessThan(0.1);
});

it('from a nook between great trunks it gets away without turning back half-way', () => {
  // As they stand in the wood of the check; a deer in the middle, somebody after it from any side.
  const trunks: Solid[] = ([[-1.15, 1.29, 1.17], [-1.72, 1.94, 1.67], [-0.76, 3.52, 1.55], [4.24, 2.02, 1.93], [3.33, -3.31, 1.58], [3.86, 3.78, 1.45], [-6.49, 0.79, 1.82], [-1.37, 7.36, 1.62], [-5.26, 4.62, 0.99], [-5.03, -6.05, 1.48]])
    .map(([x, z, r]) => ({ ax: x, az: z, bx: x, bz: z, r, low: 8, top: 26 }));
  const world = land({ solids: (_x, _z, _r, out) => { out.length = 0; out.push(...trunks); return out; } });
  let slow = 0, slowest = 0;
  for (let k = 0; k < 36; k++) {
    const way = (k / 36) * Math.PI * 2, x = Math.sin(way) * 48, z = Math.cos(way) * 48, a = Object.assign(makeAgent(0, 10, 0, 0, mulberry32(k)), { yaw: -2.42 });
    let t = 0;
    for (; t < 8 && Math.hypot(a.x, a.z) < 6; t += DT) move(a, MOVERS.deer, { way: Math.atan2(x - a.x, z - a.z), far: Math.hypot(x - a.x, z - a.z), speed: 9.5, quick: true }, DT, world);
    if (t > 3.2) slow++;
    slowest = Math.max(slowest, t);
  }
  expect(slow).toBeLessThan(2);
  expect(slowest).toBeLessThan(3.9);
});
