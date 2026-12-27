import { WATER_LEVEL } from '@/constants';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { columnInfo } from '@features/terrain/logic/terrainShape';
import { TerrainService, tunnelAt } from '@features/terrain/logic/terrainService';
import { awayFrom, mouthsNear } from '@features/terrain/logic/caveMouths';
import { findRing, RING, treesRound } from '@features/terrain/logic/stoneRings';

/**
 * Where the Heart stands: one great dead tree in every land, some minutes' walk
 * from where life there begins, on open ground that is seen from afar. It is a
 * thing on the land, never a change of it (no GEN_VERSION). Pure: a function of
 * the seed, the type of land and what the player has already left there.
 */
export const HEART = {
  /** How near and how far from the beginning of the land it is looked for (m). */
  from: 260, to: 760,
  /** Between the first guesses (m). */
  stride: 32,
  /** No tree of the wood stands this near its middle (m). */
  clear: 23,
  /** Most the ground may differ under its roots (m). */
  level: 4.2,
  /** Nothing the player has left may be this near (m). */
  builds: 26,
};

export interface HeartPlace { x: number; y: number; z: number }

/** The ground of this land, or null over the void. */
const groundOf = (x: number, z: number): number | null => (
  BiomeManager.getWorldType() === WorldType.SKY_ISLANDS ? TerrainService.skyIslandTop(x, z) : columnInfo(x, z).height);

/** Lowest and highest ground within `radius`; null when some of it is void or wet. */
const spread = (x: number, z: number, radius: number): number | null => {
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < 12; i++) for (const r of [radius * 0.45, radius]) {
    const h = groundOf(x + Math.cos(i * 0.5236) * r, z + Math.sin(i * 0.5236) * r);
    if (h === null) return null;
    low = Math.min(low, h); high = Math.max(high, h);
  }
  return low < WATER_LEVEL + 1.5 && BiomeManager.getWorldType() !== WorldType.SKY_ISLANDS ? null : high - low;
};

const nearRing = (x: number, z: number): boolean => {
  if (BiomeManager.getWorldType() === WorldType.SKY_ISLANDS) return false;
  const ix = Math.floor(x / RING.cell), iz = Math.floor(z / RING.cell);
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
    // Only squares whose border is near enough to matter.
    const dx = Math.max((ix + a) * RING.cell - x, 0, x - (ix + a + 1) * RING.cell), dz = Math.max((iz + b) * RING.cell - z, 0, z - (iz + b + 1) * RING.cell);
    if (Math.hypot(dx, dz) > 70) continue;
    const ring = findRing(ix + a, iz + b);
    if (ring && Math.hypot(ring.x - x, ring.z - z) < 70) return true;
  }
  return false;
};

/** The cutting before a cave would leave its roots in the air. */
const nearMouth = (x: number, z: number): boolean => BiomeManager.getWorldType() !== WorldType.SKY_ISLANDS && mouthsNear(x - 24, z - 24, x + 24, z + 24, tunnelAt).some((m) => awayFrom(m, x, z) < 22);

/** The place of the Heart (some hundred milliseconds: asked in a worker). `taken`: where the player has left something. */
export const findHeart = (taken: readonly { x: number; z: number }[] = []): HeartPlace | null => {
  const sky = BiomeManager.getWorldType() === WorldType.SKY_ISLANDS;
  // Islands are small, and some woods have no wide clearings: then nearer to the trees will do.
  for (const [radius, clear, level] of [[17, HEART.clear, HEART.level], [15, 17, HEART.level], [13, 12, 5], [9, 7, 6]]) {
    const guesses: { x: number; z: number; worth: number }[] = [];
    for (let dz = -HEART.to; dz <= HEART.to; dz += HEART.stride) for (let dx = -HEART.to; dx <= HEART.to; dx += HEART.stride) {
      const far = Math.hypot(dx, dz);
      if (far < HEART.from || far > HEART.to) continue;
      const x = 16 + dx, z = 16 + dz, h = groundOf(x, z);
      if (h === null || (!sky && h < WATER_LEVEL + 3)) continue;
      // Above the land around it, and not at the end of the world.
      let around = 0;
      if (!sky) for (let i = 0; i < 6; i++) around += columnInfo(x + Math.cos(i * 1.0472) * 110, z + Math.sin(i * 1.0472) * 110).height / 6;
      guesses.push({ x, z, worth: Math.min(14, sky ? 0 : h - around) - far / 90 });
    }
    guesses.sort((a, b) => b.worth - a.worth);
    for (const g of guesses) {
      // The guess itself, or a little beside it.
      for (const [a, b] of [[0, 0], [9, 0], [-9, 0], [0, 9], [0, -9]]) {
        const x = g.x + a, z = g.z + b;
        if (taken.some((t) => Math.hypot(t.x - x, t.z - z) < HEART.builds) || BiomeManager.getSacredGroveInfo(x, z).inGrove) continue;
        const differ = spread(x, z, radius);
        if (differ === null || differ > level || treesRound(x, z, clear, 1) > 0 || nearRing(x, z) || nearMouth(x, z)) continue;
        return { x, z, y: TerrainService.getHeightAt(x, z) };
      }
    }
  }
  return null;
};
