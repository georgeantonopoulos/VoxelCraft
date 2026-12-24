import { describe, expect, it } from 'vitest';
import { BATS, findWay, makeColony, takeWay, updateColony, type BatWorld, type Colony, type P3, type Perch, type Way } from '@features/caves/bats';

/** Flat land at 20 m; under it a hall from 4 to 14 m up, 24 m wide. `mouth`: a shaft at x 8..12 leads up out of it. */
const hall = (mouth: boolean, thick = 6) => (x: number, y: number, z: number): boolean => {
  if (y > 20) return false;
  if (Math.abs(x) < 12 && Math.abs(z) < 12 && y > 4 && y < 20 - thick) return false;
  return !(mouth && x > 7 && x < 12 && Math.abs(z) < 3 && y > 4);
};
const run = (g: Generator<void, Way | null>): Way | null => { for (;;) { const r = g.next(); if (r.done) return r.value; } };
const roost: P3 = { x: -6, y: 12.6, z: 0 };
const perches = (roof: number): Perch[] => Array.from({ length: 24 }, (_, i) => ({ x: -6 + (i % 6) * 0.2, y: roof, z: Math.floor(i / 6) * 0.2, nx: 0, ny: -1, nz: 0 }));

const world = (solid: BatWorld['solid'], over: Partial<BatWorld> = {}): BatWorld => {
  let n = 11;
  return { daylight: 1, rain: 0, solid, ground: () => 20, insects: () => 0.5, player: { x: 90, y: 20, z: 90, speed: 0 }, lamps: [], rand: () => (n = (n * 16807) % 2147483647) / 2147483647, ...over };
};
const live = (c: Colony, w: BatWorld, seconds: number, each?: () => void): void => { for (let t = 0; t < seconds; t += 1 / 60) { updateColony(c, 1 / 60, w); each?.(); } };
const colony = (w: BatWorld, thick = 6): Colony => makeColony(perches(20 - thick), run(findWay({ ...roost, y: 20 - thick - 1.4 }, w.solid, w.ground))!, w);

