import { DRAW_ORDER } from '@core/render/drawOrder';
import { crowds } from '@core/render/crowd';
import { airBlock } from '@core/render/airBlock';
import React, { useEffect, useState } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { CHUNK_SIZE_XZ } from '@/constants';
import { treeRotationY, treeVariant } from '@features/flora/logic/treeInstance';
import { CARD_ROWS, cardTroop, createFarTreeMaterial, farTreeQuad, getFarTreeSheet } from '@features/flora/trees/farTrees';
import { standing } from '../logic/standing';
import { FAR_TREE_STRIDE, farTreeRow } from '../logic/farLand';

/** Shared by every loaded chunk. */
let shared: Promise<THREE.Material> | null = null;

/**
 * The loaded chunk's own trees as cards, for when the player is too far away to
 * see leaves. Placed in world space, so not inside the chunk's group.
 * The real trees of every loaded chunk are there too, and take over near by.
 */
export const ChunkTreeCards: React.FC<{ cx: number; cz: number; trees?: Float32Array }> = React.memo(({ cx, cz, trees }) => {
  const gl = useThree((s) => s.gl);
  const [material, setMaterial] = useState<THREE.Material | null>(null);
  useEffect(() => {
    let gone = false;
    shared ??= getFarTreeSheet(gl).then((sheet) => createFarTreeMaterial(sheet, false));
    void shared.then((m) => { if (!gone) setMaterial(m); });
    return () => { gone = true; };
  }, [gl]);

  useEffect(() => {
    if (!material || !trees || trees.length === 0) return;
    const count = trees.length / 5;
    const list = new Float32Array(count * FAR_TREE_STRIDE);
    for (let i = 0; i < count; i++) {
      const [x, y, z, type, scale] = trees.subarray(i * 5, i * 5 + 5);
      list.set([cx * CHUNK_SIZE_XZ + x, y, cz * CHUNK_SIZE_XZ + z, scale, farTreeRow(type, treeVariant(type, x, z)), treeRotationY(x, z)], i * FAR_TREE_STRIDE);
    }
    return crowds.join('cards', () => ({ within: () => [airBlock.eye.w - 1, standing.reach], layout: CARD_ROWS, cost: 'far trees', parts: [{ geometry: farTreeQuad, material, order: DRAW_ORDER.farTrees }] }), cardTroop(list));
  }, [cx, cz, trees, material]);

  return null;
});
