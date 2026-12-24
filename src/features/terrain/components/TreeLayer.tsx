import { DRAW_ORDER } from '@core/render/drawOrder';
import React, { useMemo, useRef, useLayoutEffect, useEffect } from 'react';
import * as THREE from 'three';
import { useRapier } from '@react-three/rapier';
import { useStaticBodies, type StaticThing } from '@core/physics/staticBodies';
import { CHUNK_SIZE_XZ } from '@/constants';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { buildTreeBatches, type TreeInstanceBatch } from '@features/flora/logic/treeInstance';
import { TreeGeometryFactory } from '@features/flora/logic/TreeGeometryFactory';
import { getTreeLeafMaterial, getTreeWoodMaterial } from '@features/flora/trees/treeMaterials';

interface TreeLayerProps {
    data: Float32Array; // treePositions
    treeInstanceBatches?: Record<string, TreeInstanceBatch>; // Pre-computed from worker
    collidersEnabled: boolean;
    chunkKey: string;
    simplified?: boolean;
    lodLevel?: number;
}

/** Limb shapes are scaled from these (half sizes; `collisionData.scale.y` is the length). */
const LIMB = { radius: 0.225, cactus: { x: 0.25, z: 0.0625 } };

/** Groups trees in __vcTest.cost(). */
const TREE_COST = { cost: 'trees' };

export const TreeLayer: React.FC<TreeLayerProps> = React.memo(({ data, treeInstanceBatches, collidersEnabled, chunkKey, simplified, lodLevel = 0 }) => {

    // From the worker; worked out here again once a tree has come or gone.
    const batches = useMemo(() => (treeInstanceBatches && Object.keys(treeInstanceBatches).length > 0 ? treeInstanceBatches : buildTreeBatches(data)), [data, treeInstanceBatches]);

    return (
        <group>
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
                    simplified={simplified}
                    lodLevel={lodLevel}
                />
            ))}
        </group>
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
    simplified?: boolean;
    lodLevel: number;
}> = ({ type, variant, matrices, originalIndices, count, collidersEnabled, chunkKey, simplified, lodLevel }) => {
    const woodMesh = useRef<THREE.InstancedMesh>(null);
    const leafMesh = useRef<THREE.InstancedMesh>(null);
    const { wood, leaves, collisionData } = useMemo(() => TreeGeometryFactory.getTreeGeometry(type, variant, simplified), [type, variant, simplified]);

    useLayoutEffect(() => {
        if (!woodMesh.current || !matrices || matrices.length === 0) return;
        woodMesh.current.instanceMatrix.array.set(matrices);
        woodMesh.current.instanceMatrix.needsUpdate = true;

        if (leafMesh.current) {
            leafMesh.current.instanceMatrix.array.set(matrices);
            leafMesh.current.instanceMatrix.needsUpdate = true;
        }
    }, [matrices, wood, leaves]);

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
                    const shape = type === TreeType.CACTUS
                        ? rapier.ColliderDesc.cuboid(LIMB.cactus.x * scl.x, half, LIMB.cactus.z * scl.z)
                        : rapier.ColliderDesc.cylinder(half, LIMB.radius * Math.max(scl.x, scl.z));
                    return shape.setTranslation(pos.x, pos.y, pos.z).setRotation(quat);
                }),
            };
        }
    } : null, [collisionData, matrices, count, type, chunkKey, originalIndices]);

    const woodMaterial = useMemo(() => getTreeWoodMaterial(type), [type]);
    const leafMaterial = useMemo(() => getTreeLeafMaterial(type), [type]);

    return (
        <group userData={TREE_COST}>
            <instancedMesh
                ref={woodMesh}
                renderOrder={DRAW_ORDER.wood}
                args={[wood, woodMaterial, count]}
                castShadow
                receiveShadow
                material={woodMaterial}
            />
            {leaves.getAttribute('position') && (
                <instancedMesh
                    ref={leafMesh}
                    renderOrder={DRAW_ORDER.leaves}
                    args={[leaves, leafMaterial, count]}
                    castShadow
                    receiveShadow
                    material={leafMaterial}
                />
            )}

        </group>
    );
};
