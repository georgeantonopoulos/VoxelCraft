import * as THREE from 'three';
import { CHUNK_SIZE_XZ } from '@/constants';
import { chunkDataManager } from '@core/terrain/ChunkDataManager';
import { TreeGeometryFactory } from './TreeGeometryFactory';
import { treeRotationY, treeVariant } from './treeInstance';

/** How wide the crown of the greatest tree is, from its trunk (m). */
const CROWN = 9;

/**
 * How far it is to the wood of a tree as it is *drawn*, or `reach` when there is none. The physics has only the
 * thickest limbs, as straight pieces. It looks at every triangle of the trees around: for a click, never for a frame.
 */
export const toDrawnWood = (from: THREE.Vector3, way: THREE.Vector3, reach: number): number => {
  const ray = new THREE.Raycaster(from, way, 0, reach), cx = Math.floor(from.x / CHUNK_SIZE_XZ), cz = Math.floor(from.z / CHUNK_SIZE_XZ);
  const both = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), mesh = new THREE.Mesh(undefined, both);
  let near = reach;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const trees = chunkDataManager.getChunk(`${cx + i},${cz + j}`)?.treePositions;
    if (!trees) continue;
    for (let o = 0; o < trees.length; o += 5) {
      const lx = trees[o], lz = trees[o + 2], x = (cx + i) * CHUNK_SIZE_XZ + lx, z = (cz + j) * CHUNK_SIZE_XZ + lz;
      if (Math.hypot(x - from.x, z - from.z) > CROWN) continue;
      const type = trees[o + 3];
      mesh.geometry = TreeGeometryFactory.getTreeGeometry(type, treeVariant(type, lx, lz)).wood;
      mesh.position.set(x, trees[o + 1], z); mesh.rotation.y = treeRotationY(lx, lz); mesh.scale.setScalar(trees[o + 4]); mesh.updateMatrixWorld();
      for (const h of ray.intersectObject(mesh, false)) near = Math.min(near, h.distance);
    }
  }
  both.dispose();
  return near;
};
