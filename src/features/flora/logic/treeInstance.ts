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
  [TreeType.OAK]: 4, [TreeType.PINE]: 3, [TreeType.PALM]: 2, [TreeType.JUNGLE]: 4, [TreeType.ACACIA]: 2, [TreeType.CACTUS]: 2,
};

export const treeSeed = (localX: number, localZ: number): number => localX * 12.9898 + localZ * 78.233;

export const treeVariant = (type: number, localX: number, localZ: number): number => {
  const count = TREE_VARIANTS[type] ?? 1;
  if (count < 2) return 0;
  const h = Math.abs(Math.sin(treeSeed(localX, localZ))) * 43758.5453;
  return Math.floor((h % 1) * count);
};

export const treeRotationY = (localX: number, localZ: number): number => (treeSeed(localX, localZ) % 1) * Math.PI * 2;
