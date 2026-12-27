import * as THREE from 'three';
import { TreeType } from '@features/terrain/logic/VegetationConfig';

/**
 * Leaf sprays, photographic: one 2x2 sheet per species in public/textures/leaves
 * (made by scripts/hyperreal/make-leaves.mjs and build_leaf_atlas.py).
 * RGB = leaf albedo (sRGB), A = coverage (alpha tested in the leaf shader).
 * In each quarter v runs from the cut twig (0) outward (1).
 */
const FILES: Partial<Record<number, string>> = {
  [TreeType.OAK]: 'oak',
  [TreeType.PINE]: 'pine',
  [TreeType.JUNGLE]: 'jungle',
  [TreeType.ACACIA]: 'acacia',
  [TreeType.PALM]: 'palm',
  [TreeType.GUM]: 'gum', // drawn by make-gum.mjs
};
const cache = new Map<string, THREE.Texture>();

/** Leaf texture for a tree type (cached; null outside the browser). */
export function getLeafTexture(type: TreeType): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const name = FILES[type] ?? 'oak';
  let tex = cache.get(name);
  if (!tex) {
    tex = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/leaves/${name}.webp`);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    cache.set(name, tex);
  }
  return tex;
}
