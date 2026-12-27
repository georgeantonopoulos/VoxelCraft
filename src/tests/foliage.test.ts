import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CrownMap, leavesRound } from '@features/flora/logic/foliage';
import { TREE_VARIANTS, buildTreeBatches, treeVariant } from '@features/flora/logic/treeInstance';
import { growTree } from '@features/flora/trees/treeGrowth';
import { TreeType } from '@features/terrain/logic/VegetationConfig';

const crowns = new Map<string, { map: CrownMap; at: THREE.BufferAttribute }>();
const crown = (type: number, variant: number) => {
  const key = `${type}:${variant}`;
  let c = crowns.get(key);
  if (!c) {
    const at = new THREE.BufferAttribute(growTree(type, variant, 'low').leaves.positions, 3);
    crowns.set(key, c = { at, map: new CrownMap(at) });
  }
  return c;
};

describe('where leaves hang', () => {
  it('is where the drawn leaves are, whatever way the tree is turned and however big it is', () => {
    const trees = new Float32Array([8.3, 20, 11.7, TreeType.OAK, 1.2, 25.1, 21, 4.4, TreeType.ACACIA, 0.8]);
    for (const batch of Object.values(buildTreeBatches(trees))) {
      const cards = crown(batch.type, batch.variant).at, m = new THREE.Matrix4().fromArray(batch.matrices), v = new THREE.Vector3(), one = new THREE.Vector3();
      let found = 0, asked = 0;
      for (let i = 0; i + 3 < cards.count; i += 4 * 37) {
        v.set(0, 0, 0);
        for (let k = 0; k < 4; k++) v.addScaledVector(one.fromBufferAttribute(cards, i + k), 0.25);
        v.applyMatrix4(m);
        asked++;
        if (leavesRound(v.x - 32, v.y - 0.01, v.y + 0.01, v.z, (cx, cz) => (cx === -1 && cz === 0 ? trees : null), (t, n) => crown(t, n).map) > 0) found++;
      }
      expect(asked).toBeGreaterThan(5);
      expect(found / asked).toBeGreaterThan(0.95);
    }
  });

  it('is nowhere under a high crown, beside the tree or over it', () => {
    const trees = new Float32Array([16, 0, 16, TreeType.OAK, 1]), of = (cx: number, cz: number) => (cx === 0 && cz === 0 ? trees : null);
    const c = crown(TreeType.OAK, treeVariant(TreeType.OAK, 16, 16)).map, at = (x: number, foot: number) => leavesRound(x, foot, foot + 1.7, 16, of, (t, n) => crown(t, n).map);
    expect(at(16 + c.reach + 2, c.low + 1)).toBe(0);
    expect(at(17, c.high + 1)).toBe(0);
    if (c.low > 1.8) expect(at(17, 0)).toBe(0);
  });

  it('every kind of tree has individuals that can be mapped', () => {
    for (const type of [TreeType.OAK, TreeType.PINE, TreeType.JUNGLE, TreeType.ACACIA, TreeType.GUM]) for (let v = 0; v < TREE_VARIANTS[type]; v++) expect(crown(type, v).map.reach).toBeGreaterThan(1);
  });
});
