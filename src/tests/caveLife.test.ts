import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { initializeNoise } from '@core/math/noise';
import { extractLuminaLights, generateLightGrid, getSkyLightConfig } from '@core/lighting/lightPropagation';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { growCaves, GROWTH, settle, STRIDE, WORM_STRIDE, type CaveGrowth } from '@features/caves/caveGrowth';
import { scanRows, type CaveChunk, type CaveSpot } from '@features/caves/caveSpots';
import { alight, frighten, WORM_LIGHT } from '@features/caves/growthPicture';
import { chosenByBats, roostIn } from '@features/caves/roosts';
import { BATS } from '@features/caves/bats';
import { CHUNK_SIZE_XZ } from '@/constants';

const all: { c: CaveChunk; spots: CaveSpot[]; g: CaveGrowth }[] = [];
const natural = () => true;

/** A chunk as the worker hands it over, its light baked. */
const chunkAt = (cx: number, cz: number): CaveChunk => {
  const c = TerrainService.generateChunk(cx, cz);
  return { cx, cz, density: c.density, material: c.material, lightGrid: generateLightGrid(c.density, extractLuminaLights(c.floraPositions), getSkyLightConfig(0.5)) };
};

beforeAll(() => {
  BiomeManager.reinitialize(1337);
  initializeNoise(1337);
  BiomeManager.setWorldType(WorldType.DEFAULT);
  for (const [cx, cz] of [[0, 0], [1, 0], [-1, -1]]) {
    const c = chunkAt(cx, cz), spots = scanRows(c, 0, CHUNK_SIZE_XZ);
    all.push({ c, spots, g: growCaves(c, spots, natural) });
  }
}, 60_000);

const things = (list: number[], stride = STRIDE) => Array.from({ length: list.length / stride }, (_, i) => ({ x: list[i * stride], y: list[i * stride + 1], z: list[i * stride + 2], nx: list[i * stride + 3], ny: list[i * stride + 4], nz: list[i * stride + 5], size: list[i * stride + 6], day: list[i * stride + 9] }));

describe('what grows in caves', () => {
  it('is there, and never more than its share', () => {
    for (const { g } of all) {
      expect(g.hanging.length / STRIDE).toBeGreaterThan(20);
      expect(g.worms.length / WORM_STRIDE).toBeGreaterThan(20);
      expect(g.hanging.length / STRIDE).toBeLessThanOrEqual(GROWTH.most.hanging);
      expect(g.standing.length / STRIDE).toBeLessThanOrEqual(GROWTH.most.standing);
      expect(g.worms.length / WORM_STRIDE).toBeLessThanOrEqual(GROWTH.most.worms);
      expect(g.mushrooms.length / STRIDE).toBeLessThanOrEqual(GROWTH.most.mushrooms);
    }
  });

  it('is the same every time a chunk is looked through, however few rows at a time', () => {
    const { c, g } = all[0], spots: CaveSpot[] = [];
    for (let row = 0; row < CHUNK_SIZE_XZ; row += 4) scanRows(c, row, row + 4, spots);
    expect(growCaves(c, spots, natural)).toEqual(g);
  });

  it('holds on to the rock: hanging things under a roof, standing ones on a floor', () => {
    for (const { c, g } of all) {
      for (const [list, stride, way] of [[g.hanging, STRIDE, 1], [g.worms, WORM_STRIDE, 1], [g.standing, STRIDE, -1], [g.mushrooms, STRIDE, -1]] as [number[], number, 1 | -1][]) for (const t of things(list, stride)) {
        expect(Number.isFinite(t.x + t.y + t.z + t.size)).toBe(true);
        // Asked again from a hand's breadth before it, the face of the rock is where it stands.
        const face = settle(c, t.x, t.y - way * 0.35, t.z, way);
        expect(face, `${t.x} ${t.y} ${t.z}`).not.toBeNull();
        expect(Math.abs(face!.y - t.y)).toBeLessThan(0.3);
        expect(t.ny * way).toBeLessThan(0);
      }
      for (const t of things(g.worms, WORM_STRIDE)) expect(t.day).toBeLessThanOrEqual(GROWTH.dark);
    }
  });

  it('keeps the way free under what hangs low', () => {
    for (const { spots, g } of all) for (const t of things(g.hanging)) {
      const under = spots.filter((s) => Math.abs(s.x - t.x) < 1 && Math.abs(s.z - t.z) < 1 && Math.abs(s.roof - t.y) < 1.5);
      for (const s of under) if (t.size > 0.6) expect(t.y - t.size - s.floor).toBeGreaterThan(GROWTH.headroom - 1.2);
    }
  });

  it('glow-worms go out at a fright, stay dark, and come back; the shader does the same', () => {
    for (const own of [0, 0.5, 1]) {
      expect(alight(-900, -1000, own)).toBe(1);
      expect(alight(100, 99, own)).toBe(0);
      expect(alight(100 + WORM_LIGHT.dark[0] - 1, 100, own)).toBe(0);
      expect(alight(100 + WORM_LIGHT.dark[1] + WORM_LIGHT.back + 1, 100, own)).toBe(1);
    }
    const picture = readFileSync('src/features/caves/growthPicture.ts', 'utf8');
    const shader = picture.slice(picture.indexOf('const WORM_VERTEX'), picture.indexOf('const WORM_FRAGMENT'));
    for (const n of ['WORM_LIGHT.out', 'WORM_LIGHT.dark[0]', 'WORM_LIGHT.back']) expect(shader).toContain(n);
  });
});

