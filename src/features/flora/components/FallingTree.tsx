import React, { useRef, useMemo, useEffect } from 'react';
import * as THREE from 'three';
import { createFelledMaterials, treeBarkColor } from '@features/flora/trees/treeMaterials';
import { RigidBody, CylinderCollider, type RapierRigidBody } from '@react-three/rapier';
import { TreeGeometryFactory } from '@features/flora/logic/TreeGeometryFactory';
import { TreeType } from '@features/terrain/logic/VegetationConfig';

interface FallingTreeProps {
    position: THREE.Vector3;
    type: number;
    seed: number; // treeSeed(localX, localZ) of the static tree
    /** Static instance scale and geometry variant, so the felled copy matches. */
    scale: number;
    /** Identifies the trunk for sawing (userData and fallenTreeBodies). */
    id: string;
    variant: number;
}

/** Live felled-tree bodies by id, so a saw stroke can find the trunk it hit. */
export const fallenTreeBodies = new Map<string, { body: RapierRigidBody; type: number; scale: number; bark: string }>();

export const FallingTree: React.FC<FallingTreeProps> = ({ id, position, type, seed, scale, variant }) => {
    const bodyRef = useRef<RapierRigidBody>(null);
    const { wood, leaves } = useMemo(() => TreeGeometryFactory.getTreeGeometry(type, variant), [type, variant]);

    // Same rotation formula as the worker's instance matrices (treeInstance.ts).
    const rotation = useMemo(() => (seed % 1) * Math.PI * 2, [seed]);

    // The standing tree's own materials; its place in the chunk seeds the same greens.
    const materials = useMemo(() => {
        const inChunk = (v: number) => ((v % 32) + 32) % 32;
        return createFelledMaterials(type, { origin: new THREE.Vector3(inChunk(position.x), position.y, inChunk(position.z)) });
    }, [type, position.x, position.y, position.z]);
    const bark = treeBarkColor(type);

    // Materials are created per felled tree; R3F does not dispose objects passed as props.
    useEffect(() => () => {
        Object.values(materials).forEach((m) => m.dispose());
    }, [materials]);

    useEffect(() => {
        if (bodyRef.current) fallenTreeBodies.set(id, { body: bodyRef.current, type, scale, bark });
        return () => { fallenTreeBodies.delete(id); };
    }, [id, type, scale, bark]);

    return (
        <RigidBody
            ref={bodyRef}
            position={position}
            userData={{ type: 'fallen_tree', id }}
            colliders={false}
            type="dynamic"
            linearDamping={6.0}
            angularDamping={8.0}
            mass={150 * scale}
            friction={3.0}
            restitution={0}
        >
            {/* Approximate collider for the trunk - positioned so it pivots from the base slightly */}
            <CylinderCollider args={[2.0 * scale, 0.35 * scale]} position={[0, 2.0 * scale, 0]} friction={3.0} restitution={0} />

            <group rotation={[0, rotation, 0]} scale={[scale, scale, scale]}>
                <mesh geometry={wood} material={materials.wood} castShadow receiveShadow />
                <mesh geometry={leaves} material={materials.leaves} customDepthMaterial={materials.depth} castShadow receiveShadow />
            </group>
        </RigidBody>
    );
};
