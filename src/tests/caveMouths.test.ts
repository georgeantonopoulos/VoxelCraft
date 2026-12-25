import { beforeAll, describe, expect, it } from 'vitest';
import { WATER_LEVEL } from '@/constants';
import { initializeNoise } from '@core/math/noise';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { findMouth, leadsOn, MOUTH, type CaveAt, type CaveMouth } from '@features/terrain/logic/caveMouths';
import { columnInfo } from '@features/terrain/logic/terrainShape';
import { caveSdfAt } from '@features/terrain/logic/terrainService';

const world = (seed: number): void => { initializeNoise(seed); BiomeManager.reinitialize(seed); BiomeManager.setWorldType(WorldType.DEFAULT); };
const caveAt: CaveAt = (x, y, z, c) => caveSdfAt(x, y, z, c.temp, c.humid, c.erosion);
const search = (n: number): CaveMouth[] => {
  const out: CaveMouth[] = [];
  for (let z = -n; z < n; z++) for (let x = -n; x < n; x++) { const m = findMouth(x, z, caveAt); if (m) out.push(m); }
  return out;
};

describe('cave mouths', () => {
  const all: CaveMouth[] = [];
  beforeAll(() => { for (const seed of [1337, 7, 4242]) { world(seed); all.push(...search(5)); } world(4242); }, 240000);

  it('exist, and are something to look for', () => {
    expect(all.length).toBeGreaterThan(6);
    expect(all.length).toBeLessThan(300 * 0.4);
  });

  it('stand dry at the foot of a face, and lead down to a tunnel one can walk to', () => {
    for (const m of all) {
      expect(m.y).toBeGreaterThan(WATER_LEVEL + MOUTH.dry - 0.01);
      expect(Math.hypot(m.inX, m.inZ)).toBeCloseTo(1, 5);
      const level = Math.hypot(m.end.x - m.x, m.end.z - m.z);
      expect(level).toBeLessThan(MOUTH.far + 0.01);
      expect((m.y + 1.2 - m.end.y) / level).toBeLessThan(MOUTH.steep + 0.01);
    }
  });

  it('never open into a mere pocket', () => {
    const pocket: CaveAt = (x, y, z) => Math.hypot(x, y + 20, z) - 12, tunnel: CaveAt = (_x, y, z) => Math.hypot(y + 20, z) - 4;
    expect(leadsOn({ x: 0, y: -20, z: 0 }, pocket)).toBe(false);
    expect(leadsOn({ x: 0, y: -20, z: 0 }, tunnel)).toBe(true);
  });

  it('are the same every time, with rock over their end', () => {
    const [m] = search(5);
    expect(m).toBeDefined();
    const [ix, iz] = m.id.split(',').map(Number);
    expect(findMouth(ix, iz, caveAt)).toEqual(m);
    expect(columnInfo(m.end.x, m.end.z).height - m.end.y).toBeGreaterThanOrEqual(MOUTH.cover);
  }, 120000);
});
