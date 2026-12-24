import { CHUNK_SIZE_XZ } from '@/constants';
import { LUMINA_REACH } from '@core/lighting/lightPropagation';

/**
 * The glowing plants whose light reaches a chunk: its own, and those of its
 * neighbours that stand near enough. Their glow is baked into the ground, and
 * a chunk that knew only its own plants broke off in a hard edge where the
 * next one began. A chunk is made before its neighbours are there, so it is
 * coloured again once they are (`lampsKey` says whether anything changed).
 */
type Flora = Float32Array | undefined;

/** World positions, four numbers a plant, as in `floraPositions`. */
export const lampsInReach = (cx: number, cz: number, floraOf: (key: string) => Flora): Float32Array => {
  const out: number[] = [], x0 = cx * CHUNK_SIZE_XZ, z0 = cz * CHUNK_SIZE_XZ;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const flora = floraOf(`${cx + dx},${cz + dz}`);
    if (!flora) continue;
    for (let i = 0; i < flora.length; i += 4) {
      if (flora[i + 1] < -9999) continue; // taken
      const x = flora[i], z = flora[i + 2];
      const ox = Math.max(x0 - x, 0, x - x0 - CHUNK_SIZE_XZ), oz = Math.max(z0 - z, 0, z - z0 - CHUNK_SIZE_XZ);
      if (ox * ox + oz * oz < LUMINA_REACH * LUMINA_REACH) out.push(x, flora[i + 1], z, flora[i + 3]);
    }
  }
  return new Float32Array(out);
};

/** The same for the same plants, in whatever order. */
export const lampsKey = (lamps: Float32Array): number => {
  let sum = lamps.length;
  for (let i = 0; i < lamps.length; i += 4) sum += Math.round(lamps[i] * 8) * 7.31 + Math.round(lamps[i + 1] * 8) * 3.17 + Math.round(lamps[i + 2] * 8) * 11.9;
  return Math.round(sum * 100);
};