describe('bats', () => {
  it('find the way out through the air, and never through rock', () => {
    const solid = hall(true), found = run(findWay(roost, solid, () => 20))!;
    expect(found.crack).toBe(-1);
    expect(found.way.at(-1)!.y).toBeGreaterThan(20);
    for (let i = 1; i < found.way.length; i++) for (let t = 0; t <= 1; t += 0.05) {
      const a = found.way[i - 1], b = found.way[i];
      expect(solid(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t)).toBe(false);
    }
  });

  it('take a crack where a cave has no mouth, if its roof is thin, and none under water', () => {
    const found = run(findWay({ ...roost, y: 14.6 }, hall(false, 4), () => 20))!;
    expect(found.crack).toBeGreaterThan(0);
    expect(found.way[found.crack].y).toBeCloseTo(20.25, 1);
    expect(run(findWay({ ...roost, y: 14.6 }, hall(false, 4), () => 20, () => false))).toBeNull();
    expect(run(findWay({ x: -6, y: 6, z: 0 }, hall(false, 11), () => 20))).toBeNull();
  });

  it('sleep by day, each at its own place', () => {
    const w = world(hall(true)), c = colony(w);
    live(c, w, 60);
    for (const b of c.bats) { expect(b.state).toBe('asleep'); expect(b.fold).toBe(1); expect(b).toMatchObject({ x: b.perch.x, y: b.perch.y, z: b.perch.z }); }
  });

  it('stream out one after another at dusk, hunt, and are all home after dawn', () => {
    for (const [mouth, thick] of [[true, 6], [false, 4]] as const) {
      const w = world(hall(mouth, thick)), c = colony(w, thick);
      w.daylight = 0.2;
      live(c, w, 8);
      const gone = c.bats.filter((b) => b.state !== 'asleep').length;
      expect(gone).toBeGreaterThan(2);
      expect(gone).toBeLessThan(c.bats.length);
      live(c, w, BATS.outOver + 40);
      const at = c.way.at(-1)!;
      expect(c.bats.filter((b) => b.state === 'hunt').length, `mouth ${mouth}`).toBe(c.bats.length);
      live(c, w, 60, () => { for (const b of c.bats) { expect(b.y).toBeGreaterThan(20); expect(Math.hypot(b.x - at.x, b.z - at.z)).toBeLessThan(BATS.range + 25); } });
      w.daylight = 0.6;
      live(c, w, BATS.homeOver + 70);
      expect(c.bats.filter((b) => b.state === 'asleep').length, `mouth ${mouth}`).toBe(c.bats.length);
    }
  });

  it('take the opening somebody dug, from wherever they are, and never through rock', () => {
    const w = world(hall(false, 4)), c = colony(w, 4);
    expect(c.crack).toBeGreaterThan(0);
    const dig = (): void => {
      w.solid = hall(true, 4);
      takeWay(c, run(findWay({ ...roost, y: 14.6 }, w.solid, w.ground))!, w);
      expect(c.crack).toBe(-1);
    };
    w.daylight = 0;
    live(c, w, 9);
    dig();
    live(c, w, 100, () => { for (const b of c.bats) if (b.state !== 'asleep' && b.state !== 'land') expect(w.solid(b.x, b.y, b.z)).toBe(false); });
    expect(c.bats.every((b) => b.state === 'hunt')).toBe(true);
    // And the other way round: filled in again while they are coming home.
    w.daylight = 1;
    live(c, w, 8);
    w.solid = hall(false, 4);
    takeWay(c, run(findWay({ ...roost, y: 14.6 }, w.solid, w.ground))!, w);
    live(c, w, 150);
    expect(c.bats.filter((b) => b.state === 'asleep').length).toBe(c.bats.length);
  });

  it('stay in when it rains hard, and come home from a downpour', () => {
    const w = world(hall(true), { daylight: 0, rain: 1 }), c = colony(w);
    live(c, w, 60);
    expect(c.bats.every((b) => b.state === 'asleep')).toBe(true);
    w.rain = 0; live(c, w, 90);
    expect(c.bats.every((b) => b.state === 'hunt')).toBe(true);
    w.rain = 1; live(c, w, 110);
    expect(c.bats.every((b) => b.state === 'asleep')).toBe(true);
  });

  it('put up with someone quiet, take wing from someone rushing or with a light, and settle again', () => {
    const w = world(hall(true)), c = colony(w);
    Object.assign(w.player, { x: -5.5, y: 9.5, z: 0.3, speed: 0 });
    live(c, w, 20);
    expect(c.bats.every((b) => b.state === 'asleep')).toBe(true);
    w.lamps = [{ x: -5.5, y: 10.2, z: 0.3, held: true }];
    live(c, w, 12);
    expect(c.bats.filter((b) => b.state !== 'asleep').length).toBeGreaterThan(c.bats.length / 2);
    live(c, w, 5, () => { for (const b of c.bats) if (b.state === 'flit') expect(w.solid(b.x, b.y, b.z)).toBe(false); });
    w.lamps = []; w.player.x = 90;
    live(c, w, 60);
    expect(c.bats.every((b) => b.state === 'asleep')).toBe(true);
  });

  it('gather round a light at night, and are out already when met in the dark', () => {
    const w = world(hall(true), { daylight: 0 }), c = colony(w);
    expect(c.bats.every((b) => b.state === 'hunt')).toBe(true);
    const mouth = c.way.at(-1)!, lamp = { x: mouth.x + 10, y: 20.5, z: mouth.z };
    const close = (): number => { let n = 0; live(c, w, 60, () => { for (const b of c.bats) if (Math.hypot(b.x - lamp.x, b.z - lamp.z) < BATS.lamp) n++; }); return n; };
    const before = close();
    w.lamps = [lamp];
    expect(close()).toBeGreaterThan(before * 1.6);
  });
});
