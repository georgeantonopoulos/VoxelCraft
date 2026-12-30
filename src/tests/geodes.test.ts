import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('@/state/WorldDB', () => ({ saveChunkModificationsBulk: async () => {}, getChunkModifications: async () => [] }));
import { CHUNK_SIZE_XZ, GEN_VERSION } from '@/constants';
import { initializeNoise } from '@core/math/noise';
import { extractLuminaLights, generateLightGrid, getSkyLightConfig } from '@core/lighting/lightPropagation';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { scanRows, type CaveChunk, type CaveSpot } from '@features/caves/caveSpots';
import { colourOf, crystalsIn, GEODE, geodeIn, inTheWay, readGeode, type Geode } from '@features/caves/geodes';
import { crystalShape, geodeHalf, rindAt } from '@features/caves/geodeShape';
import { fallen } from '@features/caves/GeodeLayer';
import { SPOTS, sunFor, waysOf } from '@features/making/sunLight';

const found: { c: CaveChunk; spots: CaveSpot[]; g: Geode | null }[] = [];
beforeAll(() => {
  BiomeManager.reinitialize(1337); initializeNoise(1337); BiomeManager.setWorldType(WorldType.DEFAULT);
  for (let cx = -2; cx < 2; cx++) for (let cz = -2; cz < 2; cz++) {
    const l = TerrainService.generateChunk(cx, cz), c = { cx, cz, density: l.density, material: l.material, lightGrid: generateLightGrid(l.density, extractLuminaLights(l.floraPositions), getSkyLightConfig(0.5)) };
    const spots = scanRows(c, 0, CHUNK_SIZE_XZ);
    found.push({ c, spots, g: geodeIn(c, spots, () => true) });
  }
}, 60_000);

describe('geodes', () => {
  it('lie in some of the chunks, deep down, on a floor, inside their own chunk', () => {
    const all = found.flatMap((f) => (f.g ? [{ ...f, g: f.g }] : []));
    expect(all.length).toBeGreaterThanOrEqual(2);
    expect(all.length).toBeLessThanOrEqual(10);
    for (const { c, g } of all) {
      expect(Math.floor(g.x / CHUNK_SIZE_XZ)).toBe(c.cx);
      expect(Math.floor(g.z / CHUNK_SIZE_XZ)).toBe(c.cz);
      expect(TerrainService.getHeightAt(g.x, g.z) - g.y).toBeGreaterThan(GEODE.cover);
    }
  });
  it('are the same however the floors were found, and none lies in what somebody dug', () => {
    for (const { c, spots, g } of found) {
      expect(geodeIn(c, [...spots].reverse(), () => true)).toEqual(g);
      expect(geodeIn(c, spots, () => false)).toBeNull();
    }
  });
  it('stay in their column when the floor under them is dug away', () => {
    for (const { c, spots, g } of found) if (g) {
      const s = spots.map((o) => ({ ...o })), under = s.filter((o) => o.x === Math.floor(g.x) && o.z === Math.floor(g.z)).sort((a, b) => a.floor - b.floor)[0];
      // Anywhere over the new floor there was a cave: that is enough.
      expect(geodeIn(c, s, (_x, y) => y > under.floor + 1.5)?.id).toBe(g.id);
    }
  });
  it('hold a few crystals each, in one of three colours', () => {
    for (let i = 0; i <= 20; i++) {
      const n = crystalsIn({ own: i / 20 });
      expect(n).toBeGreaterThanOrEqual(GEODE.crystals);
      expect(n).toBeLessThanOrEqual(GEODE.crystals + GEODE.more);
    }
    expect(new Set([0.1, 0.6, 0.9].map(colourOf)).size).toBe(3);
  });
  it('are read back only for the land they were opened in', () => {
    const one = { id: '-3,4', gen: GEN_VERSION, at: [-90, 3, 130] as [number, number, number], light: 2, open: true };
    expect(readGeode(one)).toEqual(one);
    expect(readGeode({ ...one, at: null, open: false })).toEqual({ ...one, at: null, open: false });
    for (const bad of [{ gen: GEN_VERSION - 1 }, { id: 'x' }, { at: [1, 2] as never }, { at: undefined }]) expect(readGeode({ ...one, ...bad })).toBeNull();
  });
  it('keep off what somebody has left', () => {
    expect(inTheWay({ x: 10, y: 5, z: 10 }, [{ x: 11, y: 6, z: 11 }])).toBe(true);
    expect(inTheWay({ x: 10, y: 5, z: 10 }, [{ x: 13, y: 5, z: 11 }])).toBe(false);
    // A house on the land above, or a tree planted there.
    expect(inTheWay({ x: 10, y: 5, z: 10 }, [{ x: 10, y: 20, z: 10 }, { x: 10, z: 10 }])).toBe(false);
  });
  it('fall open once, rock a little and lie still', () => {
    expect(fallen(-1)).toBe(0);
    for (let t = 0; t < 4; t += 0.02) { expect(fallen(t)).toBeLessThan(1.09); expect(Math.abs(fallen(t + 0.02) - fallen(t))).toBeLessThan(0.08); }
    expect(fallen(1000)).toBeCloseTo(1, 5);
  });
});

