import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeNoise } from '@core/math/noise';
import { WATER_LEVEL } from '@/constants';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { treesRound } from '@features/terrain/logic/stoneRings';
import { findHeart, HEART } from '@features/heart/heartPlace';
import { shapeHeart, VOICES, type Wood } from '@features/heart/heartShape';
import { computeVitality, QUEST_LINE } from '@features/grove/questLine';
import { useGroveStore } from '@state/GroveStore';

const enter = (seed: number, type: WorldType) => { BiomeManager.reinitialize(seed); initializeNoise(seed); BiomeManager.setWorldType(type); };

describe('where the Heart stands', () => {
  afterEach(() => enter(1337, WorldType.DEFAULT));

  it('has a place in every land, within reach, dry, level and clear of trees', () => {
    for (const type of [WorldType.DEFAULT, WorldType.FROZEN, WorldType.LUSH, WorldType.CHAOS, WorldType.SKY_ISLANDS]) for (const seed of [3, 1337]) {
      enter(seed, type);
      const at = findHeart();
      expect(at, `${type} ${seed}`).not.toBeNull();
      const far = Math.hypot(at!.x - 16, at!.z - 16);
      expect(far).toBeGreaterThan(HEART.from - 15);
      expect(far).toBeLessThan(HEART.to + 15);
      expect(at!.y).toBe(TerrainService.getHeightAt(at!.x, at!.z));
      if (type !== WorldType.SKY_ISLANDS) { expect(at!.y).toBeGreaterThan(WATER_LEVEL + 1); expect(treesRound(at!.x, at!.z, 7, 1)).toBe(0); }
      expect(findHeart()).toEqual(at);
    }
  }, 60_000);

  it('keeps away from what the player has left', () => {
    enter(1337, WorldType.DEFAULT);
    const first = findHeart()!, other = findHeart([{ x: first.x + 5, z: first.z }])!;
    expect(Math.hypot(other.x - first.x - 5, other.z - first.z)).toBeGreaterThanOrEqual(HEART.builds);
  });
});

describe('the body of the Heart', () => {
  const slope = (x: number) => x * 0.12, shape = shapeHeart(77, slope);
  const whole = (w: Wood) => {
    const n = w.positions.length / 3;
    for (const a of [w.positions, w.normals, w.uvs, w.depth, w.born]) expect(a.every(Number.isFinite)).toBe(true);
    expect(w.indices.every((i) => i < n)).toBe(true);
    expect(w.born.length).toBe(n * 4);
    return new Set(Array.from({ length: n }, (_, i) => w.born[i * 4]));
  };

  it('is whole at both levels of detail, with wood of all seven voices', () => {
    for (const w of [shape.near, shape.far]) expect([...whole(w)].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(shape.far.indices.length).toBeLessThan(shape.near.indices.length / 3);
  });

  it('is a giant, and its roots end in the ground they stand on', () => {
    let top = 0;
    for (let i = 1; i < shape.near.positions.length; i += 3) top = Math.max(top, shape.near.positions[i]);
    expect(top).toBeGreaterThan(24);
    expect(top).toBeLessThan(48);
    for (let v = 0; v < VOICES; v++) expect(shape.roots[v * 3 + 1]).toBeCloseTo(slope(shape.roots[v * 3]), 1);
  });

  it('faces outward', () => {
    // The triangles and the light agree which side is out.
    const { positions: p, normals: n, indices: ix } = shape.near;
    let right = 0;
    for (let t = 0; t < ix.length; t += 3) {
      const [a, b, c] = [ix[t] * 3, ix[t + 1] * 3, ix[t + 2] * 3], u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
      if ((u[1] * v[2] - u[2] * v[1]) * n[a] + (u[2] * v[0] - u[0] * v[2]) * n[a + 1] + (u[0] * v[1] - u[1] * v[0]) * n[a + 2] >= 0) right++;
    }
    expect(right / (ix.length / 3)).toBeGreaterThan(0.97);
  });

  it('is the same tree every time', () => { expect(shapeHeart(77, slope).near.positions).toEqual(shape.near.positions); });
});

describe('its waking', () => {
  beforeEach(() => { useGroveStore.getState().bindWorld(4242); useGroveStore.setState({ heart: { lit: [], woken: 0 } }); });

  it('takes each root once, wakes with the seventh, and is kept', () => {
    const g = useGroveStore.getState;
    for (let v = 0; v < VOICES - 1; v++) expect(g().lightRoot(v)).toBe(false);
    expect(g().lightRoot(2)).toBe(false);
    expect(g().heart.lit.length).toBe(VOICES - 1);
    expect(g().lightRoot(6)).toBe(true);
    expect(g().heart.woken).toBe(0);
    g().wakeHeart();
    const { woken } = g().heart;
    expect(woken).toBeGreaterThan(0);
    g().wakeHeart();
    expect(g().heart.woken).toBe(woken);
    expect(g().progression.stats.heartWoken).toBe(1);
  });

  it('is the last path but the endless ones, and gives the land its colour back', () => {
    expect(QUEST_LINE[QUEST_LINE.length - 1].id).toBe('the-heart');
    const stats = { ...useGroveStore.getState().progression.stats, hollowsRestored: 7 };
    expect(computeVitality({ ...stats, heartWoken: 1 })).toBe(1);
  });
});
