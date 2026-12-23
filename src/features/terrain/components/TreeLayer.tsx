import { DRAW_ORDER } from '@core/render/drawOrder';
import React, { useMemo, useRef, useLayoutEffect, useEffect } from 'react';
import * as THREE from 'three';
import { useRapier } from '@react-three/rapier';
import { useStaticBodies, type StaticThing } from '@core/physics/staticBodies';
import { CHUNK_SIZE_XZ } from '@/constants';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { TreeGeometryFactory } from '@features/flora/logic/TreeGeometryFactory';
import { getTreeLeafMaterial, getTreeWoodMaterial } from '@features/flora/trees/treeMaterials';

// Type for pre-computed tree instance data from worker
interface TreeInstanceBatch {
    type: number;
    variant: number;
    count: number;
    matrices: Float32Array;
    originalIndices: Int32Array;
}

interface TreeLayerProps {
    data: Float32Array; // Stride 4: x, y, z, type (fallback if no pre-computed data)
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

    // Use pre-computed batches if available, otherwise fall back to client-side batching
    const batches = useMemo(() => {
        // If we have pre-computed batches from worker, use them directly
        if (treeInstanceBatches && Object.keys(treeInstanceBatches).length > 0) {
            return treeInstanceBatches;
        }

        // Fallback: compute batches on main thread (legacy path)
        const map: Record<string, TreeInstanceBatch> = {};
        const JUNGLE_VARIANTS = 4;
        const positionsByKey: Record<string, number[]> = {};
        const scalesByKey: Record<string, number[]> = {};
        const originalIndicesByKey: Record<string, number[]> = {};
        const STRIDE = 5;

        for (let i = 0; i < data.length; i += STRIDE) {
            const x = data[i];
            const y = data[i + 1];
            const z = data[i + 2];
            const type = data[i + 3];
            const scaleFactor = data[i + 4];

            let variant = 0;
            if (type === TreeType.JUNGLE) {
                const seed = x * 12.9898 + z * 78.233;
                const h = Math.abs(Math.sin(seed)) * 43758.5453;
                variant = Math.floor((h % 1) * JUNGLE_VARIANTS);
            }

            const key = `${type}:${variant}`;
            if (!positionsByKey[key]) {
                positionsByKey[key] = [];
                scalesByKey[key] = [];
                originalIndicesByKey[key] = [];
            }
            positionsByKey[key].push(x, y, z);
            scalesByKey[key].push(scaleFactor);
            originalIndicesByKey[key].push(i);
        }

        // Build matrices
        for (const [key, positions] of Object.entries(positionsByKey)) {
            const [typeStr, variantStr] = key.split(':');
            const type = parseInt(typeStr);
            const variant = parseInt(variantStr);
            const scales = scalesByKey[key];
            const originalIndices = originalIndicesByKey[key];
            const count = positions.length / 3;
            const matrices = new Float32Array(count * 16);
            const indices = new Int32Array(originalIndices);

            for (let i = 0; i < count; i++) {
                const x = positions[i * 3];
                const y = positions[i * 3 + 1];
                const z = positions[i * 3 + 2];
                const scale = scales[i];

                const seed = x * 12.9898 + z * 78.233;
                const rotY = (seed % 1) * Math.PI * 2;

                const c = Math.cos(rotY);
                const s = Math.sin(rotY);

                const offset = i * 16;
                matrices[offset + 0] = c * scale;
                matrices[offset + 1] = 0;
                matrices[offset + 2] = -s * scale;
                matrices[offset + 3] = 0;
                matrices[offset + 4] = 0;
                matrices[offset + 5] = scale;
                matrices[offset + 6] = 0;
                matrices[offset + 7] = 0;
                matrices[offset + 8] = s * scale;
                matrices[offset + 9] = 0;
                matrices[offset + 10] = c * scale;
                matrices[offset + 11] = 0;
                matrices[offset + 12] = x;
                matrices[offset + 13] = y;
                matrices[offset + 14] = z;
                matrices[offset + 15] = 1;
            }

            map[key] = { type, variant, count, matrices, originalIndices: indices };
        }

        return map;
    }, [data, treeInstanceBatches]);

    return (
        <group>
            {Object.entries(batches).map(([key, batch]) => (
                <InstancedTreeBatch
                    key={key}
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
