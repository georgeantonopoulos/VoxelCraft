import { beforeAll, describe, expect, it } from 'vitest';
import { initializeNoise } from '@core/math/noise';
import { MaterialType } from '@/types';
import '@features/terrain/logic/terrainShape'; // mountains make their own cold
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { healedLand } from '@features/terrain/logic/healedLand';
import { winterAt, winterMap } from '@features/terrain/logic/winterMap';

describe('snow on what stands on the land', () => {
  beforeAll(() => { initializeNoise(1337); BiomeManager.reinitialize(1337); });

  const places = Array.from({ length: 1600 }, (_, i) => [((i % 40) - 20) * 90, (Math.floor(i / 40) - 20) * 90]);

  it('lies where the ground is white and never in warm land', () => {
    let white = 0;
    for (const [x, z] of places) {
      const { temp } = BiomeManager.getGround(x, z).climate, snowy = BiomeManager.getGroundCover(BiomeManager.getBiomeAt(x, z), temp, 0, 0) === MaterialType.SNOW;
      if (snowy) { white++; expect(winterAt(x, z)).toBe(1); } else expect(winterAt(x, z)).toBeLessThanOrEqual(0.3001);
      if (temp > -0.3) expect(winterAt(x, z)).toBe(0);
    }
    expect(white).toBeGreaterThan(20);
  });

  it('melts round a woken hollow, and the map hears of it', () => {
    const [x, z] = places.find(([px, pz]) => winterAt(px, pz) === 1)!, at = [Math.floor(x / 16) * 16 + 8, Math.floor(z / 16) * 16 + 8];
    winterMap.follow(at[0], at[1]);
    const was = winterMap.read(at[0], at[1])[0];
    expect(was).toBeGreaterThan(0);
    healedLand.set({ [`${at[0]},${at[1]}`]: 0 });
    winterMap.again();
    for (let i = 0; i < 40; i++) winterMap.follow(at[0], at[1]);
    expect(winterMap.read(at[0], at[1])[0]).toBeLessThan(0.1);
    healedLand.set({});
  });
});
