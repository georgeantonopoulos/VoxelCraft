import { describe, expect, it } from 'vitest';
import { aloft, landings, splashOf } from '@features/water/splash';
import { Stirs, lifted } from '@features/water/stirs';
import { speedHere, speedInNature } from '@features/water/waveMath';

const seeded = () => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; };

describe('waves of the live water', () => {
  it('run about as fast as real ones, of every length and in every depth', () => {
    for (const depth of [0.1, 0.3, 1, 3, 10]) for (const long of [0.4, 0.8, 1.6, 3, 6]) {
      const k = (2 * Math.PI) / long, off = speedHere(k, depth) / speedInNature(k, depth);
      expect(off, `${long} m long, ${depth} m deep`).toBeGreaterThan(0.75);
      expect(off, `${long} m long, ${depth} m deep`).toBeLessThan(1.32);
    }
  });
  it('long ones outrun short ones in deep water, and slow down in the shallows', () => {
    const k = (m: number) => (2 * Math.PI) / m;
    expect(speedHere(k(4), 5)).toBeGreaterThan(1.8 * speedHere(k(0.6), 5));
    expect(speedHere(k(4), 0.15)).toBeLessThan(0.6 * speedHere(k(4), 5));
  });
});

describe('what stirs it', () => {
  const step = (s: Stirs) => s.gather(1 / 60, 0, 0, 0, 0, 24);
  it('who stands still leaves it calm, who moves does not', () => {
    const s = new Stirs();
    s.body('a', 12, 12, 1, 0.3); step(s);
    s.body('a', 12, 12, 1, 0.3); expect(step(s).stirred).toBe(false);
    s.body('a', 12.03, 12, 1, 0.3); expect(step(s).stirred).toBe(true);
  });
  it('stirs the drifting water of a river by standing in it', () => {
    const s = new Stirs();
    s.body('a', 12, 12, 1, 0.3); s.gather(1 / 60, 0, 0, 0, 0, 24);
    s.body('a', 12, 12, 1, 0.3); expect(s.gather(1 / 60, 0.02, 0, 0, 0, 24).stirred).toBe(true);
  });
  it('who is carried off does not drag a wall of water along, and who has left is forgotten', () => {
    const s = new Stirs();
    s.body('a', 5, 5, 1, 0.3); step(s);
    s.body('a', 15, 15, 1, 0.3);
    const o = step(s);
    expect([o.was[0], o.was[1]]).toEqual([15, 15]);
    for (let i = 0; i < 30; i++) step(s);
    expect(s.out.bodies).toBe(0);
  });
  it('a drop falls once, when its time has come, and never more than there is room for', () => {
    const s = new Stirs();
    s.drop(3, 3, 0.1, 0.05, 0.1);
    expect(step(s).falls).toBe(0);
    let n = 0; for (let i = 0; i < 20; i++) n += step(s).falls;
    expect(n).toBe(1);
    for (let i = 0; i < 150; i++) s.drop(3, 3, 0.1, 0.05);
    expect(step(s).falls).toBe(12);
  });
  it('lifts no more than the water bears', () => { expect(lifted(-1)).toBe(0); expect(lifted(50)).toBeLessThan(0.18); });
});

describe('a splash', () => {
  it('leaves outwards and upwards, and more of it the harder the blow', () => {
    const small = splashOf(0, 4.5, 0, 0.3, 0, undefined, seeded()), big = splashOf(0, 4.5, 0, 2, 0, undefined, seeded());
    expect(big.length).toBeGreaterThan(small.length * 2);
    for (const d of big) { expect(d.vy).toBeGreaterThan(0); expect(d.x * d.vx + d.z * d.vz).toBeGreaterThanOrEqual(0); expect(aloft(d)).toBeLessThan(1.2); }
  });
  it('its drops ring the water where they come down', () => {
    const into: number[][] = [];
    const drops = splashOf(0, 4.5, 0, 1, 5, undefined, seeded());
    landings(drops, 5, { drop: (x, z, _r, _h, later = 0) => { into.push([x, z, later]); } });
    expect(into).toHaveLength(14);
    for (const [x, z, later] of into) { expect(Math.hypot(x, z)).toBeLessThan(2.5); expect(later).toBeGreaterThan(0); }
  });
  it('froth leaves no mark, however large, and takes no place of a drop', () => {
    const drops = splashOf(0, 4.5, 0, 1, 5, undefined, seeded()), marks = (all: typeof drops) => { const out: number[][] = []; landings(all, 5, { drop: (x, z, r, h, later = 0) => { out.push([x, z, r, h, later]); } }, 5); return out; };
    const froth = drops.map((d) => ({ ...d, size: 0.03, froth: true }));
    expect(marks([...froth, ...drops])).toEqual(marks(drops));
    expect(marks(froth)).toHaveLength(0);
  });
});