describe('roosts', () => {
  it('are never side by side, and not in every chunk', () => {
    let n = 0;
    for (let x = -20; x < 20; x++) for (let z = -20; z < 20; z++) {
      if (!chosenByBats(x, z)) continue;
      n++;
      for (const [i, j] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) expect(chosenByBats(x + i, z + j)).toBe(false);
    }
    expect(n / 1600).toBeGreaterThan(0.1);
    expect(n / 1600).toBeLessThan(0.25);
  });

  it('hang from the roof, each with room for itself', () => {
    let some = 0;
    for (const { c, spots } of all) {
      const perches = roostIn(c, spots, natural);
      if (!perches.length) continue;
      some++;
      expect(perches.length).toBeLessThanOrEqual(BATS.many[1]);
      perches.forEach((p, i) => {
        expect(p.ny).toBeLessThan(-0.6);
        for (const o of perches.slice(i + 1)) expect(Math.hypot(p.x - o.x, p.y - o.y, p.z - o.z)).toBeGreaterThan(BATS.apart * 0.999);
      });
    }
    expect(some).toBeGreaterThan(0);
  });
});

describe('a glow-worm', () => {
  it('goes out once while a light is near, stays out, and comes back when it is gone', () => {
    for (const own of [0, 0.4, 1]) {
      let hush = -1000, was = 1, now = 0;
      for (; now < 60; now += 0.2) {
        hush = frighten(now, hush, own, 0.5);
        const lit = alight(now, hush, own);
        expect(lit).toBeLessThanOrEqual(was + 1e-6);
        was = lit;
        if (now > 1.5) expect(lit).toBeLessThan(0.02);
      }
      // Nobody asks any more: still dark for a while, then alight.
      expect(alight(now + WORM_LIGHT.dark[0] - 2, hush, own)).toBeLessThan(0.02);
      const back = now + WORM_LIGHT.dark[0] + (WORM_LIGHT.dark[1] - WORM_LIGHT.dark[0]) * own + WORM_LIGHT.back / 2;
      expect(alight(now + WORM_LIGHT.dark[1] + WORM_LIGHT.back, hush, own)).toBeGreaterThan(0.98);
      // Frightened again half way back: it goes out from as bright as it is.
      const half = alight(back, hush, own), again = frighten(back, hush, own, 0.5);
      expect(half).toBeGreaterThan(0.1);
      expect(alight(back, again, own)).toBeCloseTo(half, 1);
      expect(alight(back + WORM_LIGHT.out, again, own)).toBeLessThan(0.02);
    }
  });
});
