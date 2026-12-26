import { beforeAll, describe, expect, it } from 'vitest';
import { initializeNoise } from '@core/math/noise';
import { MaterialType } from '@/types';
import '@features/terrain/logic/terrainShape'; // mountains make their own cold
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { CoarseMap } from '@features/terrain/logic/coarseMap';
import { healedLand } from '@features/terrain/logic/healedLand';
import { looseSnow, SHED } from '@features/flora/logic/snowShed';
import { winterAt, winterMap } from '@features/terrain/logic/winterMap';

describe('snow on what stands on the land', () => {
  beforeAll(() => { initializeNoise(1337); BiomeManager.reinitialize(1337); });

  const places = Array.from({ length: 1600 }, (_, i) => [((i % 40) - 20) * 90, (Math.floor(i / 40) - 20) * 90]);

  it('lies where the ground is white and never in warm land', () => {
    let white = 0;
    for (const [x, z] of places) {
      const { temp } = BiomeManager.getGround(x, z).climate, cover = BiomeManager.getGroundCover(BiomeManager.getBiomeAt(x, z), temp, 0, 0), snowy = cover === MaterialType.SNOW || cover === MaterialType.ICE;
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
    winterMap.again(at[0], at[1], 60);
    for (let i = 0; i < 40; i++) winterMap.follow(at[0], at[1]);
    expect(winterMap.read(at[0], at[1])[0]).toBeLessThan(0.1);
    healedLand.set({});
  });

  it('never holds a frame up: what is near at once, the rest little by little', () => {
    let asked = 0;
    const slow = new CoarseMap(16, 128, () => { asked++; const t = performance.now(); while (performance.now() - t < 0.03); return [1, 0, 0, 0]; });
    slow.follow(0, 0);
    expect(asked).toBeGreaterThanOrEqual(800);
    expect(asked).toBeLessThan(1200);
    expect(slow.read(200, -100)[0]).toBe(1);
    const first = asked;
    slow.follow(0, 0);
    expect(asked - first).toBeLessThan(200);
    for (let f = 0; f < 5000 && asked < 128 * 128; f++) slow.follow(0, 0);
    expect(slow.read(-1000, 1000)[0]).toBe(1);
  });

  it('comes off a struck tree in halves, each tree its own, and gathers again', () => {
    const blows = [0, 1, 2, 3, 4].map((t) => looseSnow(10, 20, t));
    expect(blows[0]).toBeCloseTo(0.5);
    for (let i = 1; i < 5; i++) expect(blows[i]).toBeLessThan(blows[i - 1] || 1e-9);
    expect(looseSnow(40, 20, 5)).toBeCloseTo(0.5);
    expect(looseSnow(10, 20, 5 + SHED.again)).toBeCloseTo(0.5);
  });
});
