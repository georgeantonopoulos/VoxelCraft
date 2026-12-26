import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/state/WorldDB', () => ({ saveChunkModificationsBulk: async () => {}, getChunkModifications: async () => [] }));
import { WATER_LEVEL } from '@/constants';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { gapTo, move, MOVERS, wayFrom, type Solid } from '@features/creatures/wildlife/going';
import { depthOver, forget, hullOf, waterOver } from '@features/creatures/wildlife/inTheWay';
import { makeAgent, updateBoars, updateDeer, updateRootling, type Agent, type Group, type RootlingState, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { mulberry32 } from './random';

/** What an independent reader of the mover found, held down one by one. */

const DT = 1 / 60;
const land = (more: Partial<WildlifeWorld> = {}, solids: Solid[] = []): WildlifeWorld => ({
  groundAt: () => 10, waterAt: () => null, habitat: () => 1,
  solids: (x, z, reach, out) => { out.length = 0; for (const s of solids) if (gapTo(s, x, z) < reach) out.push(s); return out; }, ...more,
});
const herd = (n: number, more: Partial<Group> = {}): Group => ({ kind: 'deer', state: 'graze', timer: 5, tx: 0, ty: 0, tz: 0, members: Array.from({ length: n }, (_, i) => Object.assign(makeAgent(i * 1.6, 10, (i % 2) * 1.6, 0, mulberry32(i + 1)), { yaw: 0 })), ...more });

describe('water and pits', () => {
  afterEach(() => { vi.restoreAllMocks(); forget(); });
  it('a pit dug below the level of the sea is dry; the sea is not', () => {
    forget();
    vi.spyOn(terrainRuntime, 'knows').mockReturnValue(true);
    vi.spyOn(terrainRuntime, 'topAt').mockReturnValue(WATER_LEVEL - 2);
    vi.spyOn(terrainRuntime, 'getSeaSurfaceYAtWorld').mockImplementation((x) => (x > 100 ? WATER_LEVEL : null));
    expect(waterOver(20.5, 3.2)).toBeNull();
    expect(depthOver(20.5, 3.2)).toBeLessThanOrEqual(0);
    expect(waterOver(120.5, 3.2)).toBe(WATER_LEVEL);
    expect(depthOver(120.5, 3.2)).toBeCloseTo(2);
  });
});

describe('giving up', () => {
  it('a herd that cannot get where it is going thinks of another place, one failing after the other', () => {
    for (const n of [1, 3, 5]) {
      // Walled in all round: the meadow they are after is outside.
      const ring: Solid[] = Array.from({ length: 24 }, (_, k) => { const a = (k / 24) * Math.PI * 2, b = ((k + 1) / 24) * Math.PI * 2, R = 9; return { ax: Math.sin(a) * R, az: Math.cos(a) * R, bx: Math.sin(b) * R, bz: Math.cos(b) * R, r: 0.3, low: 0, top: 14 }; });
      const g = herd(n, { state: 'walk', timer: 1e9, tx: 40, tz: 0 }), world = land({}, ring), rand = mulberry32(n);
      let t = 0;
      for (; t < 60 && g.state === 'walk'; t += DT) updateDeer(g, DT, { x: 300, y: 10, z: 0 }, world, rand);
      expect(t, `${n} of them`).toBeLessThan(45);
    }
  });

  it('the guide that finds no way on goes into the soil, to come up elsewhere', () => {
    const ring: Solid[] = Array.from({ length: 24 }, (_, k) => { const a = (k / 24) * Math.PI * 2, b = ((k + 1) / 24) * Math.PI * 2, R = 5; return { ax: Math.sin(a) * R, az: Math.cos(a) * R, bx: Math.sin(b) * R, bz: Math.cos(b) * R, r: 0.3, low: 0, top: 14 }; });
    const r: RootlingState = { active: true, agent: makeAgent(0, 10, 0, 0, mulberry32(2)), mode: 'lead', targetX: 60, targetZ: 0, timer: 0 };
    let t = 0;
    for (; t < 60 && r.active; t += DT) updateRootling(r, DT, { x: 2, y: 10, z: 6 }, land({}, ring));
    expect(r.active).toBe(false);
  });
});

describe('caught in a wall', () => {
  it('comes out of it without going through the next one', () => {
    const wall = (x: number, r: number): Solid => ({ ax: x, az: -12, bx: x, bz: 12, r, low: 8, top: 13 });
    for (const kind of ['deer', 'boar', 'hare', 'wolf', 'fox'] as const) for (let seed = 1; seed <= 6; seed++) {
      // Inside a thick wall, near its right face; right beside that, a thin one. The way out is to the left.
      const m = MOVERS[kind], own = wall(0, 0.8), others = [wall(1.1, 0.15)];
      const a: Agent = Object.assign(makeAgent(0.6, 10, 0.05, 0, mulberry32(seed)), { yaw: seed }), world = land({}, [own, ...others]);
      let through = 0;
      for (let t = 0; t < 8; t += DT) { move(a, m, { way: 0, speed: 0 }, DT, world); if (others.some((s) => gapTo(s, a.x, a.z) < 0)) through++; }
      expect(through, `${kind} ${seed}`).toBe(0);
      expect(gapTo(own, a.x, a.z), `${kind} ${seed}`).toBeGreaterThan(m.r * 0.6);
    }
  });
});

describe('cornered', () => {
  it('on a short spit it does not run in circles', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const world = land({ waterAt: (x, z) => (x < -6 || (x < 6 && Math.abs(z) > 6) ? 4.5 : null) }), g = herd(1), rand = mulberry32(seed);
      g.state = 'flee'; g.timer = 0;
      let goals = 0, was = g.tx, round = 0;
      for (let t = 0; t < 60; t += DT) {
        const yaw = g.members[0].yaw;
        updateDeer(g, DT, { x: 28, y: 10, z: 0, speed: 0 }, world, rand);
        if (g.tx !== was) { goals++; was = g.tx; }
        round += Math.abs(Math.atan2(Math.sin(g.members[0].yaw - yaw), Math.cos(g.members[0].yaw - yaw)));
      }
      expect(goals, `seed ${seed}`).toBeLessThan(30);
      expect(round, `seed ${seed}`).toBeLessThan(40);
    }
  });
});

