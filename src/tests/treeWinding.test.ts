import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { growTree } from '@features/flora/trees/treeGrowth';
import { getFelledStumpGeometry } from '@features/flora/trees/felledStump';
import { TreeType } from '@features/terrain/logic/VegetationConfig';

/** Share of triangles whose front faces the way their vertex normals point. */
const facing = (pos: ArrayLike<number>, nrm: ArrayLike<number>, idx: ArrayLike<number>): number => {
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  let good = 0, all = 0;
  for (let i = 0; i < idx.length; i += 3) {
    a.fromArray(pos, idx[i] * 3);
    b.fromArray(pos, idx[i + 1] * 3).sub(a);
    c.fromArray(pos, idx[i + 2] * 3).sub(a);
    b.cross(c);
    if (b.lengthSq() < 1e-14) continue;
    n.fromArray(nrm, idx[i] * 3);
    all++;
    if (b.dot(n) > 0) good++;
  }
  return good / all;
};

describe('wood faces outward', () => {
  for (const type of [TreeType.OAK, TreeType.PINE, TreeType.PALM, TreeType.JUNGLE, TreeType.ACACIA, TreeType.CACTUS]) {
    it(`type ${TreeType[type]}`, () => {
      const { wood } = growTree(type, 1, 'high');
      expect(facing(wood.positions, wood.normals, wood.indices)).toBeGreaterThan(0.97);
      const { bark } = getFelledStumpGeometry(type);
      expect(facing(bark.getAttribute('position').array, bark.getAttribute('normal').array, bark.index!.array)).toBeGreaterThan(0.97);
    });
  }
});
