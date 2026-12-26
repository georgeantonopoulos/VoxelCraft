import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/state/WorldDB', () => ({ saveChunkModificationsBulk: async () => {}, getChunkModifications: async () => [] }));
import { WATER_LEVEL } from '@/constants';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { answerCall } from '@features/creatures/wildlife/called';
import { move, MOVERS, type Solid } from '@features/creatures/wildlife/going';
import { threatTo, updateFox } from '@features/creatures/wildlife/hunting';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { depthOver, forget, keepUp } from '@features/creatures/wildlife/inTheWay';
import { makeAgent, updateDeer, updateHares, type Agent, type Group, type GroupKind, type PlayerInfo, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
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
  it('the fox still gets to run after them, about as often as before hares could see it (26 times in 200 minutes, then 37)', () => {
    let hunts = 0, stalks = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const rand = mulberry32(seed), h = group('hare', [[0, 0], [1.5, 1]], rand), f = group('fox', [[30, 0]], rand), p: PlayerInfo = { x: 0, y: 10, z: 500, speed: 0 };
      const world = land({ prey: (x, z, reach) => h.members.filter((a) => Math.hypot(a.x - x, a.z - z) < reach).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0] ?? null });
      let was = '';
      for (let t = 0; t < 1200; t += 1 / 30) { updateHares(h, 1 / 30, threatTo(h, [f], p), world, rand); updateFox(f, 1 / 30, p, world, rand); if (f.state !== was) { was = f.state; if (was === 'hunt') hunts++; if (was === 'stalk') stalks++; } }
    }
    expect(hunts).toBeGreaterThan(14);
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

describe('at a run', () => {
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
