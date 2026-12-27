import { beforeAll, describe, expect, it } from 'vitest';
import { initializeNoise } from '@core/math/noise';
import { bedOfBrook, depthAt, PER_METRE, speedAt } from '@features/terrain/logic/brookBed';
import { findBrooks, STRIDE, type Brook } from '@features/terrain/logic/brooks';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { gumShare } from '@features/terrain/logic/treePlacement';
import { metresToRiver } from '@features/terrain/logic/terrainShape';

describe('the bed of a brook', () => {
  let found: Brook[] = [];
  beforeAll(() => { initializeNoise(1337); BiomeManager.reinitialize(1337); for (let i = 0; i < 6 && !found.length; i++) found = [...findBrooks(i, 0), ...findBrooks(-i, -1)]; }, 60_000);

  it('has stones that lie in its water, at most a few to a metre, the same every time', () => {
    expect(found.length).toBeGreaterThan(0);
    for (const brook of found) {
      const bed = bedOfBrook(brook), n = brook.points.length / STRIDE;
      expect(bed.steep.length).toBe(n);
      expect(bed.stones.length).toBeGreaterThan(n * 0.2);
      expect(bed.stones.length).toBeLessThanOrEqual(PER_METRE * n);
      for (const s of bed.stones) for (const v of Object.values(s)) expect(Number.isFinite(v)).toBe(true);
      for (const c of bed.calm) { expect(c).toBeGreaterThanOrEqual(0); expect(c).toBeLessThanOrEqual(1); }
      expect(bedOfBrook(brook)).toBe(bed);
    }
  });

  it('stands deep and slow in its pools, and runs where it is steep', () => {
    expect(depthAt(1, 1)).toBeGreaterThan(depthAt(1, 0));
    expect(speedAt(0.2, 0)).toBeGreaterThan(speedAt(0.02, 1));
  });

  it('gums line the rivers of mild land and stay out of the cold', () => {
    let bank = 0, far = 0, banks = 0, fars = 0;
    for (let x = -2000; x < 2000; x += 40) for (let z = -400; z < 400; z += 40) {
      expect(gumShare(x, z, -0.3)).toBe(0);
      const d = metresToRiver(x, z), g = gumShare(x, z, 0.3);
      if (d < 18) { bank += g; banks++; } else if (d > 80) { far += g; fars++; }
    }
    expect(bank / banks).toBeGreaterThan(0.55);
    expect(far / fars).toBeLessThan(0.35);
  });
});
