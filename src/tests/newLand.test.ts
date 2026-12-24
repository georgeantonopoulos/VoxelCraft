import { afterAll, describe, expect, it } from 'vitest';
import { GEN_VERSION, WATER_LEVEL } from '@/constants';
import { initializeNoise } from '@core/math/noise';
import { dryGround } from '@features/player/startSpot';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { columnInfo } from '@features/terrain/logic/terrainShape';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { resettle } from '@state/resettle';
import type { LogData } from '@state/LogStore';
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

  it('starts inland on a coast of its own', () => {
    // Without a place of its own on the maps every world has 0 (the shoreline) near its start.
    const at = SEEDS.map((seed) => { world(seed); return BiomeManager.getClimate(0, 0).continent; });
    for (const [i, c] of at.entries()) expect(c, `seed ${SEEDS[i]}`).toBeGreaterThan(0.12);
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
  const log = (id: string, x: number, z: number, y = 20.7): LogData => ({ id, position: [x, y, z], rotation: [0, 0, 0, 1], length: 1.6, radius: 0.15, bark: '#5b4a38', state: 'placed', kind: 'log' });
  const thing = (id: string, position: [number, number, number], more = {}) => ({ id, type: ItemType.STONE, position, velocity: [0, 0, 0], ...more }) as unknown as ActivePhysicsItem;
  // Sea west of x = 0, level land at 12 m east of it.
  const heightAt = (x: number) => (x < 0 ? 0 : 12);
  const hut = [log('a', -40, 0), log('b', -36, 0), log('c', -40, 4), log('d', -36, 4)];

  it('move out of the water together: hut, fire, torch and player', () => {
    const out = resettle({
      logs: hut,
      objects: { items: [thing('fire', [-33, 20.2, 2], { type: ItemType.FIRE })], entities: [{ id: 't', type: ItemType.TORCH, p: [-38, 22, 0.5] }] },
      place: { x: -45, y: 20, z: 2, yaw: 1, gen: 1 },
    }, heightAt);
    const dx = out.logs[0].position[0] - hut[0].position[0], dz = out.logs[0].position[2] - hut[0].position[2];
    expect(out.moved).toBeGreaterThan(35);
    out.logs.forEach((l, i) => {
      expect(l.position[0] - hut[i].position[0]).toBeCloseTo(dx, 6);
      expect(l.position[2] - hut[i].position[2]).toBeCloseTo(dz, 6);
      expect(l.position[0]).toBeGreaterThan(0);
      expect(l.position[1]).toBeGreaterThan(12);
    });
    expect(out.objects.items[0].position[0]).toBeCloseTo(-33 + dx, 6);
    expect(out.objects.items[0].position[1]).toBeCloseTo(12.4, 6);
    expect(out.objects.entities[0].p[0]).toBeCloseTo(-38 + dx, 6);
    expect(out.place!.x).toBeCloseTo(-45 + dx, 6);
  });

  it('keep their height in a build: a torch on an upper floor stays up there', () => {
    const out = resettle({ logs: [log('a', 40, 0)], objects: { items: [], entities: [{ id: 't', type: ItemType.TORCH, p: [40.5, 23, 0] }] }, place: null }, heightAt);
    expect(out.moved).toBe(0);
    expect(out.objects.entities[0].p[1] - out.logs[0].position[1]).toBeCloseTo(23 - 20.7, 6);
  });

  it('leave a dry hut by the water, and its jetty, where they are', () => {
    const jetty = [log('j1', -1, 0), log('j2', -4, 0), log('j3', -7, 0)];
    const dry = [log('a', 2, 0), log('b', 6, 0), log('c', 2, 4), log('d', 6, 4)];
    const out = resettle({ logs: [...dry, ...jetty], objects: { items: [], entities: [] }, place: null }, heightAt);
    expect(out.moved).toBe(0);
    out.logs.forEach((l, i) => expect(l.position[0]).toBe([...dry, ...jetty][i].position[0]));
  });

  it('keep their height at the far end of a long wall log', () => {
    const lying: LogData = { ...log('w', 40, 0, 22), length: 3, rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2] };
    const out = resettle({ logs: [log('p', 40, 0), lying], objects: { items: [], entities: [{ id: 't', type: ItemType.TORCH, p: [41.9, 23, 0] }] }, place: null }, heightAt);
    expect(out.objects.entities[0].p[1] - out.logs[1].position[1]).toBeCloseTo(1, 6);
  });

  it('stay where they are when only the height changed', () => {
    const out = resettle({ logs: [], objects: { items: [thing('s', [50, 3, 5])], entities: [] }, place: null }, heightAt);
    expect(out.objects.items[0].position).toEqual([50, 12.4, 5]);
    expect(out.objects.gen).toBe(GEN_VERSION);
  });
});
