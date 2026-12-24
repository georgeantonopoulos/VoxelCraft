import { beforeAll, describe, expect, it } from 'vitest';
import { WATER_LEVEL } from '@/constants';
import { initializeNoise } from '@core/math/noise';
import { PLACE_PAGES } from '@features/grove/journal';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { findRing, RING, ringMood, type StoneRing } from '@features/terrain/logic/stoneRings';
import { columnInfo } from '@features/terrain/logic/terrainShape';
import { rollTreeCell, TREE_CELL } from '@features/terrain/logic/treePlacement';

const world = (seed: number, type = WorldType.DEFAULT) => { initializeNoise(seed); BiomeManager.reinitialize(seed); BiomeManager.setWorldType(type); };
const search = (n: number): StoneRing[] => {
  const out: StoneRing[] = [];
  for (let z = -n; z < n; z++) for (let x = -n; x < n; x++) { const r = findRing(x, z); if (r) out.push(r); }
  return out;
};

describe('rings of standing stones', () => {
  let rings: StoneRing[];
  beforeAll(() => { world(1337); rings = search(3); });

  it('are something to walk to: some within reach, never everywhere', () => {
    expect(rings.length).toBeGreaterThan(5);
    expect(rings.length).toBeLessThan(28);
    expect(Math.min(...rings.map((r) => Math.hypot(r.x, r.z)))).toBeLessThan(900);
  });

  it('stand in the same place every time, and their number is their square', () => {
    const [ix, iz] = rings[0].id.split(',').map(Number);
    expect(findRing(ix, iz)).toEqual(rings[0]);
    for (const r of rings) expect(r.id).toBe(`${Math.floor(r.x / RING.cell)},${Math.floor(r.z / RING.cell)}`);
  });

  it('stand on dry, fairly level tops, with no tree among them', () => {
    for (const r of rings) {
      expect(r.stones.length).toBeGreaterThan(5);
      for (const s of r.stones) {
        expect(s.y).toBeGreaterThan(WATER_LEVEL + 2);
        expect(Math.abs(columnInfo(s.x, s.z).height - columnInfo(r.x, r.z).height)).toBeLessThan(RING.level + 0.5); // looked at in twelve places, not at every stone
      }
      for (let c = Math.floor(r.x / 32) - 1; c <= Math.floor(r.x / 32) + 1; c++) for (let d = Math.floor(r.z / 32) - 1; d <= Math.floor(r.z / 32) + 1; d++) {
        for (let lz = -2; lz < 34; lz += TREE_CELL) for (let lx = -2; lx < 34; lx += TREE_CELL) {
          const tree = rollTreeCell(c * 32 + lx, d * 32 + lz);
          if (tree) expect(Math.hypot(c * 32 + lx + tree.offX - r.x, d * 32 + lz + tree.offZ - r.z)).toBeGreaterThan(r.radius);
        }
      }
    }
  });

  it('are found in every land that has hills', () => {
    for (const type of [WorldType.LUSH, WorldType.FROZEN, WorldType.CHAOS]) { world(42, type); expect(search(3).length, type).toBeGreaterThan(3); }
    world(1337);
  });

  it('every line of their page can be earned', () => {
    const moods = [ringMood(-0.5, 0, false), ringMood(0.1, 0, false), ringMood(0.8, 0, true), ringMood(0.8, 1, true)];
    expect(moods).toEqual(['night', 'low', 'inside', 'rain']);
    for (const d of PLACE_PAGES.stones.deeds) expect(moods.some((state) => d.when({ state } as never)), d.id).toBe(true);
  });
});
