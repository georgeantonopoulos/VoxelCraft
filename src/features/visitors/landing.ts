import { CHUNK_SIZE_XZ } from '@/constants';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { TreeGeometryFactory } from '@features/flora/logic/TreeGeometryFactory';
import { treeVariant } from '@features/flora/logic/treeInstance';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { placeFor, type Place, type Tree } from './place';

const treesRound = (x: number, z: number): Tree[] => {
  const out: Tree[] = [], cx = Math.floor(x / CHUNK_SIZE_XZ), cz = Math.floor(z / CHUNK_SIZE_XZ);
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    const t = chunkDataManager.getChunk(`${cx + i},${cz + j}`)?.treePositions;
    if (t) for (let o = 0; o + 4 < t.length; o += 5) {
      const crown = TreeGeometryFactory.crown(t[o + 3], treeVariant(t[o + 3], t[o], t[o + 2]));
      out.push({ x: (cx + i) * CHUNK_SIZE_XZ + t[o], z: (cz + j) * CHUNK_SIZE_XZ + t[o + 2], top: t[o + 1] + (crown?.high ?? 6) * t[o + 4], reach: (crown?.reach ?? 1) * t[o + 4] });
    }
  }
  return out;
};

/** Where it could come down for someone standing here and looking that way. */
export const landingFor = (eye: { x: number; y: number; z: number }, look: { x: number; z: number }): Place =>
  placeFor(eye, look.x, look.z, TerrainService.getHeightAt, treesRound(eye.x, eye.z));
