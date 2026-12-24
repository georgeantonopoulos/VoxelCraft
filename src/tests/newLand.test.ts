import { afterAll, describe, expect, it } from 'vitest';
import { WATER_LEVEL } from '@/constants';
import { initializeNoise } from '@core/math/noise';
import { dryGround } from '@features/player/startSpot';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { columnInfo } from '@features/terrain/logic/terrainShape';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { settleObjects } from '@state/worldObjectsPersistence';
import { ItemType, type ActivePhysicsItem } from '@/types';

const world = (seed: number): void => { initializeNoise(seed); BiomeManager.reinitialize(seed); };
afterAll(() => world(1337));

const SEEDS = Array.from({ length: 60 }, (_, i) => 1 + i * 7919 + i * i * 104729);

describe('a new land', () => {
  it('begins well inland, with dry ground a short walk away at most', () => {
    for (const seed of SEEDS) {
      world(seed);
      const height = (x: number, z: number) => TerrainService.getHeightAt(x, z);
      const p = dryGround(16, 16, height);
      expect(height(p.x, p.z), `seed ${seed}`).toBeGreaterThan(WATER_LEVEL + 0.7);
      expect(Math.hypot(p.x - 16, p.z - 16), `seed ${seed}`).toBeLessThan(80);
    }
  });

  it('has a coast of its own', () => {
    // Land or sea on a 4 km grid: two worlds should agree about as often as chance.
    const coast = SEEDS.slice(0, 12).map((seed) => {
      world(seed);
      const out: boolean[] = [];
      for (let z = -2000; z <= 2000; z += 200) for (let x = -2000; x <= 2000; x += 200) if (Math.hypot(x, z) > 700) out.push(BiomeManager.getClimate(x, z).continent > 0);
      return out;
    });
    let same = 0, n = 0;
    coast.forEach((a, i) => coast.slice(i + 1).forEach((b) => a.forEach((v, k) => { n++; if (v === b[k]) same++; })));
    expect(same / n).toBeLessThan(0.62);
  });

  it('has no river that runs in a ring', () => {
    const N = 200, S = 20;
    for (const seed of SEEDS.slice(0, 6)) {
      world(seed);
      const side = Array.from({ length: N * N }, (_, k) => columnInfo(((k % N) - N / 2) * S, (Math.floor(k / N) - N / 2) * S).river > 0);
      const seen = new Uint8Array(N * N);
      for (let k = 0; k < N * N; k++) {
        if (seen[k]) continue;
        // Land on one side of the rivers must reach the edge of the map; an island of it is a ring.
        const stack = [k]; seen[k] = 1; let edge = false, size = 0;
        while (stack.length) {
          const q = stack.pop()!, x = q % N, y = Math.floor(q / N); size++;
          if (x === 0 || y === 0 || x === N - 1 || y === N - 1) edge = true;
          for (const o of [x > 0 ? q - 1 : q, x < N - 1 ? q + 1 : q, y > 0 ? q - N : q, y < N - 1 ? q + N : q]) if (!seen[o] && side[o] === side[q]) { seen[o] = 1; stack.push(o); }
        }
        expect(edge || size <= 3, `seed ${seed}`).toBe(true);
      }
    }
  }, 60000);
});

describe('things left behind before the land changed', () => {
  it('stand on the new ground, out of the water', () => {
    const heightAt = (x: number) => (x < 0 ? 1 : 12);
    const item = { id: 'fire', type: ItemType.FIRE, position: [-10, 30, 4], velocity: [0, 0, 0], isAnchored: true } as unknown as ActivePhysicsItem;
    const out = settleObjects({ items: [item], entities: [{ id: 't', type: ItemType.TORCH, p: [5, 2, 5] }] }, { heightAt, dryAt: (x, z) => (x < 0 ? { x: 3, z } : { x, z }) });
    expect(out.items[0].position).toEqual([3, 12.12, 4]);
    expect(out.entities[0].p).toEqual([5, 12, 5]);
  });
});
