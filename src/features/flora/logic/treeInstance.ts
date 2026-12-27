import { TreeType } from '@features/terrain/logic/VegetationConfig';

/**
 * Per-instance tree appearance, shared by the terrain worker (static instanced
 * trees) and FallingTree (the felled copy), so a chopped tree keeps its exact
 * variant, rotation and size while it falls.
 *
 * Inputs are the chunk-local x/z stored in treePositions.
 */
/** How many individuals of each kind are grown (by TreeType; default 1). */
export const TREE_VARIANTS: Record<number, number> = {
  [TreeType.OAK]: 4, [TreeType.PINE]: 3, [TreeType.PALM]: 2, [TreeType.JUNGLE]: 4, [TreeType.ACACIA]: 2, [TreeType.CACTUS]: 4, [TreeType.GUM]: 3,
};

export const treeSeed = (localX: number, localZ: number): number => localX * 12.9898 + localZ * 78.233;

export const treeVariant = (type: number, localX: number, localZ: number): number => {
  const count = TREE_VARIANTS[type] ?? 1;
  if (count < 2) return 0;
  const h = Math.abs(Math.sin(treeSeed(localX, localZ))) * 43758.5453;
  return Math.floor((h % 1) * count);
};

export const treeRotationY = (localX: number, localZ: number): number => (treeSeed(localX, localZ) % 1) * Math.PI * 2;

/** treePositions stride: x, y, z, type, scale. */
export const TREE_STRIDE = 5;

/** All the trees of a chunk that are the same individual, ready to be drawn. */
export interface TreeInstanceBatch {
  type: number;
  variant: number;
  count: number;
  matrices: Float32Array;
  /** Where each stands in treePositions. */
  originalIndices: Int32Array;
}

/** Sorts a chunk's trees by individual. The worker and the page both use it, so a wood keeps its shapes when one tree is felled. */
export function buildTreeBatches(trees: Float32Array): Record<string, TreeInstanceBatch> {
  const sorted = new Map<string, number[]>();
  for (let i = 0; i < trees.length; i += TREE_STRIDE) {
    const key = `${trees[i + 3]}:${treeVariant(trees[i + 3], trees[i], trees[i + 2])}`;
    const list = sorted.get(key);
    if (list) list.push(i); else sorted.set(key, [i]);
  }
  const out: Record<string, TreeInstanceBatch> = {};
  for (const [key, list] of sorted) {
    const [type, variant] = key.split(':').map(Number);
    const matrices = new Float32Array(list.length * 16);
    list.forEach((o, n) => {
      const x = trees[o], z = trees[o + 2], scale = trees[o + 4], turn = treeRotationY(x, z), c = Math.cos(turn) * scale, s = Math.sin(turn) * scale;
      matrices.set([c, 0, -s, 0, 0, scale, 0, 0, s, 0, c, 0, x, trees[o + 1], z, 1], n * 16);
    });
    out[key] = { type, variant, count: list.length, matrices, originalIndices: new Int32Array(list) };
  }
  return out;
}
