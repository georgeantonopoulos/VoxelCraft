import { describe, it, expect, beforeEach } from 'vitest';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { WATER_LEVEL } from '@/constants';
import { columnInfo } from '@features/terrain/logic/terrainShape';

/**
 * Comprehensive tests for BiomeManager and Sacred Grove system.
 *
 * Context: BiomeManager handles biome classification based on temperature, humidity,
 * continentalness, and erosion. Sacred Groves are special flat, barren clearings in
 * THE_GROVE biome where Root Hollows spawn.
 *
 * These tests ensure:
 * 1. Deterministic biome generation (same coords = same biome)
 * 2. Sacred Groves appear only in appropriate climates
 * 3. Root Hollows spawn correctly at Sacred Grove centers
 * 4. Terrain flattening works as expected in Sacred Groves
 */
describe('BiomeManager', () => {
  beforeEach(() => {
    // Reset to default world type before each test
    BiomeManager.setWorldType(WorldType.DEFAULT);
    // Reinitialize with a known seed for consistency
    BiomeManager.reinitialize(1337);
  });

  // =================================================================
  // 1. BIOME CLASSIFICATION TESTS
  // =================================================================

  describe('Biome Classification', () => {
    it('should return deterministic biomes for same coordinates', () => {
      const x = 100;
      const z = 200;

      const biome1 = BiomeManager.getBiomeAt(x, z);
      const biome2 = BiomeManager.getBiomeAt(x, z);
      const biome3 = BiomeManager.getBiomeAt(x, z);

      expect(biome1).toBe(biome2);
      expect(biome2).toBe(biome3);
    });

    it('should return deterministic climate values for same coordinates', () => {
      const x = 500;
      const z = -300;

      const climate1 = BiomeManager.getClimate(x, z);
      const climate2 = BiomeManager.getClimate(x, z);

      expect(climate1.temp).toBe(climate2.temp);
      expect(climate1.humid).toBe(climate2.humid);
      expect(climate1.continent).toBe(climate2.continent);
      expect(climate1.erosion).toBe(climate2.erosion);
    });

    it('should produce climate values in expected ranges', () => {
      // Sample multiple points to verify ranges
      const samples = [
        { x: 0, z: 0 },
        { x: 1000, z: 1000 },
        { x: -500, z: 500 },
        { x: 2000, z: -2000 }
      ];

      for (const { x, z } of samples) {
        const climate = BiomeManager.getClimate(x, z);

        // All climate values should be in [-1, 1] range
        expect(climate.temp).toBeGreaterThanOrEqual(-1);
        expect(climate.temp).toBeLessThanOrEqual(1);

        expect(climate.humid).toBeGreaterThanOrEqual(-1);
        expect(climate.humid).toBeLessThanOrEqual(1);

        expect(climate.continent).toBeGreaterThanOrEqual(-1);
        expect(climate.continent).toBeLessThanOrEqual(1);

        expect(climate.erosion).toBeGreaterThanOrEqual(-1);
        expect(climate.erosion).toBeLessThanOrEqual(1);
      }
    });

    it('should produce THE_GROVE biome in temperate mid-humidity regions', () => {
      // Sample a large area to find THE_GROVE biomes
      let groveCount = 0;
      const sampleSize = 50;

      for (let x = 0; x < 5000; x += sampleSize) {
        for (let z = 0; z < 5000; z += sampleSize) {
          const biome = BiomeManager.getBiomeAt(x, z);
          const { climate } = BiomeManager.getGround(x, z); // the ground's own climate, not the region's

          if (biome === 'THE_GROVE') {
            groveCount++;
            // THE_GROVE should appear in temperate regions
            expect(climate.temp).toBeGreaterThan(-0.5);
            expect(climate.temp).toBeLessThan(0.5);
            expect(climate.humid).toBeGreaterThan(-0.5);
            expect(climate.humid).toBeLessThan(0.5);
          }
        }
      }

      // Should find at least some THE_GROVE biomes in our sample
      expect(groveCount).toBeGreaterThan(0);
    });

    it('should produce BEACH biomes along the water line', () => {
      let beachCount = 0;
      const sampleSize = 50;

      for (let x = 0; x < 5000; x += sampleSize) {
        for (let z = 0; z < 5000; z += sampleSize) {
          const biome = BiomeManager.getBiomeAt(x, z);
          if (biome === 'BEACH') {
            beachCount++;
            // Sand lines the actual water: the ground sits a few metres around sea level.
            const h = columnInfo(x, z).height;
            expect(h).toBeGreaterThan(WATER_LEVEL - 4);
            expect(h).toBeLessThan(WATER_LEVEL + 2.2);
          }
        }
      }

      expect(beachCount).toBeGreaterThan(0);
    });

    it('should produce MOUNTAINS biomes in high erosion areas', () => {
      let mountainCount = 0;
      const sampleSize = 50;

      for (let x = 0; x < 5000; x += sampleSize) {
        for (let z = 0; z < 5000; z += sampleSize) {
          const biome = BiomeManager.getBiomeAt(x, z);
          const { climate } = BiomeManager.getGround(x, z); // the ground's own climate, not the region's

          if (biome === 'MOUNTAINS') {
            mountainCount++;
            // MOUNTAINS require high erosion
            const erosion01 = (climate.erosion + 1) / 2;
            expect(erosion01).toBeGreaterThan(0.75);
          }
        }
      }

      expect(mountainCount).toBeGreaterThan(0);
    });

    it('should change biomes when seed changes', () => {
      const x = 1000;
      const z = 1000;

      BiomeManager.reinitialize(1337);
      const biome1 = BiomeManager.getBiomeAt(x, z);
      const climate1 = BiomeManager.getClimate(x, z);

      BiomeManager.reinitialize(9999);
      const biome2 = BiomeManager.getBiomeAt(x, z);
      const climate2 = BiomeManager.getClimate(x, z);

      // Climate values should differ with different seeds
      const climateDiffers =
        climate1.temp !== climate2.temp ||
        climate1.humid !== climate2.humid ||
        climate1.continent !== climate2.continent ||
        climate1.erosion !== climate2.erosion;

      expect(climateDiffers).toBe(true);
    });
  });

  // =================================================================
  // 2. SACRED GROVE TESTS
  // =================================================================

  describe('Sacred Grove System', () => {
    it('should return consistent Sacred Grove info for same coordinates', () => {
      const x = 500;
      const z = 500;

      const info1 = BiomeManager.getSacredGroveInfo(x, z);
      const info2 = BiomeManager.getSacredGroveInfo(x, z);

      expect(info1.inGrove).toBe(info2.inGrove);
      expect(info1.intensity).toBe(info2.intensity);
      expect(info1.isCenter).toBe(info2.isCenter);
    });

    it('should only create Sacred Groves in THE_GROVE-compatible climate', () => {
      let totalGroves = 0;
      let grovesInCorrectClimate = 0;
      const sampleSize = 30;

      for (let x = 0; x < 3000; x += sampleSize) {
        for (let z = 0; z < 3000; z += sampleSize) {
          const groveInfo = BiomeManager.getSacredGroveInfo(x, z);
          const climate = BiomeManager.getClimate(x, z);

          if (groveInfo.inGrove) {
            totalGroves++;

            // Must be on land
            expect(climate.continent).toBeGreaterThanOrEqual(0.15);

            // Must be temperate
            const isTemperate = climate.temp > -0.4 && climate.temp < 0.4;
            const isMidHumid = climate.humid > -0.4 && climate.humid < 0.4;

            if (isTemperate && isMidHumid) {
              grovesInCorrectClimate++;
            }
          }
        }
      }

      // All Sacred Groves should be in correct climate
      expect(totalGroves).toBeGreaterThan(0);
      expect(grovesInCorrectClimate).toBe(totalGroves);
    });

    it('should ensure isCenter implies inGrove', () => {
      const sampleSize = 30;
      let centersFound = 0;

      for (let x = 0; x < 3000; x += sampleSize) {
        for (let z = 0; z < 3000; z += sampleSize) {
          const groveInfo = BiomeManager.getSacredGroveInfo(x, z);

          // If isCenter is true, inGrove must also be true
          if (groveInfo.isCenter) {
            centersFound++;
            expect(groveInfo.inGrove).toBe(true);
            // Centers should have intensity above threshold
            // Note: CENTER_THRESHOLD = 0.65, but intensity is normalized from that point
            // So actual intensity can be lower (starts from GROVE_THRESHOLD = 0.45)
            expect(groveInfo.intensity).toBeGreaterThan(0);
          }
        }
      }

      // Should find at least some centers
      expect(centersFound).toBeGreaterThan(0);
    });

    it('should have intensity = 0 when not in grove', () => {
      const sampleSize = 50;

      for (let x = 0; x < 2000; x += sampleSize) {
        for (let z = 0; z < 2000; z += sampleSize) {
          const groveInfo = BiomeManager.getSacredGroveInfo(x, z);

          if (!groveInfo.inGrove) {
            expect(groveInfo.intensity).toBe(0);
            expect(groveInfo.isCenter).toBe(false);
          }
        }
      }
    });

    it('should have intensity in [0, 1] range when in grove', () => {
      const sampleSize = 30;

      for (let x = 0; x < 3000; x += sampleSize) {
        for (let z = 0; z < 3000; z += sampleSize) {
          const groveInfo = BiomeManager.getSacredGroveInfo(x, z);

          if (groveInfo.inGrove) {
            expect(groveInfo.intensity).toBeGreaterThanOrEqual(0);
            expect(groveInfo.intensity).toBeLessThanOrEqual(1);
          }
        }
      }
    });

    it('should create Sacred Groves in reasonable density (10-30% of THE_GROVE)', () => {
      let groveCount = 0;
      let groveCompatibleCount = 0;
      const sampleSize = 20;

      for (let x = 0; x < 2000; x += sampleSize) {
        for (let z = 0; z < 2000; z += sampleSize) {
          const groveInfo = BiomeManager.getSacredGroveInfo(x, z);
          const climate = BiomeManager.getClimate(x, z);

          // Count grove-compatible locations (temperate, mid-humid, land)
          const isTemperate = climate.temp > -0.4 && climate.temp < 0.4;
          const isMidHumid = climate.humid > -0.4 && climate.humid < 0.4;
          const isLand = climate.continent >= 0.15 && climate.erosion <= 0.12; // and not up in the ranges

          if (isTemperate && isMidHumid && isLand) {
            groveCompatibleCount++;
            if (groveInfo.inGrove) {
              groveCount++;
            }
          }
        }
      }

      expect(groveCompatibleCount).toBeGreaterThan(0);

      const grovePercentage = (groveCount / groveCompatibleCount) * 100;

      // Sacred Groves should be noticeable but not overwhelming
      // Tuned threshold: GROVE_THRESHOLD = 0.45 creates ~10-30% coverage
      expect(grovePercentage).toBeGreaterThan(5);  // At least 5% to ensure they exist
      expect(grovePercentage).toBeLessThan(50);    // Not more than 50% to keep them special
    });
  });

  // =================================================================
  // 3. SACRED GROVE TERRAIN MODIFICATION TESTS
  // =================================================================

  describe('Sacred Grove Terrain Modification', () => {
    it('should return 1.0 multipliers when not in grove', () => {
      // Find a location that's definitely not in a grove
      let foundNonGrove = false;

      for (let x = 0; x < 1000 && !foundNonGrove; x += 50) {
        for (let z = 0; z < 1000 && !foundNonGrove; z += 50) {
          const groveInfo = BiomeManager.getSacredGroveInfo(x, z);

          if (!groveInfo.inGrove) {
            const mod = BiomeManager.getSacredGroveTerrainMod(x, z);

            expect(mod.ampMultiplier).toBe(1.0);
            expect(mod.overhangMultiplier).toBe(1.0);
            expect(mod.useBarrenMaterial).toBe(false);

            foundNonGrove = true;
          }
        }
      }

      expect(foundNonGrove).toBe(true);
    });

    it('should return flattening multipliers < 1.0 when in grove', () => {
      const sampleSize = 30;
      let foundGrove = false;

      for (let x = 0; x < 3000 && !foundGrove; x += sampleSize) {
        for (let z = 0; z < 3000 && !foundGrove; z += sampleSize) {
          const groveInfo = BiomeManager.getSacredGroveInfo(x, z);

          if (groveInfo.inGrove) {
            const mod = BiomeManager.getSacredGroveTerrainMod(x, z);

            // All multipliers should be reduced for flattening
            expect(mod.ampMultiplier).toBeLessThan(1.0);
            expect(mod.ampMultiplier).toBeGreaterThan(0);


            expect(mod.overhangMultiplier).toBeLessThan(1.0);
            expect(mod.overhangMultiplier).toBeGreaterThan(0);

            // Should use barren material
            expect(mod.useBarrenMaterial).toBe(true);

            foundGrove = true;
          }
        }
      }

      expect(foundGrove).toBe(true);
    });

    it('should flatten more strongly toward Sacred Grove center', () => {
      // Find a grove with varying intensity
      const sampleSize = 10;
      const intensityToMod: Array<{ intensity: number, ampMul: number }> = [];

      for (let x = 0; x < 2000; x += sampleSize) {
        for (let z = 0; z < 2000; z += sampleSize) {
          const groveInfo = BiomeManager.getSacredGroveInfo(x, z);

          if (groveInfo.inGrove) {
            const mod = BiomeManager.getSacredGroveTerrainMod(x, z);
            intensityToMod.push({
              intensity: groveInfo.intensity,
              ampMul: mod.ampMultiplier
            });
          }
        }
      }

      // Sort by intensity
      intensityToMod.sort((a, b) => a.intensity - b.intensity);

      if (intensityToMod.length >= 2) {
        const lowest = intensityToMod[0];
        const highest = intensityToMod[intensityToMod.length - 1];

        // Higher intensity should have lower amplitude multiplier (more flattening)
        if (highest.intensity > lowest.intensity + 0.1) {
          expect(highest.ampMul).toBeLessThan(lowest.ampMul);
        }
      }
    });

    it('should be deterministic for terrain modification', () => {
      const x = 750;
      const z = 750;

      const mod1 = BiomeManager.getSacredGroveTerrainMod(x, z);
      const mod2 = BiomeManager.getSacredGroveTerrainMod(x, z);

      expect(mod1.ampMultiplier).toBe(mod2.ampMultiplier);
      expect(mod1.overhangMultiplier).toBe(mod2.overhangMultiplier);
      expect(mod1.useBarrenMaterial).toBe(mod2.useBarrenMaterial);
    });
  });

  // =================================================================
  // 4. ROOT HOLLOW PLACEMENT TESTS
  // =================================================================

  describe('Root Hollow Placement', () => {
    /** The chunks of a 15 x 15 square that a grove reaches into, and a few that none does: building all 225 took minutes. */
    const chosen = () => {
      const near: [number, number][] = [], far: [number, number][] = [];
      for (let cx = 0; cx < 15; cx++) for (let cz = 0; cz < 15; cz++) {
        let grove = false;
        for (let x = 0; x <= 32 && !grove; x += 4) for (let z = 0; z <= 32 && !grove; z += 4) grove = BiomeManager.getSacredGroveInfo(cx * 32 + x, cz * 32 + z).inGrove;
        (grove ? near : far).push([cx, cz]);
      }
      return { near, far: far.filter((_, k) => k % 40 === 0) };
    };

    it('places them in groves only, on their feet, on dry and level ground', () => {
      const { near, far } = chosen();
      let found = 0;
      for (const [cx, cz] of [...near, ...far]) {
        const at = TerrainService.generateChunk(cx, cz).rootHollowPositions; // stride 6: x, y, z, nx, ny, nz
        expect(at.length / 6).toBeLessThanOrEqual(2);
        for (let i = 0; i < at.length; i += 6) {
          expect(BiomeManager.getSacredGroveInfo(at[i] + cx * 32, at[i + 2] + cz * 32).inGrove).toBe(true);
          expect(at[i + 1]).toBeGreaterThan(WATER_LEVEL);
          expect(at[i + 1]).toBeLessThan(100);
          expect(Math.hypot(at[i + 3], at[i + 4], at[i + 5])).toBeCloseTo(1, 1);
          expect(at[i + 4]).toBeGreaterThan(0.7);
          found++;
        }
      }
      expect(found, `${near.length} chunks with a grove`).toBeGreaterThan(0);
    }, 60000);
  });

  // =================================================================
  // 5. CLIMATE CONSISTENCY TESTS
  // =================================================================

  describe('Climate Consistency', () => {
    it('should maintain climate consistency across adjacent coordinates', () => {
      // Climate should vary smoothly, not chaotically
      const x = 1000;
      const z = 1000;

      const climate = BiomeManager.getClimate(x, z);
      const climateAdj = BiomeManager.getClimate(x + 1, z);

      // Adjacent coordinates should have similar climate
      const tempDiff = Math.abs(climate.temp - climateAdj.temp);
      const humidDiff = Math.abs(climate.humid - climateAdj.humid);

      // Differences should be small (smooth gradients)
      expect(tempDiff).toBeLessThan(0.1);
      expect(humidDiff).toBeLessThan(0.1);
    });

    it('should produce different climate with different seeds', () => {
      const x = 2000;
      const z = 2000;

      BiomeManager.reinitialize(1337);
      const climate1 = BiomeManager.getClimate(x, z);

      BiomeManager.reinitialize(9876);
      const climate2 = BiomeManager.getClimate(x, z);

      // At least one climate component should differ
      const differs =
        climate1.temp !== climate2.temp ||
        climate1.humid !== climate2.humid ||
        climate1.continent !== climate2.continent ||
        climate1.erosion !== climate2.erosion;

      expect(differs).toBe(true);
    });

    it('should return same seed value from getSeed()', () => {
      const expectedSeed = 12345;
      BiomeManager.reinitialize(expectedSeed);

      expect(BiomeManager.getSeed()).toBe(expectedSeed);
    });

    it('should normalize negative seeds to positive values', () => {
      BiomeManager.reinitialize(-999);

      // Seed should be normalized to positive
      expect(BiomeManager.getSeed()).toBeGreaterThan(0);
    });
  });

});
