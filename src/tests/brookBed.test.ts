import { beforeAll, describe, expect, it } from 'vitest';
import { initializeNoise } from '@core/math/noise';
import { useLogStore } from '@/state/LogStore';
import { builtGround } from '@features/building/logic/builtGround';
import { growTree } from '@features/flora/trees/treeGrowth';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { bedOfBrook, depthAt, PER_METRE, speedAt } from '@features/terrain/logic/brookBed';
import { findBrooks, slimmed, STRIDE, type Brook } from '@features/terrain/logic/brooks';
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

describe('old worlds and builds', () => {
  it('a brook somebody already lives by stays slim', () => {
    const brook: Brook = { id: 'a', points: new Float32Array([1, 2, 0.5, 3, 4, 1.8]) }, thin = slimmed(brook).points;
    expect([...thin.slice(0, 2), ...thin.slice(3, 5)]).toEqual([1, 2, 3, 4]);
    expect(thin[2]).toBeCloseTo(0.3); expect(thin[5]).toBeCloseTo(0.9);
    expect(brook.points[5]).toBeCloseTo(1.8);
  });
  it('knows where something is built, and when that changes', () => {
    const at = (state: 'placed' | 'loose') => useLogStore.setState({ logs: { a: { id: 'a', kind: 'log', state, length: 3, radius: 0.2, bark: '#5b4a38', position: [10, 5, 10], rotation: [0, 0, 0, 1] } } });
    at('loose'); const before = builtGround.version;
    expect(builtGround.near(10, 10, 1.8)).toBe(false);
    at('placed');
    expect(builtGround.version).not.toBe(before);
    expect(builtGround.near(11, 10, 1.8)).toBe(true); expect(builtGround.near(13, 10, 1.8)).toBe(false);
  });
  it('a gum stands over its stump as an oak does', () => {
    for (let v = 0; v < 3; v++) {
      const { wood } = growTree(TreeType.GUM, v, 'high'), p = wood.positions; let x = 0, z = 0, n = 0;
      for (let i = 0; i < p.length; i += 3) if (p[i + 1] > 0.35 && p[i + 1] < 0.9 && Math.hypot(p[i], p[i + 2]) < 0.8) { x += p[i]; z += p[i + 2]; n++; }
      expect(n).toBeGreaterThan(5); expect(Math.hypot(x / n, z / n)).toBeLessThan(0.17);
    }
  });
});