describe('a face of rock', () => {
  /** 12 m high, 76 degrees. */
  const face = (z: number) => 10 + Math.max(0, Math.min(12, (z - 3) * 4));
  it('is not climbed, however long it tries', () => {
    for (const kind of ['deer', 'boar', 'hare', 'fox', 'wolf', 'rootling'] as const) {
      const a: Agent = Object.assign(makeAgent(0, 10, 0, 0, mulberry32(4)), { yaw: 0 }), world = land({ groundAt: (_x, z) => face(z) });
      let high = 0;
      for (let t = 0; t < 60; t += DT) { move(a, MOVERS[kind], { way: Math.atan2(-a.x, 40 - a.z), far: Math.hypot(a.x, 40 - a.z), speed: 1.5 }, DT, world); high = Math.max(high, a.y - 10); }
      expect(high, kind).toBeLessThan(3);
    }
  });
  it('but out of a hole somebody dug it gets', () => {
    const world = land({ groundAt: (x, z) => 10 - Math.max(0, Math.min(1.6, (2.2 - Math.hypot(x, z)) * 3)) });
    for (const kind of ['deer', 'hare', 'fox'] as const) {
      const a: Agent = Object.assign(makeAgent(0, 8.4, 0, 0, mulberry32(4)), { yaw: 0 });
      for (let t = 0; t < 30 && Math.hypot(a.x, a.z) < 5; t += DT) move(a, MOVERS[kind], { way: Math.atan2(-a.x, 30 - a.z), far: 30 - a.z, speed: 1.5 }, DT, world);
      expect(Math.hypot(a.x, a.z), kind).toBeGreaterThan(4.9);
    }
  });
});

