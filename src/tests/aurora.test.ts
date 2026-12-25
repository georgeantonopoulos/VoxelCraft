import { describe, expect, it } from 'vitest';
import { AURORA, auroraAt, coldness, nightOf, nightPower } from '@features/environment/logic/aurora';

const nights = Array.from({ length: 400 }, (_, i) => i);
const best = (seed: number, night: number, overcast: number, cold: number): number =>
  Math.max(...Array.from({ length: 41 }, (_, i) => auroraAt(seed, night, i / 40, overcast, cold).strength));

describe('northern lights', () => {
  it('gives the same show for the same seed, night and hour', () => {
    expect(auroraAt(7, 3, 0.5, 0, 1)).toEqual(auroraAt(7, 3, 0.5, 0, 1));
    expect(nights.filter((n) => nightPower(7, n) === nightPower(8, n) && nightPower(7, n) > 0)).toHaveLength(0);
  });
  it('has nights without, weak ones and strong ones', () => {
    const p = nights.map((n) => nightPower(1337, n));
    const none = p.filter((v) => v === 0).length / p.length;
    expect(none).toBeGreaterThan(AURORA.quiet - 0.1);
    expect(none).toBeLessThan(AURORA.quiet + 0.1);
    expect(Math.max(...p)).toBeGreaterThan(0.95);
    expect(p.some((v) => v > 0 && v < 0.45)).toBe(true);
  });
  it('is never seen by day, at dusk or behind a closed sky', () => {
    nights.forEach((n) => {
      expect(auroraAt(1, n, 0, 0, 1).strength).toBe(0);
      expect(auroraAt(1, n, 1, 0, 1).strength).toBe(0);
      expect(auroraAt(1, n, 0.05, 0, 1).strength).toBe(0);
      expect(best(1, n, 1, 1)).toBe(0);
    });
    expect(nightOf(0).hour).toBe(0);
    expect(nightOf(Math.PI).hour).toBeCloseTo(0.5);
    expect(nightOf(Math.PI * 5)).toEqual({ night: 2, hour: expect.closeTo(0.5) });
  });
  it('is at most a rare faint glow low in the north over warm land', () => {
    const seen = nights.filter((n) => best(5, n, 0, 0) > 0);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.length / nights.length).toBeLessThan(0.15);
    seen.forEach((n) => {
      expect(best(5, n, 0, 0)).toBeLessThanOrEqual(AURORA.farGlow);
      expect(auroraAt(5, n, 0.5, 0, 0).reach).toBe(0);
    });
  });
  it('swells and dies away without a jump, wherever one walks', () => {
    for (let n = 0; n < 40; n++) for (let i = 0; i < 400; i++) {
      expect(Math.abs(auroraAt(3, n, i / 400, 0, 1).strength - auroraAt(3, n, (i + 1) / 400, 0, 1).strength)).toBeLessThan(0.05);
    }
    expect(coldness(-0.9)).toBe(1);
    expect(coldness(0.3)).toBe(0);
  });
});
