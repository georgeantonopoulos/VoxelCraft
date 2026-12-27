import { CHUNK_SIZE_XZ } from '@/constants';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { TreeType } from '@features/terrain/logic/VegetationConfig';

/** Crown radius in metres at scale 1, by tree type. */
const CROWN_RADIUS: Record<number, number> = {
  [TreeType.OAK]: 4.6,
  [TreeType.PINE]: 2.8,
  [TreeType.PALM]: 2.6,
  [TreeType.JUNGLE]: 5.2,
  [TreeType.ACACIA]: 4.2,
  [TreeType.CACTUS]: 0,
  [TreeType.GUM]: 4,
};

/** Trees count less with distance: a Gaussian of this width (m). */
const SPREAD = 11;
const AREA = 2 * Math.PI * SPREAD * SPREAD;

/** Share of sky covered by leaves for crowns with this much weighted area (m2). Overlapping crowns count once. */
export const coverFromArea = (area: number): number => 1 - Math.exp((-1.6 * area) / AREA);

/**
 * How deep under trees a point is: 0 in the open, near 1 in a closed forest.
 * The air under a canopy is in shade, and its shade is lit through leaves.
 */
export function canopyAt(x: number, y: number, z: number): number {
  const cx = Math.floor(x / CHUNK_SIZE_XZ), cz = Math.floor(z / CHUNK_SIZE_XZ);
  let area = 0;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const trees = chunkDataManager.getChunk(`${cx + dx},${cz + dz}`)?.treePositions;
      if (!trees) continue;
      const ox = (cx + dx) * CHUNK_SIZE_XZ, oz = (cz + dz) * CHUNK_SIZE_XZ;
      for (let i = 0; i + 4 < trees.length; i += 5) {
        const scale = trees[i + 4] || 1;
        const r = (CROWN_RADIUS[trees[i + 3]] ?? 4) * scale;
        // A crown below the eye shades nothing here.
        if (r <= 0 || trees[i + 1] + 9 * scale < y) continue;
        const ax = trees[i] + ox - x, az = trees[i + 2] + oz - z;
        area += Math.PI * r * r * Math.exp(-(ax * ax + az * az) / (2 * SPREAD * SPREAD));
      }
    }
  }
  return coverFromArea(area);
}
