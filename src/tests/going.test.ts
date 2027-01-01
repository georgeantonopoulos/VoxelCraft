import { describe, expect, it } from 'vitest';
import { freeSpot, gapTo, gaveUp, isFree, isLeaping, leap, move, MOVERS, wayFrom, type Mover, type Solid, type Wish } from '@features/creatures/wildlife/going';
import { makeAgent, updateBirds, updateFish, type Agent, type Group, type WildlifeWorld } from '@features/creatures/wildlife/wildlifeSim';
import { makeWood, runThrough } from './goingWood';
import { mulberry32 } from './random';

const post = (x: number, z: number, r = 0.4, top = 8, low = -1): Solid => ({ ax: x, az: z, bx: x, bz: z, r, low, top });
const bar = (ax: number, az: number, bx: number, bz: number, r: number, top: number): Solid => ({ ax, az, bx, bz, r, low: -1, top });
const land = (solids: Solid[], more: Partial<WildlifeWorld> = {}): WildlifeWorld => ({
  groundAt: () => 0, waterAt: () => null, habitat: () => 1,
  solids: (x, z, reach, out) => { out.length = 0; for (const s of solids) if (gapTo(s, x, z) < reach) out.push(s); return out; }, ...more,
});
const at = (x: number, z: number, yaw = 0): Agent => Object.assign(makeAgent(x, 0, z, 0, mulberry32(3)), { yaw });
/** Walks to a place; what happened on the way. */
const go = (a: Agent, m: Mover, x: number, z: number, world: WildlifeWorld, wish: Partial<Wish> = {}, seconds = 20, dt = 1 / 60, each?: () => void): { there: boolean; took: number; turnedMost: number; sides: number; high: number } => {
  let turnedMost = 0, sides = 0, high = 0, was = 0, took = seconds;
  for (let t = 0; t < seconds; t += dt) {
    const far = Math.hypot(x - a.x, z - a.z);
    if (far < 0.6) { took = t; break; }
    const yaw = a.yaw;
    move(a, m, { way: Math.atan2(x - a.x, z - a.z), far, speed: 1.3, ...wish }, dt, world);
    turnedMost = Math.max(turnedMost, Math.abs(Math.atan2(Math.sin(a.yaw - yaw), Math.cos(a.yaw - yaw))) / dt);
    high = Math.max(high, a.air ?? 0);
    const side = a.going!.side;
    if (side !== 0 && was !== 0 && side !== was) sides++;
    if (side !== 0) was = side;
    each?.();
  }
  return { there: Math.hypot(x - a.x, z - a.z) < 0.7, took, turnedMost, sides, high };
};

