import { describe, expect, it } from 'vitest';
import { lampsInReach, lampsKey } from '@features/terrain/logic/lampsInReach';
import { extractLuminaLights, generateLightGrid, getSkyLightConfig, lightSampler } from '@core/lighting/lightPropagation';
import { CHUNK_SIZE_XZ, TOTAL_SIZE_XZ, TOTAL_SIZE_Y } from '@/constants';

describe('the glow of plants across a chunk border', () => {
  const flora = new Map<string, Float32Array>([
    ['0,0', new Float32Array([29, 2, 14, 0, 4, 2, 4, 0])],
    ['1,0', new Float32Array([36, 0, 18, 0, 60, 0, 18, 0])],
    ['5,5', new Float32Array([170, 0, 170, 0])],
  ]);
  const floraOf = (k: string) => flora.get(k);

  it('counts the neighbours\' plants that stand near enough, and no others', () => {
    expect(lampsInReach(0, 0, floraOf).length / 4).toBe(3);
    expect(lampsInReach(1, 0, floraOf).length / 4).toBe(3);
    expect(lampsInReach(3, 3, floraOf).length).toBe(0);
  });

  it('is the same from both sides', () => {
    // A gallery through both chunks.
    const density = new Float32Array(TOTAL_SIZE_XZ * TOTAL_SIZE_Y * TOTAL_SIZE_XZ), sky = getSkyLightConfig(0.5);
    for (let i = 0; i < density.length; i++) { const y = Math.floor(i / TOTAL_SIZE_XZ) % TOTAL_SIZE_Y; density[i] = y > 32 && y < 42 ? 0 : 1; }
    const side = (cx: number) => {
      const lamps = extractLuminaLights(lampsInReach(cx, 0, floraOf), cx * CHUNK_SIZE_XZ, 0);
      return lightSampler(generateLightGrid(density, lamps, sky), density, sky, lamps);
    };
    const left = side(0), right = side(1);
    let brightest = 0;
    for (let z = 0; z <= 32; z += 1.3) for (let y = 31; y < 43; y += 1.1) {
      const a = left(CHUNK_SIZE_XZ, y, z), b = right(0, y, z);
      for (let c = 0; c < 3; c++) expect(a[c]).toBeCloseTo(b[c], 5);
      brightest = Math.max(brightest, a[2]);
    }
    expect(brightest).toBeGreaterThan(0.4);
  });

  it('knows when a plant has come or gone', () => {
    const before = lampsKey(lampsInReach(0, 0, floraOf));
    const taken = (k: string) => (k === '1,0' ? new Float32Array([36, -10000, 18, 0, 60, 0, 18, 0]) : floraOf(k));
    expect(lampsKey(lampsInReach(0, 0, taken))).not.toBe(before);
    expect(lampsKey(lampsInReach(0, 0, floraOf))).toBe(before);
  });
});
