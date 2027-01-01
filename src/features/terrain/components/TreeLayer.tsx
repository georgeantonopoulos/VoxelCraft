import { DRAW_ORDER } from '@core/render/drawOrder';
import { crowds, troop } from '@core/render/crowd';
import { ballOf, chunkCorner, placedAt, reachOf } from '@core/render/troops';
import { airBlock } from '@core/render/airBlock';
import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useRapier } from '@react-three/rapier';
import { useStaticBodies, type StaticThing } from '@core/physics/staticBodies';
import { CHUNK_SIZE_XZ } from '@/constants';
import { buildTreeBatches, type TreeInstanceBatch } from '@features/flora/logic/treeInstance';
import { LIMB_RADIUS, TreeGeometryFactory } from '@features/flora/logic/TreeGeometryFactory';
import { TREE_SWAP_BAND, getTreeLeafMaterial, getTreeWoodMaterial } from '@features/flora/trees/treeMaterials';

/** Metres within which a tree wears its thinnest twigs: past it they are thinner than a pixel. */
const TWIGS = 28;

interface TreeLayerProps {
    data: Float32Array; // treePositions
    treeInstanceBatches?: Record<string, TreeInstanceBatch>; // Pre-computed from worker
    collidersEnabled: boolean;
    chunkKey: string;
    /** Where the chunk's corner lies; worked out from its key. */
    corner?: readonly [number, number, number];
}


export const TreeLayer: React.FC<TreeLayerProps> = React.memo(({ data, treeInstanceBatches, collidersEnabled, chunkKey, corner }) => {
    const at = useMemo(() => corner ?? chunkCorner(chunkKey), [corner, chunkKey]);

    // From the worker; worked out here again once a tree has come or gone.
    const batches = useMemo(() => (treeInstanceBatches && Object.keys(treeInstanceBatches).length > 0 ? treeInstanceBatches : buildTreeBatches(data)), [data, treeInstanceBatches]);

    return (
        <>
            {Object.entries(batches).map(([key, batch]) => (
                <InstancedTreeBatch
                    key={`${key}:${batch.count}`}
                    type={batch.type}
                    variant={batch.variant}
                    matrices={batch.matrices}
                    originalIndices={batch.originalIndices}
                    count={batch.count}
                    collidersEnabled={collidersEnabled}
                    chunkKey={chunkKey}
                    at={at}
                />
            ))}
        </>
    );
});

const InstancedTreeBatch: React.FC<{
    type: number,
    variant: number,
    matrices: Float32Array,
    originalIndices: Int32Array,
    count: number,
    collidersEnabled: boolean;
    chunkKey: string;
    at: readonly [number, number, number];
}> = ({ type, variant, matrices, originalIndices, count, collidersEnabled, chunkKey, at }) => {
    const makes = useMemo(() => [false, true].map((simple) => TreeGeometryFactory.getTreeGeometry(type, variant, simple)), [type, variant]), { collisionData } = makes[0];

    useEffect(() => {
        if (!count) return;
        const rows = placedAt(matrices, at), reach = reachOf(makes[0].wood, makes[0].leaves), stands = troop(rows, 16, (i, out, o) => ballOf(rows, i * 16, reach, out, o));
        // Each tree by its own distance, never by its chunk's: twigs went off whole woods at once.
        const leave = makes.map(({ wood, leaves }, simple) => crowds.join(`tree:${type}:${variant}:${simple ? 'low' : 'high'}`, () => ({
            within: simple ? () => [TWIGS, airBlock.eye.w + TREE_SWAP_BAND] : () => [0, Math.min(TWIGS, airBlock.eye.w + TREE_SWAP_BAND)],
            layout: 'matrix', cost: 'trees',
            parts: [
                { geometry: wood, material: getTreeWoodMaterial(type), order: DRAW_ORDER.wood },
                ...(leaves.getAttribute('position') ? [{ geometry: leaves, material: getTreeLeafMaterial(type), order: DRAW_ORDER.leaves }] : []),
            ],
        }), stands));
        return () => leave.forEach((f) => f());
    }, [matrices, count, type, variant, makes, at]);

    // Solid trunks and thick limbs: one body per tree, its limbs as shapes.
    const { rapier } = useRapier();
    const solid = collidersEnabled && collisionData && collisionData.length > 0 && matrices && matrices.length > 0;
    useStaticBodies(solid ? function* (): Generator<StaticThing> {
        const [cx, cz] = chunkKey.split(',').map(Number);
        const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
        const place = new THREE.Matrix4(), limb = new THREE.Matrix4();
        for (let i = 0; i < count; i++) {
            const tree = new THREE.Matrix4().fromArray(matrices, i * 16);
            yield {
                userData: { type: 'flora_tree', chunkKey, treeIndex: originalIndices[i] },
                at: [cx * CHUNK_SIZE_XZ, 0, cz * CHUNK_SIZE_XZ],
                shapes: collisionData.map((part) => () => {
                    limb.compose(part.position, part.quaternion, part.scale);
                    place.multiplyMatrices(tree, limb).decompose(pos, quat, scl);
                    const half = scl.y / 2;
                    pos.add(new THREE.Vector3(0, half, 0).applyQuaternion(quat));
                    const shape = rapier.ColliderDesc.cylinder(half, LIMB_RADIUS * Math.max(scl.x, scl.z));
                    return shape.setTranslation(pos.x, pos.y, pos.z).setRotation(quat);
                }),
            };
        }
    } : null, [collisionData, matrices, count, type, chunkKey, originalIndices]);

    return null;
};
