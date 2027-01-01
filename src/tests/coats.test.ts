import { describe, expect, it } from 'vitest';
import { coatOf, packCoat } from '@features/creatures/body/creatureBody';
import { SPECIES } from '@features/creatures/body/species';

describe('a coat of its own', () => {
  const seeds = Array.from({ length: 300 }, (_, i) => (i + 0.5) / 300);
  it('stays the same for one animal and differs between animals, lighter as often as darker', () => {
    expect(coatOf(0.37, [0.5, 1])).toEqual(coatOf(0.37, [0.5, 1]));
    const lights = seeds.map((s) => coatOf(s, [0.5, 1]).light);
    expect(Math.min(...lights)).toBeLessThan(0.72); expect(Math.max(...lights)).toBeGreaterThan(1.4);
    expect(lights.filter((l) => l > 1).length / lights.length).toBeCloseTo(0.5, 1);
  });
  it('is told to the shader in one whole number that a float holds, with room for "has it layers"', () => {
    for (const s of seeds) for (const k of Object.values(SPECIES)) {
      const c = coatOf(s, (k.look as { varies?: readonly [number, number] }).varies), n = packCoat(c);
      expect(Number.isInteger(n)).toBe(true); expect(n % 2).toBe(0); expect(Math.fround(n + 1)).toBe(n + 1);
      expect(((n / 2) % 64) / 63 * 2).toBeCloseTo(Math.min(2, c.light), 1);
      expect((Math.floor(n / 128) / 63 - 0.5) * 2).toBeCloseTo(c.warm, 1);
    }
  });
});