it('looks for a way to run without asking for half the land', () => {
  let asked = 0;
  const count = <T,>(f: () => T) => () => { asked++; return f(); };
  // The worst there is: shut a good way out on every side.
  for (const shut of [18, 40, 55]) {
    asked = 0;
    const seen = land({ groundAt: count(() => 10), waterAt: (x, z) => { asked++; return Math.hypot(x, z) > shut ? 4.5 : null; } });
    wayFrom(seen, 0, 0, { x: 0, z: -12 }, 60);
    expect(asked, `shut at ${shut} m`).toBeLessThan(180);
  }
});

it('a frame without time changes nothing, and breaks nothing', () => {
  const a = makeAgent(0, 10, 0, 0, mulberry32(1)), wall: Solid = { ax: -1, az: 0, bx: 1, bz: 0, r: 0.2, low: 8, top: 13 }, world = land({}, [wall]);
  for (let i = 0; i < 90; i++) move(a, MOVERS.deer, { way: 0, speed: 1 }, i % 3 ? DT : 0, world);
  expect([a.x, a.z, a.vx, a.vz, a.yaw].every(Number.isFinite)).toBe(true);
});

it('a block of stone is as long and as broad to them as its corners lie', () => {
  const corners: number[] = [], c = Math.cos(0.6), s = Math.sin(0.6);
  for (const u of [-1.4, 1.4]) for (const w of [-0.3, 0.3]) for (const y of [9, 11]) corners.push(5 + u * c - w * s, y, 7 + u * s + w * c);
  const stone = hullOf(new Float32Array(corners));
  for (let i = 0; i < corners.length; i += 3) expect(gapTo(stone, corners[i], corners[i + 2])).toBeLessThan(0.15);
  expect(gapTo(stone, 5 - 1.2 * s, 7 + 1.2 * c)).toBeCloseTo(0.9, 1); // beside it there is room
  expect([stone.low, stone.top]).toEqual([9, 11]);
});

it('a boar that makes up its mind to charge does not stop for it', () => {
  const world = land(), g = herd(1, { kind: 'boar', state: 'graze' }), [a] = g.members;
  Object.assign(a, { vz: 3 });
  const z = a.z;
  updateBoars(g, DT, { x: 0, y: 10, z: 6, speed: 3 }, world, () => 0);
  expect(g.state).toBe('charge');
  expect(a.z).toBeGreaterThan(z + 0.03);
});

it('a face too steep to walk along, seen late, costs it its pace and not its next step', () => {
  // Level ground in sight, then a side slope that was not there when it looked.
  let risen = false;
  const world = land({ groundAt: (_x, z) => 10 + (risen && z > 5 ? _x * 1.95 : 0) }), a = makeAgent(0, 10, 0, 0, mulberry32(3));
  Object.assign(a, { yaw: 0, vz: 9 });
  let was = 9, worst = 0, slowest = 9;
  for (let i = 0; i < 240; i++) {
    const z = a.z;
    risen ||= a.z > 4.6;
    move(a, MOVERS.deer, { way: 0, far: 60, speed: 9, quick: true }, DT, world);
    const v = (a.z - z) / DT;
    worst = Math.max(worst, was - v); slowest = Math.min(slowest, v); was = v;
  }
  expect(worst).toBeLessThan(2);
  expect(slowest, 'and it does not run on along it').toBeLessThan(3);
});

it('two that stand too near part without trembling', () => {
  const world = land(), g = herd(2, { kind: 'boar' }), [a, b] = g.members;
  Object.assign(b, { x: a.x + 0.9, z: a.z });
  let turns = 0, was = 0;
  for (let i = 0; i < 240; i++) {
    const x = a.x;
    move(a, MOVERS.boar, { way: Math.PI / 2, far: 9, speed: 0.3, mates: g.members, quick: true }, DT, world);
    const step = Math.sign(a.x - x);
    if (step && step === -was) turns++;
    if (step) was = step;
  }
  expect(turns).toBeLessThan(4);
});
