import { DRAW_ORDER } from '@core/render/drawOrder';
import React, { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { CHUNK_SIZE_XZ } from '@/constants';
import { treeRotationY, treeVariant } from '@features/flora/logic/treeInstance';
import { createFarTreeGeometry, createFarTreeMaterial, getFarTreeSheet } from '@features/flora/trees/farTrees';
import { FAR_TREE_STRIDE, farTreeRow } from '../logic/farLand';

/** Shared by every loaded chunk: beside real trees, and alone. */
let shared: Promise<[THREE.Material, THREE.Material]> | null = null;

/**
 * The loaded chunk's own trees as cards, for when the player is too far away to
 * see leaves. Placed in world space, so not inside the chunk's group.
 * `real`: the chunk's real trees are there too, and take over near by. The next
 * ring of chunks begins 32 m from the player at worst, nearer than the trees
 * change over: without this they stood there half see-through, or not at all.
 */
export const ChunkTreeCards: React.FC<{ cx: number; cz: number; trees?: Float32Array; real?: boolean }> = React.memo(({ cx, cz, trees, real = true }) => {
  const gl = useThree((s) => s.gl);
  const [materials, setMaterials] = useState<[THREE.Material, THREE.Material] | null>(null);
  useEffect(() => {
    let gone = false;
    shared ??= getFarTreeSheet(gl).then((sheet) => [createFarTreeMaterial(sheet, false), createFarTreeMaterial(sheet, false, true)]);
    void shared.then((m) => { if (!gone) setMaterials(m); });
    return () => { gone = true; };
  }, [gl]);

  const mesh = useMemo(() => {
    if (!materials || !trees || trees.length === 0) return null;
    const count = trees.length / 5;
    const list = new Float32Array(count * FAR_TREE_STRIDE);
    for (let i = 0; i < count; i++) {
      const [x, y, z, type, scale] = trees.subarray(i * 5, i * 5 + 5);
      list.set([cx * CHUNK_SIZE_XZ + x, y, cz * CHUNK_SIZE_XZ + z, scale, farTreeRow(type, treeVariant(type, x, z)), treeRotationY(x, z)], i * FAR_TREE_STRIDE);
    }
    const m = new THREE.Mesh(createFarTreeGeometry(list), materials[0]);
    m.castShadow = m.receiveShadow = true;
    m.userData.cost = 'far trees';
    m.renderOrder = DRAW_ORDER.farTrees;
    return m;
  }, [cx, cz, trees, materials]);
  useEffect(() => () => mesh?.geometry.dispose(), [mesh]);

  return mesh && materials ? <primitive object={mesh} material={materials[real ? 0 : 1]} /> : null;
});
