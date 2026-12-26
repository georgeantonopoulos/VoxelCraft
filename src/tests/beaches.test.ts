import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { initializeNoise } from '@core/math/noise';
import { WATER_LEVEL } from '@/constants';
import { beachMap as map } from '@features/terrain/logic/beachMap';
import { beachAt, beachTint, onPebbles, type Beach } from '@features/terrain/logic/beaches';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { columnInfo, metresToRiver } from '@features/terrain/logic/terrainShape';

/** Places on low open shores of the test world. */
const shores: { x: number; z: number; b: Beach }[] = [];

beforeAll(() => {
  initializeNoise(1337);
  BiomeManager.reinitialize(1337);
  for (let x = -2400; x <= 2400; x += 60) for (let z = -2400; z <= 2400; z += 60) {
    const b = beachAt(x, z);
    if (b.sea < 0.8) continue;
    const h = columnInfo(x, z).height;
    if (h > WATER_LEVEL && h < WATER_LEVEL + 2) shores.push({ x, z, b });
  }
});

describe('beaches', () => {
  it('are of several kinds, most of them sand', () => {
    expect(shores.length).toBeGreaterThan(40);
    const share = (f: (b: Beach) => boolean) => shores.filter((s) => f(s.b)).length / shores.length;
    expect(share((b) => b.pebble > 0.6)).toBeGreaterThan(0.05);
    expect(share((b) => b.pebble > 0.6)).toBeLessThan(0.4);
    expect(share((b) => b.pebble < 0.2 && b.tone < 0.25)).toBeGreaterThan(0.03);
    expect(share((b) => b.pebble < 0.2 && b.tone > 0.75)).toBeGreaterThan(0.03);
    expect(share((b) => b.pebble < 0.2 && b.tone > 0.35 && b.tone < 0.65)).toBeGreaterThan(0.03);
  });

  it('change slowly along the coast, and are the same whenever asked', () => {
    for (const { x, z, b } of shores) {
      expect(beachAt(x, z)).toEqual(b);
      const next = beachAt(x + 4, z);
      for (const k of ['pebble', 'tone', 'coarse', 'sea'] as const) {
        expect(b[k]).toBeGreaterThanOrEqual(0); expect(b[k]).toBeLessThanOrEqual(1);
        expect(Math.abs(next[k] - b[k]), `${k} at ${x},${z}`).toBeLessThan(0.25);
      }
    }
  });

  it('have no waves on rivers', () => {
    let seen = 0;
    for (let x = -1500; x <= 1500; x += 50) for (let z = -1500; z <= 1500; z += 50) {
      if (metresToRiver(x, z) > 14) continue;
      seen++;
      expect(beachAt(x, z).sea).toBe(0);
    }
    expect(seen).toBeGreaterThan(10);
  });

  it('reach the shaders through a map that follows the player and forgets the last world', () => {
    const off = (x: number, z: number) => {
      const b = beachAt((Math.floor(x / 16) + 0.5) * 16, (Math.floor(z / 16) + 0.5) * 16);
      return Math.max(...map.read(x, z).map((v, i) => Math.abs(v - [b.pebble, b.tone, b.coarse, b.sea][i])));
    };
    for (let f = 0; f < 200; f++) map.follow(500, -300);
    for (const [x, z] of [[500, -300], [100, 100], [900, -700]]) expect(off(x, z)).toBeLessThan(0.01);
    // Walking: the new edge comes in over some frames, wrapped round.
    for (let x = 500; x <= 1100; x += 8) for (let f = 0; f < 16; f++) map.follow(x, -300);
    for (const [x, z] of [[1100, -300], [1500, -300], [1600, 100], [700, -700]]) expect(off(x, z)).toBeLessThan(0.01);
    BiomeManager.reinitialize(99); initializeNoise(99);
    map.follow(1100, -300);
    expect(off(1100, -300)).toBeLessThan(0.01);
    BiomeManager.reinitialize(1337); initializeNoise(1337);
  });

  it('sound of stones where they are of stones, and leave high desert sand alone', () => {
    const stony = shores.find((s) => s.b.pebble > 0.9)!, sandy = shores.find((s) => s.b.pebble === 0)!;
    expect(onPebbles(stony.x, WATER_LEVEL + 1, stony.z)).toBe(true);
    expect(onPebbles(stony.x, WATER_LEVEL + 6, stony.z)).toBe(false);
    expect(onPebbles(sandy.x, WATER_LEVEL + 1, sandy.z)).toBe(false);
    const base = [0.4, 0.3, 0.2] as const;
    expect(beachTint(base, sandy.x, WATER_LEVEL + 20, sandy.z)).toEqual(base);
  });

  it('draw one and the same wave in the water and on the sand', () => {
    const read = (f: string) => readFileSync(f, 'utf8');
    for (const f of ['src/core/graphics/TriplanarShader.ts', 'src/features/terrain/shaders/waterShader.ts']) {
      expect(read(f)).toContain('${SWASH_GLSL}');
      expect(read(f)).toContain('swashAt(');
    }
  });
});
