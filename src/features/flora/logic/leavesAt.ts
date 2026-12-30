import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { TreeGeometryFactory } from './TreeGeometryFactory';
import { leavesRound } from './foliage';

const treesOf = (cx: number, cz: number) => chunkDataManager.getChunk(`${cx},${cz}`)?.treePositions;
const crownOf = (type: number, variant: number) => TreeGeometryFactory.crown(type, variant);
/** How thick the leaves of the loaded trees are between two heights at a place, 0..1. */
export const leavesBetween = (x: number, low: number, high: number, z: number): number => leavesRound(x, low, high, z, treesOf, crownOf);

type V = { x: number; y: number; z: number };
/** Whether so many leaves hang between two points that nothing is seen through them. The last few metres do not count: what sits in a tree is seen there. */
export const leavesHide = (from: V, to: V): boolean => {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, d = Math.hypot(dx, dy, dz);
  let thick = 0;
  for (let s = 2; s < Math.min(d - 4, 110 /* no trees are loaded further off */); s += 1.5) {
    const k = s / d, y = from.y + dy * k;
    thick += leavesBetween(from.x + dx * k, y - 0.1, y + 0.1, from.z + dz * k);
    if (thick > 0.7) return true;
  }
  return false;
};