describe('how an animal gets about', () => {
  it('goes round a trunk on one side, and does not stray far', () => {
    const trunk = post(0, 10), a = at(0, 0);
    let wide = 0, near = Infinity;
    const r = go(a, MOVERS.deer, 0, 20, land([trunk]), {}, 30, 1 / 60, () => { wide = Math.max(wide, Math.abs(a.x)); near = Math.min(near, gapTo(trunk, a.x, a.z)); });
    expect(r.there).toBe(true);
    expect(r.sides).toBe(0);
    expect(r.took).toBeLessThan(18);
    expect(near).toBeGreaterThan(MOVERS.deer.r - 0.01);
    expect(wide).toBeLessThan(2.5);
  });

  it('is never inside a trunk, however long the frame and however fast it runs', () => {
    // No steering helps: it is driven straight at them, in frames of 50 ms.
    for (let k = 0; k < 40; k++) {
      const trunk = post(0, 6, 0.3), a = Object.assign(at(-0.6 + k * 0.03, 0), { vz: 11 });
      a.going = undefined;
      for (let i = 0; i < 40; i++) {
        move(a, MOVERS.wolf, { way: 0, speed: 11, quick: true }, 0.05, land([trunk]));
        expect(gapTo(trunk, a.x, a.z)).toBeGreaterThan(MOVERS.wolf.r - 0.02);
      }
    }
  });

  it('walks round a wall and out of a yard with one side open', () => {
    const yard = [bar(-4, 6, 4, 6, 0.15, 2), bar(-4, 0, -4, 6, 0.15, 2), bar(4, 0, 4, 6, 0.15, 2)], a = at(0, 3);
    expect(go(a, MOVERS.boar, 0, 14, land(yard), {}, 60).there).toBe(true);
  });

  it('leaps a fallen log if its kind can, and goes round it if not', () => {
    const log = bar(-3, 8, 3, 8, 0.25, 0.5);
    const deer = go(at(0, 0), MOVERS.deer, 0, 16, land([log]), { speed: 6, quick: true });
    expect(deer.there).toBe(true); expect(deer.high).toBeGreaterThan(0.5);
    const boar = go(at(0, 0), MOVERS.boar, 0, 16, land([log]), { speed: 6, quick: true });
    expect(boar.there).toBe(true); expect(boar.high).toBe(0);
  });

  it('leaps up a steep slope without sinking into it', () => {
    const world = land([], { groundAt: (_x, z) => Math.max(0, z) * 0.7 }), a = at(0, 0.5);
    a.y = 0.35; a.vz = 4;
    leap(a, 2.2, 4);
    let low = 0, was = a.y, jumped = 0;
    for (let t = 0; t < 1.5; t += 1 / 60) {
      move(a, MOVERS.deer, { way: 0, far: 20, speed: 4 }, 1 / 60, world);
      const high = a.y + (a.air ?? 0);
      low = Math.min(low, a.air ?? 0); jumped = Math.max(jumped, Math.abs(high - was)); was = high;
    }
    expect(low).toBeGreaterThan(-0.05);
    expect(jumped).toBeLessThan(0.12);
    expect(a.air).toBeUndefined();
  });
  it('lands again when a leap ends at the water, and is never left hanging', () => {
    const a = at(0, 0), world = land([bar(-3, 4, 3, 4, 0.2, 0.5)], { waterAt: (_x, z) => (z > 7 ? 0 : null) });
    for (let i = 0; i < 900; i++) { move(a, MOVERS.deer, { way: 0, speed: 8, quick: true }, 1 / 60, world); expect(a.z).toBeLessThan(7.01); }
    expect(isLeaping(a)).toBe(false); expect(a.air).toBeUndefined();
  });

  it('turns in wider bends the faster it goes, and does not stop dead', () => {
    const a = Object.assign(at(0, 0), { vz: 9 }), world = land([]);
    for (let i = 0; i < 240; i++) {
      const v = Math.hypot(a.vx, a.vz), yaw = a.yaw;
      move(a, MOVERS.deer, { way: Math.PI, speed: 9, quick: true }, 1 / 60, world);
      const turned = Math.abs(Math.atan2(Math.sin(a.yaw - yaw), Math.cos(a.yaw - yaw))) * 60;
      expect(turned * v).toBeLessThan(MOVERS.deer.grip * 1.15);
      expect(v - Math.hypot(a.vx, a.vz)).toBeLessThan(MOVERS.deer.brake / 60 + 0.01);
    }
    expect(Math.cos(a.yaw)).toBeLessThan(-0.95);
  });

  it('says so when there is no way, and does not shake against it', () => {
    const cage = [bar(-3, -3, 3, -3, 0.2, 3), bar(-3, 3, 3, 3, 0.2, 3), bar(-3, -3, -3, 3, 0.2, 3), bar(3, -3, 3, 3, 0.2, 3)], a = at(0, 0), world = land(cage);
    let gave = 0, flips = 0, was = 0;
    for (let i = 0; i < 60 * 40; i++) {
      move(a, MOVERS.deer, { way: 0, far: 20, speed: 1.3 }, 1 / 60, world);
      if (gaveUp(a)) gave++;
      const turn = Math.sign(Math.round((a.turnRate ?? 0) * 2));
      if (turn !== 0) { if (was !== 0 && turn !== was) flips++; was = turn; }
      expect(Math.max(Math.abs(a.x), Math.abs(a.z))).toBeLessThan(2.8);
    }
    expect(gave).toBeGreaterThan(0);
    expect(flips).toBeLessThan(40); // less than once a second
  });

  it('walks out of what came to stand where it was', () => {
    const tree = post(0.1, 0, 0.8), a = at(0, 0), world = land([tree]);
    let step = 0;
    for (let i = 0; i < 240; i++) { const { x, z } = a; move(a, MOVERS.deer, { way: 0, speed: 0 }, 1 / 60, world); step = Math.max(step, Math.hypot(a.x - x, a.z - z)); }
    expect(gapTo(tree, a.x, a.z)).toBeGreaterThan(MOVERS.deer.r);
    expect(step).toBeLessThan(0.05); // walked, not thrown
  });

  it('climbs what it can, and stays off cliffs', () => {
    const hill = land([], { groundAt: (_x, z) => Math.max(0, Math.min(6, (z - 5) * 0.6)) }), cliff = land([], { groundAt: (_x, z) => (z > 5 ? 6 : 0) });
    const up = at(0, 0); expect(go(up, MOVERS.deer, 0, 20, hill, {}, 40).there).toBe(true); expect(up.y).toBeCloseTo(6, 1);
    const foot = at(0, 0); go(foot, MOVERS.deer, 0, 20, cliff, {}, 20); expect(foot.z).toBeLessThan(5.1); expect(foot.y).toBe(0);
    const edge = Object.assign(at(0, 12, Math.PI), { y: 6 }); go(edge, MOVERS.deer, 0, 0, cliff, { speed: 9, quick: true }, 10); expect(edge.z).toBeGreaterThan(4.9);
  });

  it('eases herd mates apart, without a jump', () => {
    const a = at(0, 0), b = at(0.2, 0), mates = [a, b], world = land([]);
    for (let i = 0; i < 180; i++) for (const m of mates) { const x = m.x; move(m, MOVERS.deer, { way: 0, speed: 0, mates }, 1 / 60, world); expect(Math.abs(m.x - x)).toBeLessThan(0.03); }
    expect(b.x - a.x).toBeGreaterThan(MOVERS.deer.room * 1.9);
  });

  it('goes round one of its own that stands in its way, and the one that lies is not nudged', () => {
    const a = at(0, 0), b = at(0, 6), mates = [a, b], world = land([]);
    let near = Infinity;
    const r = go(a, MOVERS.deer, 0, 14, world, { mates }, 20, 1 / 60, () => { near = Math.min(near, Math.hypot(a.x - b.x, a.z - b.z)); move(b, MOVERS.deer, { way: 0, speed: 0, mates, still: true }, 1 / 60, world); });
    expect(r.there).toBe(true);
    expect(near).toBeGreaterThan(0.9);
    expect([b.x, b.z]).toEqual([0, 6]);
  });

  it('sees a boulder on a slope, from below it and from above', () => {
    const slope = { groundAt: (_x: number, z: number) => z };
    for (const [from, to] of [[0, 14], [14, 0]]) {
      const rock = post(0.1, 7, 1.1, 7.7, 6.7), a = Object.assign(at(0, from, from ? Math.PI : 0), { y: from });
      let near = Infinity;
      expect(go(a, MOVERS.deer, 0, to, land([rock], slope), { speed: 7, quick: true }, 20, 0.05, () => { if (!a.air) near = Math.min(near, gapTo(rock, a.x, a.z)); }).there).toBe(true);
      expect(near).toBeGreaterThan(0);
    }
  });

  it('steps through a tongue of water, and wades no deeper than its kind does', () => {
    const wet = (z: number): boolean => z > 5 && z < 5.25, brook = { waterAt: (_x: number, z: number) => (wet(z) ? 4.5 : null) };
    expect(go(at(0, 0), MOVERS.deer, 0, 10, land([], brook), {}, 30).there).toBe(true);
    const ford = land([], { depthAt: (_x, z) => (z > 5 && z < 8 ? 0.2 : -1) });
    expect(go(at(0, 0), MOVERS.deer, 0, 12, ford).there).toBe(true);
    const hare = at(0, 0);
    go(hare, MOVERS.hare, 0, 12, ford);
    expect(hare.z).toBeLessThan(5);
  });

  it('flees along open ground, not into a wall or a lake', () => {
    const lake = land([], { waterAt: (x) => (x > 8 ? 0 : null) }), away = wayFrom(lake, 0, 0, { x: -10, z: 0 }, 40);
    expect(Math.sin(away.way) * away.far).toBeLessThan(9); expect(away.far).toBeGreaterThan(25);
    expect(wayFrom(land([]), 0, 0, { x: -10, z: 0 }, 40).way).toBeCloseTo(Math.PI / 2);
  });

  it('finds the nearest place to stand', () => {
    const world = land([post(0, 0, 1)]), p = freeSpot(world, 0, 0, 0.5, 5)!;
    expect(isFree(world, p.x, p.z, 0.5)).toBe(true); expect(Math.hypot(p.x, p.z)).toBeLessThan(2.6);
    expect(freeSpot(land([], { waterAt: () => 1 }), 0, 0)).toBeNull();
  });

  it('a school turns along the bank in a bend, not by corners', () => {
    const rand = mulberry32(5), pond = land([], { groundAt: (x, z) => (Math.hypot(x, z) < 12 ? 0 : 6), waterAt: (x, z) => (Math.hypot(x, z) < 12 ? 4.5 : null) });
    const g: Group = { kind: 'fish', state: 'swim', timer: 0, tx: 0, ty: 0, tz: 0, members: [0, 1, 2, 3].map((i) => makeAgent(i, 3, 0, 0, rand)) };
    for (let i = 0; i < 60 * 90; i++) {
      const was = g.members.map((a) => a.yaw);
      updateFish(g, 1 / 60, { x: 200, y: 4, z: 0 }, pond, rand);
      g.members.forEach((a, k) => {
        expect(Math.hypot(a.x, a.z)).toBeLessThan(12.01);
        expect(Math.abs(Math.atan2(Math.sin(a.yaw - was[k]), Math.cos(a.yaw - was[k])))).toBeLessThan(0.12);
      });
    }
  });
});