describe('the two halves', () => {
  for (const side of [1, -1] as const) it(`${side > 0 ? 'right' : 'left'}: whole numbers, faces outwards, and nothing reaches into the other half`, () => {
    const g = geodeHalf(side), p = g.attributes.position, n = g.attributes.normal, part = g.attributes.aPart;
    let out = 0, seen = 0;
    for (let i = 0; i < p.count; i++) {
      expect(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i) + n.getX(i) + n.getY(i) + n.getZ(i))).toBe(true);
      if (part.getX(i) === 3) expect(p.getX(i) * side).toBeGreaterThan(-0.06);
      if (part.getX(i) === 0) { seen++; if (p.getX(i) * n.getX(i) + p.getY(i) * n.getY(i) + p.getZ(i) * n.getZ(i) > 0) out++; }
    }
    expect(out / seen).toBeGreaterThan(0.95);
  });
  it('fit together along the break', () => {
    for (let a = 0; a < 6; a += 0.5) expect(rindAt(0, Math.cos(a), Math.sin(a))).toBeGreaterThan(0.75);
    const at = (side: 1 | -1) => { const g = geodeHalf(side), p = g.attributes.position, part = g.attributes.aPart, m = new Map<string, number>(); for (let i = 0; i < p.count; i++) if (part.getX(i) === 1) m.set(`${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`, p.getX(i)); return m; };
    const r = at(1), l = at(-1);
    let met = 0;
    for (const [k, x] of r) if (l.has(k)) { met++; expect(Math.abs(l.get(k)! - x)).toBeLessThan(1e-3); }
    expect(met).toBeGreaterThan(400);
  });
  it('a loose crystal has a point', () => { const g = crystalShape(); g.computeBoundingBox(); expect(g.boundingBox!.max.y).toBeCloseTo(1, 1); });
});

describe('the sun-catcher', () => {
  it('wants a sun that is up and a clear sky', () => {
    expect(sunFor(-0.1, 0)).toBe(0); expect(sunFor(0.5, 0.8)).toBe(0);
    expect(sunFor(0.3, 0)).toBeGreaterThan(sunFor(0.9, 0)); expect(sunFor(0.9, 0)).toBeGreaterThan(0.6);
  });
  it('throws most of its light away from the sun, and no spot jumps', () => {
    const sun = { x: 0.6, y: 0.5, z: 0.62 }, look = (t: number) => { const out: number[][] = []; waysOf(sun, t, 0.3, (_i, x, y, z, b) => out.push([x, y, z, b])); return out; };
    const now = look(10), next = look(10.016);
    expect(now).toHaveLength(SPOTS.count);
    expect(now.filter(([x, , z]) => x * sun.x + z * sun.z < 0).length).toBeGreaterThan(SPOTS.count * 0.6);
    now.forEach(([x, y, z, b], i) => {
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 5);
      // What does jump, from one end of its way to the other, is dark meanwhile.
      if (Math.hypot(x - next[i][0], y - next[i][1], z - next[i][2]) > 0.05) expect(Math.min(b, next[i][3])).toBeLessThan(0.1);
    });
  });
});
