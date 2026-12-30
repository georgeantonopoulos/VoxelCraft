import { describe, expect, it } from 'vitest';
import { answerCall } from '@features/creatures/wildlife/called';
import { SCOLD, scoldOwls, updateOwl } from '@features/creatures/wildlife/owl';
import { makeAgent, updateBirds, type Group, type PlayerInfo, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { mulberry32 } from './random';

const DT = 1 / 30, NOON = 0.7, NIGHT = -0.4, FAR: PlayerInfo = { x: 400, y: 11, z: 0, speed: 0 };

/** Open ground with a tree every 24 m, each with one stout bough, and bushes for the small birds between them. */
const land = (sun: number, said: string[] = []): WildlifeWorld => ({
  groundAt: () => 10, waterAt: () => null, habitat: () => 1, wooded: () => 0,
  conditions: { daylight: sun > 0 ? 1 : 0, rain: 0, sun, rising: false },
  roosts: (x, z) => { const tx = Math.round(x / 24) * 24, tz = Math.round(z / 24) * 24; return Math.hypot(tx - x, tz - z) < 20 ? [{ x: tx + 1, y: 13.4, z: tz, yaw: 0 }] : []; },
  perches: (x, z, n) => Array.from({ length: n }, (_, i) => ({ x: Math.round(x / 8) * 8 + 1.5 + i * 0.5, y: 15, z: Math.round(z / 8) * 8, tree: 1 })),
  voice: (what) => { said.push(what); },
});
const owl = (rand: () => number): Group => ({ kind: 'owl', state: 'fly', timer: 5, tx: 0, ty: 0, tz: 0, members: [makeAgent(3, 18, 2, 0, rand)] });
const live = (g: Group, seconds: number, world: WildlifeWorld, rand: () => number, player: PlayerInfo = FAR, each?: (t: number) => void): void => {
  for (let t = 0; t < seconds; t += DT) { updateOwl(g, DT, player, world, rand); each?.(t); }
};

describe('the owl', () => {
  it('sleeps through the day on its bough, with its eyes shut, and says nothing', () => {
    const rand = mulberry32(3), said: string[] = [], g = owl(rand), [a] = g.members;
    live(g, 600, land(NOON, said), rand, FAR, () => { expect(g.state).toBe('ground'); expect(a.y).toBeCloseTo(13.4); });
    expect(a.head).toBe(1); expect(said).toEqual([]);
  });

  it('opens its eyes for somebody under its tree, and leaves for who runs at it', () => {
    const rand = mulberry32(4), world = land(NOON), g = owl(rand), [a] = g.members;
    live(g, 1, world, rand);
    live(g, 5, world, rand, { x: a.x + 8, y: 10.9, z: a.z, speed: 1 });
    expect(a.head).toBe(0); expect(g.state).toBe('ground');
    const from = { x: a.x, z: a.z };
    live(g, 0.1, world, rand, { x: a.x + 7, y: 10.9, z: a.z, speed: 7 });
    expect(g.state).toBe('fly');
    live(g, 40, world, rand, { x: from.x + 7, y: 10.9, z: from.z, speed: 0 });
    expect(a.sat).toBe(true); expect(Math.hypot(a.x - from.x, a.z - from.z)).toBeGreaterThan(10);
  });

  it('wakes at dusk with a stretch and a call', () => {
    const rand = mulberry32(5), said: string[] = [], g = owl(rand);
    live(g, 5, land(NOON, said), rand);
    const night = land(NIGHT, said);
    live(g, 0.5, night, rand); expect(g.members[0].habit?.what).toBe('stretch');
    live(g, 12, night, rand); expect(said.some((s) => s === 'hoot' || s === 'kewick')).toBe(true);
  });

  it('goes from tree to tree by night, drops on mice, never jumps and never touches the ground on its way', () => {
    let mice = 0, boughs = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const rand = mulberry32(seed * 7), world = land(NIGHT), g = owl(rand), [a] = g.members;
      live(g, 1, world, rand);
      let up = 0, was = g.state, x = a.x, y = a.y, z = a.z;
      live(g, 600, world, rand, FAR, () => {
        expect(Math.hypot(a.x - x, a.y - y, a.z - z), 'one step').toBeLessThan(0.36); x = a.x; y = a.y; z = a.z;
        up = g.state === 'fly' ? up + DT : 0; if (up > 1.5) expect(a.y).toBeGreaterThan(10.8);
        if (g.state === 'ground' && was !== 'ground') { if (a.spot!.high) boughs++; else mice++; }
        was = g.state;
      });
      expect(Math.hypot(a.x, a.z), 'it keeps to its wood').toBeLessThan(700);
    }
    expect(mice).toBeGreaterThan(6); expect(boughs).toBeGreaterThan(20);
  });

  it('comes to see who whistled in the dark', () => {
    const rand = mulberry32(8), world = land(NIGHT), g = owl(rand), [a] = g.members, near = { x: 60, z: 0 };
    live(g, 1, world, rand); g.timer = 60;
    expect(answerCall([g], near, 0, 1, rand).map((o) => o.who)).toEqual(['owl']);
    live(g, 30, world, rand, { x: 60, y: 10.9, z: 14, speed: 0 });
    expect(Math.hypot(a.x - near.x, a.z - near.z)).toBeLessThan(26);
  });

  it('is scolded by day by the small birds near by, for a while, and never by night', () => {
    for (const sun of [NOON, NIGHT]) {
      const rand = mulberry32(9), said: string[] = [], world = land(sun, said), g = owl(rand);
      const flock: Group = { kind: 'bird', state: 'ground', timer: 30, tx: 24, ty: 10, tz: 0, members: Array.from({ length: 4 }, (_, i) => makeAgent(24 + i, 10, 0, 0, rand)) };
      let scolded = 0;
      for (let t = 0; t < 240; t += DT) { updateOwl(g, DT, FAR, world, rand); updateBirds(flock, DT, FAR, world, rand); scoldOwls([g, flock], DT, world, rand); if ((g.owl?.scolded ?? 0) > 0) scolded += DT; }
      if (sun === NOON) { expect(said.filter((s) => s === 'chink').length).toBeGreaterThan(10); expect(scolded).toBeGreaterThan(SCOLD.lasts[0]); expect(scolded).toBeLessThan(SCOLD.lasts[1] * 3); }
      else expect(said).not.toContain('chink');
    }
  });

  it('leaves a tree that is felled under it, and an axe that is far off is no reason', () => {
    const rand = mulberry32(12), g = owl(rand), [a] = g.members; let stands = true;
    const base = land(NOON), world: WildlifeWorld = { ...base, roosts: (x, z, n, r) => base.roosts!(x, z, n, r).map((p) => ({ ...p, root: { x: p.x, z: p.z } })), treeAt: () => stands };
    live(g, 30, world, rand); expect(a.sat).toBe(true);
    stands = false; live(g, 1, world, rand); expect(g.state).toBe('fly');
  });

  it('sits down where whoever whistled does not drive it off again', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rand = mulberry32(seed * 13), base = land(NIGHT), g = owl(rand), [a] = g.members;
      // A wood with a tree every eight metres: there is always a bough right over the player too.
      const world: WildlifeWorld = { ...base, roosts: (x, z) => [{ x: Math.round(x / 8) * 8 + 1, y: 13.4, z: Math.round(z / 8) * 8, yaw: 0 }] };
      const player = { x: 50 + rand() * 8, y: 10.9, z: rand() * 8, speed: 0 };
      live(g, 1, world, rand, player); g.timer = 90; g.owl!.up = true; g.tired = 0;
      g.called = { x: player.x, z: player.z, left: 20 };
      let sat = 0; live(g, 40, world, rand, player, () => { if (a.sat && Math.hypot(a.x - player.x, a.z - player.z) < 26) sat += DT; });
      expect(sat, `seed ${seed}`).toBeGreaterThan(10);
    }
  });

  it('flies over water, never in it', () => {
    let crossed = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const rand = mulberry32(seed * 5), base = land(NIGHT), g = owl(rand), [a] = g.members, wet = (x: number) => Math.abs(((x + 1000) % 48) - 12) < 9;
      const world: WildlifeWorld = { ...base, groundAt: (x) => (wet(x) ? 2 : 10), waterAt: (x) => (wet(x) ? 9 : null) };
      live(g, 600, world, rand, FAR, () => { if (!a.sat && wet(a.x)) { crossed++; expect(a.y).toBeGreaterThan(9.2); } });
    }
    expect(crossed).toBeGreaterThan(100);
  });

  it('is noted as scolded only once they sit round it, and calls nobody away who was whistled for', () => {
    const rand = mulberry32(9), world = land(NOON), g = owl(rand);
    const flock: Group = { kind: 'bird', state: 'ground', timer: 30, tx: 24, ty: 10, tz: 0, members: Array.from({ length: 4 }, (_, i) => makeAgent(44 + i, 10, 0, 0, rand)) };
    updateOwl(g, DT, FAR, world, rand); g.owl!.rest = 0;
    flock.called = { x: 80, z: 0, left: 10 }; scoldOwls([g, flock], DT, world, rand);
    expect(g.owl!.scolded).toBe(0); expect(flock.called.x).toBe(80);
    flock.called = undefined; scoldOwls([g, flock], DT, world, rand);
    expect(g.owl!.scolded).toBeGreaterThan(0); expect(g.owl!.ringed).toBe(false);
  });
});