describe('everybody through the wood', () => {
  for (const kind of ['deer', 'boar', 'hare', 'fox', 'wolf', 'rootling'] as const) it(`${kind}: in nothing, in no water, up no cliff, without spinning`, () => {
    for (const [seed, dt] of [[1, 1 / 60], [2, 0.05]]) {
      const t = runThrough(kind, seed, 120, dt), of = (n: number) => n / t.seconds;
      expect(of(t.inside)).toBeLessThan(0.0005);
      expect(t.wet).toBe(0);
      expect(of(t.spun)).toBeLessThan(0.001);
      expect(of(t.slid)).toBeLessThan(0.005);
      expect(t.steps + t.cliffs).toBeLessThan(3);
      // Wolves wait their turn in the file; nobody else stands where it wants to go.
      expect(of(t.stuck)).toBeLessThan(kind === 'wolf' ? 0.12 : 0.02);
    }
  });

  it('a flock flies round the trunks and mostly round the crowns, and through no bough', () => {
    const count = (dodges: boolean): { trunk: number; crown: number; bough: number } => {
      const out = { trunk: 0, crown: 0, bough: 0 };
      for (const seed of [3, 4, 5]) {
        const rand = mulberry32(seed), { world, solids } = makeWood(seed, 400), trees = solids.filter((s) => s.top - s.low > 5);
        for (const s of trees) { s.crown = { r: 2, low: s.low + 5, top: s.low + 11 }; s.boughs = new Float32Array([s.ax, s.low, s.az, s.ax, s.low + 10, s.az, s.r * 0.7, s.ax, s.low + 6, s.az, s.ax + 1.7, s.low + 7.5, s.az, 0.3]); }
        if (!dodges) world.solids = undefined;
        const g: Group = { kind: 'bird', state: 'fly', timer: 1e9, tx: 40, ty: 0, tz: 40, members: [0, 1, 2].map((i) => makeAgent(i, 18, 0, 0, rand)) };
        for (let i = 0; i < 60 * 90; i++) {
          // Back and forth among the stems and the boughs.
          if (i % 360 === 0) { g.tx = -g.tx; if (i % 720 === 0) g.tz = -g.tz; g.ty = world.groundAt(g.tx, g.tz) + 4 + (i % 5); g.timer = 1e9; }
          updateBirds(g, 1 / 60, { x: 190, y: 14, z: 190 }, world, rand);
          for (const a of g.members) for (const s of trees) {
            const d = gapTo(s, a.x, a.z), k = Math.max(0, Math.min(1, ((a.x - s.ax) * 1.7 + (a.y - s.low - 6) * 1.5) / (1.7 * 1.7 + 1.5 * 1.5)));
            if (Math.hypot(a.x - s.ax - 1.7 * k, a.y - s.low - 6 - 1.5 * k, a.z - s.az) < 0.3) out.bough++;
            if (d < 0 && a.y < s.top && a.y > s.low) out.trunk++;
            else if (d + s.r < s.crown!.r && a.y > s.crown!.low && a.y < s.crown!.top) out.crown++;
          }
        }
      }
      return out;
    };
    const before = count(false), now = count(true);
    expect(before.trunk).toBeGreaterThan(20);
    expect(now.trunk, `${JSON.stringify(before)} ${JSON.stringify(now)}`).toBeLessThan(before.trunk * 0.25);
    expect(now.crown, `${JSON.stringify(before)} ${JSON.stringify(now)}`).toBeLessThan(before.crown * 0.5);
    expect(before.bough).toBeGreaterThan(5);
    expect(now.bough).toBe(0);
  });
});
