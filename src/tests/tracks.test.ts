import { describe, expect, it } from 'vitest';
import { Feet, GAITS, TRACKS, Tracks } from '@features/terrain/logic/tracks';
import { mulberry32 } from './random';

const field = (ground: (x: number, z: number) => number | null = () => 20) => { const t = new Tracks(ground, 4.5); t.follow(0, 0); return t; };
const pass = (t: Tracks, seconds: number) => { for (let s = 0; s < seconds; s += 2) t.update(2); };

describe('tracks', () => {
  it('a print lies where the foot came down, also just over the edge of its square', () => {
    const t = field();
    expect(t.press('boot', -3.05, 20, 7.5, 0, 1)).toBe(true);
    for (const x of [-3.05, -2.95]) {
      const [p] = t.at(x, 7.5);
      expect(p.kind).toBe('boot');
      expect(p.x).toBeCloseTo(-3.05, 1);
      expect(p.z).toBeCloseTo(7.5, 1);
    }
    expect(t.at(-1.5, 7.5)).toEqual([]);
  });

  it('nothing is printed on grass, in the air or in a cave below', () => {
    expect(field(() => null).press('boot', 0, 20, 0, 0, 1)).toBe(false);
    expect(field().press('boot', 0, 23, 0, 0, 1)).toBe(false);
    expect(field().press('boot', 0, 20.8, 0, 0, 1)).toBe(false); // on a floor over it
    expect(field().press('boot', 0, 9, 0, 0, 1)).toBe(false);
  });

  it('the wind fills them, the waves sooner', () => {
    const high = field(), low = field(() => 4.8);
    high.press('wolf', 0.5, 20, 0.5, 1, 0); low.press('wolf', 0.5, 4.8, 0.5, 1, 0);
    pass(high, 40); pass(low, 40);
    expect(high.at(0.5, 0.5)[0].depth).toBeGreaterThan(0.9);
    expect(low.at(0.5, 0.5)).toEqual([]);
    pass(high, TRACKS.fill);
    expect(high.at(0.5, 0.5)).toEqual([]);
  });

  it('go with ground that is dug away', () => {
    let h = 20;
    const t = field(() => h);
    t.press('boot', 0.5, 20, 0.5, 1, 0);
    h = 19;
    pass(t, 2);
    expect(t.at(0.5, 0.5)).toEqual([]);
  });

  it('stay while the walker goes on, and never show again on the other side of the map', () => {
    const t = field();
    t.press('boot', 30.5, 20, 0.5, 1, 0);
    t.follow(60, 0);
    expect(t.at(30.5, 0.5)).toHaveLength(1);
    t.follow(130, 0);
    expect(t.at(30.5, 0.5)).toEqual([]);
    expect(t.at(158.5, 0.5)).toEqual([]);
  });

  it('a trodden square keeps the last ones, the full ones first', () => {
    const t = field();
    for (let i = 0; i < 20; i++) { t.press('boot', 0.5, 20, 0.3 + i * 0.02, 0, 1, 1); pass(t, 2); }
    const held = t.at(0.5, 0.5);
    expect(held.length).toBe(6);
    expect(Math.max(...held.map((p) => p.z))).toBeCloseTo(0.68, 1);
    // No empty place before a full one.
    const alphas = Array.from({ length: 6 }, (_, k) => (t.texture.image.data as Uint8Array)[(k * 128 * 128) * 4 + 3]);
    expect(alphas.every((a) => a > 0)).toBe(true);
  });

  it('no print is ever cut in half, on trodden ground or beside grass', () => {
    const rand = mulberry32(5);
    for (const t of [field(), field((x) => (x < 1 ? null : 20))]) {
      for (let i = 0; i < 400; i++) { t.press('boot', rand() * 4, 20, rand() * 1.4, 0, 1); if (i % 9 === 0) pass(t, 2); }
      const squares = [...Array(7)].flatMap((_, i) => [...Array(5)].map((__, j) => [i - 1, j - 1]));
      const prints = squares.flatMap(([x, z]) => t.at(x + 0.5, z + 0.5).map((p) => ({ ...p, sx: x, sz: z })));
      expect(prints.length).toBeGreaterThan(20);
      for (const p of prints) {
        // Every square it reaches well into holds it too.
        for (const [ox, oz] of [[0.15, 0], [-0.15, 0], [0, 0.15], [0, -0.15]]) {
          expect(t.at(p.x + ox, p.z + oz).some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.02)).toBe(true);
        }
      }
    }
  });

  it('a deer goes left and right of its line, a hare leaps, a jump over the map prints nothing', () => {
    const t = field(), deer = new Feet(GAITS.deer);
    for (let x = 0; x < 8; x += 0.05) deer.walk(t, x, 20, 0.5, 1);
    const seen = new Map<string, number>();
    for (let x = 0; x < 8; x++) for (const p of t.at(x + 0.5, 0.5)) seen.set(p.x.toFixed(1), p.z);
    expect(seen.size).toBeGreaterThanOrEqual(10);
    expect(new Set([...seen.values()].map((z) => z > 0.5)).size).toBe(2);
    const h = field(), hare = new Feet(GAITS.hare);
    hare.walk(h, 0, 20, 0.5, 2); hare.walk(h, 1.2, 20, 0.5, 2);
    expect(new Set([...h.at(1.2, 0.5), ...h.at(0.9, 0.5)].map((p) => p.kind))).toEqual(new Set(['hareHind', 'hareFore']));
    const far = field();
    hare.walk(far, 40, 20, 0.5, 2);
    expect(far.at(40, 0.5)).toEqual([]);
  });
});
