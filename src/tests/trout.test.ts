import { describe, expect, it } from 'vitest';
import { FISHING, Line } from '@features/food/fishing';
import { placeNear, standing, TROUT, updateTrout, type Lure } from '@features/creatures/wildlife/trout';
import { makeAgent, type Group, type PlayerInfo, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { mulberry32 } from './random';

/** A river along z, twelve metres wide, fastest and deepest in the middle, running toward +z. */
const SURFACE = 4.5, DT = 1 / 60;
const river = (more: Partial<WildlifeWorld> = {}): WildlifeWorld => ({
  groundAt: (x: number) => SURFACE - 2.6 * Math.max(-0.4, 1 - (x / 6) ** 2), waterAt: (x: number) => (Math.abs(x) < 6 ? SURFACE : null),
  habitat: () => 1, weed: (x: number) => (x > 3 ? 0.8 : 0), current: (x: number) => ({ x: 0, z: 0.8 * Math.max(0, 1 - (x / 6) ** 2) }), conditions: { daylight: 1, rain: 0 }, ...more,
} as WildlifeWorld);
const far: PlayerInfo = { x: 60, y: 6, z: 0, speed: 0 };
const one = (seed: number, world: WildlifeWorld, n = 1): { g: Group; rand: () => number } => {
  const rand = mulberry32(seed), g: Group = { kind: 'trout', state: 'swim', timer: 0, tx: 0, ty: 0, tz: 0, members: [] };
  for (let i = 0; i < n; i++) { let p = null; while (!p) p = placeNear(3, i * 6, 5, world, rand, g.members); g.members.push(makeAgent(p.x, world.groundAt(p.x, p.z) + 0.4, p.z, 0, rand)); }
  return { g, rand };
};
const run = (g: Group, seconds: number, player: PlayerInfo, world: WildlifeWorld, rand: () => number, each?: (t: number) => void): void => { for (let t = 0; t < seconds; t += DT) { updateTrout(g, DT, player, world, rand); each?.(t); } };

describe('the trout', () => {
  it('wants moving water that is neither too shallow nor too deep', () => {
    const still = river({ current: () => ({ x: 0, z: 0 }) });
    expect(standing(3, 0, still)).toBe(0); expect(standing(5.9, 0, river())).toBe(0); expect(standing(3.8, 0, river())).toBeGreaterThan(0.5);
    expect(placeNear(3, 0, 6, still, mulberry32(1))).toBeNull();
  });
  it('keeps its place, head to the current, and is never at rest for long', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const world = river(), { g, rand } = one(seed, world), [a] = g.members; let most = 0, off = 0, slips = 0, was = false, jerk = 0, vx = 0, vz = 0;
      run(g, 5, far, world, rand);
      run(g, 180, far, world, rand, () => {
        most = Math.max(most, Math.hypot(a.x - a.home!.x, a.z - a.home!.z)); off = Math.max(off, Math.abs(Math.atan2(Math.sin(a.yaw - Math.PI), Math.cos(a.yaw - Math.PI))));
        if (a.aside !== undefined && !was) slips++; was = a.aside !== undefined;
        jerk = Math.max(jerk, Math.hypot(a.vx - vx, a.vz - vz) / DT); vx = a.vx; vz = a.vz;
        expect(a.y).toBeLessThan(SURFACE); expect(a.y).toBeGreaterThan(world.groundAt(a.x, a.z) + 0.05);
      });
      expect(most).toBeLessThan(0.8); expect(off).toBeLessThan(0.9); expect(slips).toBeGreaterThan(8); expect(jerk).toBeLessThan(14);
    }
  });
  it('comes up for what drifts by, oftener in the half-light, not in the dark, and leaves a ring', () => {
    const rings = (daylight: number, rain = 0): number => { let n = 0; for (let seed = 1; seed <= 6; seed++) { const world = river({ conditions: { daylight, rain }, ring: () => { n++; expect(g.members[0].y).toBeGreaterThan(SURFACE - 0.3); } }), { g, rand } = one(seed, world); run(g, 240, far, world, rand); } return n / 6; };
    const day = rings(1), dusk = rings(0.3);
    expect(day).toBeGreaterThan(3); expect(dusk).toBeGreaterThan(day * 2); expect(rings(1, 0.8)).toBeGreaterThan(day * 2); expect(rings(0)).toBe(0);
  });
  it('is gone when somebody steps up to it, and back in its place when they have left', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const world = river(), { g, rand } = one(seed, world), [a] = g.members; run(g, 3, far, world, rand);
      const home = { ...a.home! }, near: PlayerInfo = { x: a.x + 2, y: SURFACE + 1.5, z: a.z, speed: 1.5 }; let quick = 0;
      run(g, 2.5, near, world, rand, () => { quick = Math.max(quick, Math.hypot(a.vx, a.vz)); });
      expect(a.acts).toBe('flee'); expect(quick).toBeGreaterThan(2.5); expect(Math.hypot(a.x - home.x, a.z - home.z)).toBeGreaterThan(2);
      run(g, 45, far, world, rand);
      expect(a.acts).toBeUndefined(); expect(a.home).toEqual(home); expect(Math.hypot(a.x - home.x, a.z - home.z)).toBeLessThan(0.9);
    }
  });
  it('found where it hides, it is off again', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const world = river(), { g, rand } = one(seed, world), [a] = g.members; run(g, 3, far, world, rand);
      run(g, 5, { x: a.x + 2, y: SURFACE + 1.5, z: a.z, speed: 1.5 }, world, rand);
      const hid = { x: a.x, z: a.z }; run(g, 2.5, { x: a.x + 0.8, y: SURFACE, z: a.z + 0.5, speed: 1.5 }, world, rand);
      expect(Math.hypot(a.x - hid.x, a.z - hid.z)).toBeGreaterThan(2);
    }
  });
  it('driven round a bend it takes a new place, and does not stand against the bank for good', () => {
    // A river that runs in a ring: the straight way home is over land.
    const R = 13, off = (x: number, z: number) => Math.abs(Math.hypot(x, z) - R) / 5;
    const bend = river({
      groundAt: (x: number, z: number) => SURFACE - 2.6 * Math.max(-0.4, 1 - off(x, z) ** 2), waterAt: (x: number, z: number) => (off(x, z) < 1 ? SURFACE : null), weed: () => 0,
      current: (x: number, z: number) => { const r = Math.hypot(x, z) || 1, v = 0.8 * Math.max(0, 1 - off(x, z) ** 2); return { x: -z / r * v, z: x / r * v }; },
    } as Partial<WildlifeWorld>);
    let moved = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const rand = mulberry32(seed), g: Group = { kind: 'trout', state: 'swim', timer: 0, tx: 0, ty: 0, tz: 0, members: [] };
      let p = null; while (!p) p = placeNear(R, 0, 6, bend, rand);
      g.members.push(makeAgent(p.x, bend.groundAt(p.x, p.z) + 0.4, p.z, 0, rand)); const [a] = g.members, home = { ...p };
      run(g, 2, { ...far, z: 60 }, bend, rand);
      const w = Math.atan2(p.x, p.z) + 2 + rand(); a.x = Math.sin(w) * R; a.z = Math.cos(w) * R; // a third of the way round
      run(g, 60, { ...far, z: 60 }, bend, rand);
      expect(Math.hypot(a.x - a.home!.x, a.z - a.home!.z), `seed ${seed}`).toBeLessThan(0.9);
      if (Math.hypot(a.home!.x - home.x, a.home!.z - home.z) > 1) moved++;
    }
    expect(moved).toBeGreaterThan(20);
  });
  it('comes to a feather beside it, is frightened by one on its head, and only one of two is after it', () => {
    let lure: Lure | null = null; const world = river({ lure: () => lure });
    for (let seed = 1; seed <= 12; seed++) {
      const { g, rand } = one(seed, world, 2), [a] = g.members; lure = null; run(g, 3, far, world, rand);
      lure = { x: a.x, z: a.z - 2.2, state: 'falls' }; run(g, 0.4, far, world, rand); lure.state = 'lies';
      let t = 0, came = Infinity; run(g, 8, far, world, rand, () => { t += DT; if (lure!.by && came === Infinity && Math.hypot(lure!.by.x - lure!.x, lure!.by.z - lure!.z) < 0.75) came = t; });
      expect(came).toBeLessThan(6); expect(g.members.filter((m) => m.lured).length).toBe(1);
      expect(lure.by!.y).toBeGreaterThan(SURFACE - 0.7);
      lure = null; run(g, 20, far, world, rand); expect(a.lured).toBeUndefined(); expect(Math.hypot(a.x - a.home!.x, a.z - a.home!.z)).toBeLessThan(0.9);
      lure = { x: a.x, z: a.z, state: 'falls' }; run(g, 0.2, far, world, rand); expect(a.acts).toBe('flee');
    }
  });
  it('takes the feather soon once it hangs under it', () => {
    const l = new Line(mulberry32(3)); l.cast(0, 0, 0, true, { fish: false, keen: false });
    const calm = { fish: false, keen: false }; for (let t = 0; t < 1.5; t += DT) l.step(DT, calm);
    l.tempt(); l.tempt(); let t = 0; while (l.state !== 'under' && t < 30) { l.step(DT, calm); t += DT; }
    expect(t).toBeLessThan(FISHING.taken[1] + 0.1); expect(l.pull()).toBe('fish');
  });
});
