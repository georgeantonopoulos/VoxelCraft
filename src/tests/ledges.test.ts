import { beforeAll, describe, expect, it } from 'vitest';
import { initializeNoise } from '@core/math/noise';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { bedOfBrook } from '@features/terrain/logic/brookBed';
import { findBrooks, STRIDE, type Brook } from '@features/terrain/logic/brooks';
import { findLedges, LEDGE, levelOn, stands, thrown, topOver, type LedgeLand } from '@features/terrain/logic/ledges';
import { TerrainService } from '@features/terrain/logic/terrainService';

describe('small falls in the brooks', () => {
  let found: Brook[] = [];
  beforeAll(() => { initializeNoise(1337); BiomeManager.reinitialize(1337); found = [[0, 0], [-1, 0], [0, -1], [-1, -1]].flatMap(([x, z]) => findBrooks(x, z)); }, 60_000);

  it('are there, each of a height one can step up, and not one behind the other', () => {
    const began = performance.now(), all = found.map((b) => bedOfBrook(b).ledges);
    console.log(`${found.length} brooks, ${(performance.now() - began).toFixed(0)} ms, falls: ${all.map((l) => l.map((o) => o.drop.toFixed(2)).join(' ')).join(' | ')}`);
    expect(all.flat().length).toBeGreaterThanOrEqual(found.length);
    for (const ledges of all) ledges.forEach((l, i) => {
      expect(l.drop).toBeGreaterThanOrEqual(LEDGE.low - 0.02);
      expect(l.drop).toBeLessThanOrEqual(LEDGE.high + 0.15);
      if (i) expect(l.lip - ledges[i - 1].lip).toBeGreaterThanOrEqual(LEDGE.apart);
      // Rocks on both sides hold the water at the lip.
      for (const s of l.boulders) for (const v of Object.values(s)) expect(Number.isFinite(v)).toBe(true);
    });
  });

  it('stand out over ground that falls away, and rest on it at their back', () => {
    for (const b of found) for (const l of bedOfBrook(b).ledges) {
      const at = (i: number) => TerrainService.getHeightAt(b.points[i * STRIDE], b.points[i * STRIDE + 1]);
      expect(l.level).toBeGreaterThan(at(l.from));
      expect(l.level - at(l.from)).toBeLessThan(0.3);
      for (let i = l.from; i <= l.lip; i++) expect(at(i)).toBeLessThan(l.level);
      expect(l.foot).toBeLessThan(l.level - 0.3);
    }
  });

  it('no cobble stands on a shelf, and a brook lived by from before has none', () => {
    const b = found.find((o) => bedOfBrook(o).ledges.length)!, bed = bedOfBrook(b);
    for (const l of bed.ledges) expect(bed.stones.some((s) => s.along >= l.from && s.along < l.lip)).toBe(false);
    expect(bedOfBrook({ ...b, flat: true }).ledges).toEqual([]);
    const first = bed.ledges[0].lip, without = bedOfBrook({ ...b, gone: [first] }).ledges;
    expect(without.map((l) => l.lip)).toEqual(bed.ledges.slice(1).map((l) => l.lip));
  });

  it('what rides on the water goes level to the lip, and comes down to the foot', () => {
    const land: LedgeLand = { height: (x) => (x < 20 ? 10 : 10 - Math.min(0.7, (x - 20) * 0.35)), taken: () => false };
    const [l, more] = findLedges(40, (i) => ({ x: i, z: 0, half: 0.8 }), Array.from({ length: 40 }, (_, i) => land.height(i, 0)), () => 0.1, land);
    expect(more).toBeUndefined();
    expect(l.dx).toBeCloseTo(1);
    expect(levelOn([l], l.lip)).toBe(l.level);
    expect(levelOn([l], l.lip + thrown(l.drop) - 1e-6)).toBeCloseTo(l.foot, 2);
    expect(levelOn([l], l.lip + 3)).toBeNull();
    expect(levelOn([l], l.from - 1)).toBeNull();
  });

  it('what is found inside the rock is lifted onto it, what stands on it, before it or beside it is not', () => {
    const l = found.flatMap((b) => bedOfBrook(b).ledges)[0], at = (along: number, y: number) => topOver({ ...l, boulders: [] }, l.x + l.dx * along, y, l.z + l.dz * along);
    expect(at(-0.4, l.level - 0.3)).toBe(l.level);
    expect(at(-0.4, l.level - 0.05)).toBeNull();
    expect(at(0.3, l.foot)).toBeNull();
    const s = l.boulders[0];
    expect(topOver(l, s.x, s.y, s.z)).toBeGreaterThan(s.y);
    expect(topOver(l, s.x, s.y + s.r, s.z)).toBeNull();
  });

  it('one stands on the land as it is made, and no more once a rock of it hangs in the air or its foot is dug out', () => {
    const land = (x: number, z: number) => TerrainService.getHeightAt(x, z), all = found.flatMap((b) => bedOfBrook(b).ledges);
    for (const l of all) expect(stands(l, land)).toBe(true);
    const l = all[0], hole = (px: number, pz: number) => (x: number, z: number) => land(x, z) - (Math.hypot(x - px, z - pz) < 0.3 ? 1 : 0);
    expect(stands(l, hole(l.boulders[0].x, l.boulders[0].z))).toBe(false);
    expect(stands(l, hole(l.stood[2].x, l.stood[2].z))).toBe(false);
    expect(stands(l, () => null)).toBe(true);
  });
});
