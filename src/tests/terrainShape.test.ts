import { describe, it, expect, beforeAll } from 'vitest';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { initializeNoise } from '@core/math/noise';
import { columnInfo, MAX_SURFACE_Y } from '@features/terrain/logic/terrainShape';
import { WATER_LEVEL } from '@/constants';

describe('terrain shape', () => {
  beforeAll(() => {
    BiomeManager.reinitialize(4242); initializeNoise(4242); BiomeManager.setWorldType(WorldType.DEFAULT);
  });

  it('stays finite, inside the column budget and free of tears', () => {
    let maxSlope = 0;
    let tears = 0;
    for (let x = -2000; x <= 2000; x += 97) {
      for (let z = -2000; z <= 2000; z += 89) {
        const h = columnInfo(x, z).height;
        expect(Number.isFinite(h)).toBe(true);
        expect(h).toBeLessThanOrEqual(MAX_SURFACE_Y);
        for (const [dx, dz] of [[1, 0], [0, 1]]) {
          const big = Math.abs(columnInfo(x + dx * 0.02, z + dz * 0.02).height - h);
          const small = Math.abs(columnInfo(x + dx * 0.002, z + dz * 0.002).height - h);
          maxSlope = Math.max(maxSlope, big / 0.02);
          // A continuous surface changes ~10x less over a 10x smaller step; a
          // discontinuity (e.g. a piecewise parameter step) jumps the same at any scale.
          if (big > 0.05 && small > big * 0.5) tears++;
        }
      }
    }
    expect(tears).toBe(0);
    // Cliffs yes, walls no (steeper than ~25 m per m reads as a tear on screen).
    expect(maxSlope).toBeLessThan(25);
  });

  it('has relief: mountains well above sea level and river valleys cut down to it', () => {
    let highest = -Infinity;
    let riverish = 0;
    for (let x = -3000; x <= 3000; x += 40) {
      for (let z = -3000; z <= 3000; z += 40) {
        const h = columnInfo(x, z).height;
        highest = Math.max(highest, h);
        // A low column surrounded by much higher land 60 m away = valley floor.
        if (h < WATER_LEVEL + 1 && h > WATER_LEVEL - 4) {
          const around = [columnInfo(x + 60, z).height, columnInfo(x - 60, z).height, columnInfo(x, z + 60).height, columnInfo(x, z - 60).height];
          if (Math.max(...around) > WATER_LEVEL + 12) riverish++;
        }
      }
    }
    expect(highest).toBeGreaterThan(45);
    expect(riverish).toBeGreaterThan(5);
  });

  it('drains: the ground falls toward the river from both sides, and its plain stays dry', () => {
    let valleys = 0;
    let falling = 0;
    for (let x = -2500; x <= 2500; x += 130) {
      for (let z = -2500; z <= 2500; z += 130) {
        const c = columnInfo(x, z);
        const away = Math.abs(c.river);
        if (away < 60 || away > 160 || c.climate.continent < 0.1) continue;
        // One step toward the river along the steepest change of its distance.
        const e = 4;
        const gx = Math.abs(columnInfo(x + e, z).river) - away, gz = Math.abs(columnInfo(x, z + e).river) - away;
        const g = Math.hypot(gx, gz);
        if (g < 1) continue;
        const near = columnInfo(x - (gx / g) * away * 0.7, z - (gz / g) * away * 0.7);
        if (Math.abs(near.river) > away * 0.6) continue;
        if (near.climate.continent < 0.1) continue; // a river mouth is beach
        valleys++;
        if (near.height < c.height + 0.5) falling++;
        if (Math.abs(near.river) > near.riverHalf * 2.5) expect(near.height).toBeGreaterThan(WATER_LEVEL);
      }
    }
    expect(valleys).toBeGreaterThan(30);
    expect(falling / valleys).toBeGreaterThan(0.9);
  });

  it('makes its own climate: valley floors damper than the slopes above them', () => {
    let floor = 0, floors = 0, slope = 0, slopes = 0;
    for (let x = -2500; x <= 2500; x += 37) {
      for (let z = -2500; z <= 2500; z += 41) {
        const c = columnInfo(x, z);
        if (c.climate.continent < 0.05 || c.height < WATER_LEVEL + 0.5) continue;
        const extra = c.climate.humid - BiomeManager.getClimate(x, z).humid;
        if (Math.abs(c.river) < c.riverHalf * 3) { floor += extra; floors++; }
        else if (c.height > 28) { slope += extra; slopes++; }
      }
    }
    expect(floor / floors).toBeGreaterThan(slope / slopes + 0.2);
  });
});
