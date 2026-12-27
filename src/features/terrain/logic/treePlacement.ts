import { hash01, noise as noise3D, noiseToUniform } from '@core/math/noise';
import { BiomeManager, type BiomeType } from './BiomeManager';
import { metresToRiver } from './terrainShape';
import { TreeType, getTreeForBiome } from './VegetationConfig';

/**
 * Where trees may stand. One roll per 4 m cell, a pure function of world
 * position: chunks and the far forest both use it, so a tree seen on a distant
 * hill is the tree you find when you walk there.
 */
export const TREE_CELL = 4;
/** Hard cap per chunk (every tree near the player has colliders). */
export const MAX_TREES_PER_CHUNK = 32;

const smoothstep01 = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export interface TreeCell {
  biome: BiomeType;
  kind: TreeType;
  /** Trees shrink toward the tree line. */
  size: number;
  /** 0..1, also decides which trees may root in bare stone. */
  hash: number;
  /** Offset of the trunk inside the cell (m). */
  offX: number;
  offZ: number;
}

/** How likely a cell here holds a tree. */
export function treeChance(wx: number, wz: number, climate: { temp: number; humid: number; erosion: number }, biome: BiomeType): number {
  const cover = BiomeManager.getTreeCover(climate.temp, climate.humid, climate.erosion, biome);
  const forestPatch = noiseToUniform(noise3D(wx * 0.04, 0, wz * 0.04));
  return Math.min(0.9, cover * (0.25 + 1.5 * smoothstep01(0.35, 0.75, forestPatch)));
}

/**
 * How much of a broadleaf wood is river gums here, 0..1: they line the rivers of mild and warm
 * land, and take over whole patches of it further off.
 */
export function gumShare(wx: number, wz: number, temp: number): number {
  const warm = smoothstep01(-0.08, 0.1, temp);
  if (warm === 0) return 0;
  const patch = smoothstep01(0.76, 0.86, noiseToUniform(noise3D(wx * 0.011 + 31.7, 5.3, wz * 0.011 - 12.9)));
  const bank = 1 - smoothstep01(20, 48, metresToRiver(wx, wz));
  return warm * Math.max(0.62 * bank, 0.8 * patch);
}

/** The roll for the cell whose corner is (wx, wz); null when it stays empty. */
export function rollTreeCell(wx: number, wz: number): TreeCell | null {
  const biome = BiomeManager.getBiomeAt(wx, wz);
  // Tree cover from the climate (continuous across borders), then forest
  // patches and clearings on top. Perlin is mapped to uniform so the numbers are
  // real probabilities (raw noise clusters near 0: savanna and mountains came out
  // nearly treeless, jungle nearly full).
  const { climate } = BiomeManager.getGround(wx, wz);
  if (hash01(wx, 0, wz, 4409) >= treeChance(wx, wz, climate, biome)) return null;
  const hash = hash01(wx, 1, wz, 4411);
  // Broadleaf woods give way to pines as the air cools, tree by tree.
  let kind = getTreeForBiome(biome, hash);
  if (kind === null) return null;
  if (kind === TreeType.OAK && hash01(wx, 3, wz, 4421) < smoothstep01(0.02, 0.3, -climate.temp)) kind = TreeType.PINE;
  else if (kind === TreeType.OAK && hash01(wx, 4, wz, 4423) < gumShare(wx, wz, climate.temp)) kind = TreeType.GUM;
  const size = 1 - 0.5 * smoothstep01(0.2, 0.7, climate.erosion);
  return { biome, kind, size, hash, offX: (hash * 13.3) % TREE_CELL, offZ: (hash * 77.7) % TREE_CELL };
}

/** Which trees stay when a chunk has too many: lowest rank first. */
export const treeRank = (wx: number, wz: number): number => hash01(wx, 2, wz, 4417);

/** Per-tree roll for kind and size. */
export const treeVariety = (wx: number, wy: number, wz: number): number => hash01(wx, wy, wz, 7703);

export function treeScale(biome: BiomeType, variety: number): number {
  if (biome === 'JUNGLE') return 1.0 + (variety % 1.5);
  if (biome === 'THE_GROVE') return 0.7 + (variety % 0.6);
  if (biome === 'MOUNTAINS') return 0.6 + (variety % 0.4);
  return 0.8 + (variety % 0.4);
}

/** Lowest upward normal a tree roots on (mountain pines are hardy). */
export const treeSlopeLimit = (biome: BiomeType): number => (biome === 'MOUNTAINS' ? 0.5 : 0.75);

/** How far a trunk is sunk into the ground, more on slopes. */
export const treeSink = (normalY: number): number => 0.15 + (1.0 - normalY) * 0.75;
