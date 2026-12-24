import { beforeAll, describe, expect, it } from 'vitest';
import { landColour } from '@features/environment/logic/landColour';
import { BiomeManager, BiomeType, WorldType } from '@features/terrain/logic/BiomeManager';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { WATER_LEVEL } from '@/constants';

/** A place whose surroundings are all of one land. */
const amid = (land: BiomeType, reach = 30): [number, number] | null => {
  for (let r = 0; r < 6000; r += 60) for (let a = 0; a < 6.28; a += 60 / Math.max(60, r)) {
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if ([[0, 0], [reach, 0], [-reach, 0], [0, reach], [0, -reach]].every(([dx, dz]) => BiomeManager.getBiomeAt(x + dx, z + dz) === land && TerrainService.getHeightAt(x + dx, z + dz) > WATER_LEVEL + 2)) return [x, z];
  }
  return null;
};

describe('the light the land throws back', () => {
  beforeAll(() => BiomeManager.reinitialize(1337));
  const light = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

  it('is several times stronger over snow than over grass, and red over red sand', () => {
    BiomeManager.setWorldType(WorldType.DEFAULT);
    const turf = landColour(...amid('PLAINS')!), red = landColour(...amid('RED_DESERT')!);
    BiomeManager.setWorldType(WorldType.FROZEN);
    const snow = landColour(...amid('SNOW')!);
    expect(light(snow)).toBeGreaterThan(light(turf) * 3);
    expect(red[0]).toBeGreaterThan(red[2] * 2.5);
    for (const c of [turf, red, snow]) for (const v of c) { expect(v).toBeGreaterThan(0); expect(v).toBeLessThan(0.9); }
  });

  it('is cheap enough to ask for while walking', () => {
    const t = performance.now();
    for (let i = 0; i < 100; i++) landColour(5000 + i * 7, 3000);
    const each = (performance.now() - t) / 100;
    expect(each).toBeLessThan(10);
  });
});
