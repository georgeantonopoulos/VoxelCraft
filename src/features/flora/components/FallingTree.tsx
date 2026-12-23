import React, { useRef, useMemo, useEffect, useLayoutEffect } from 'react';
import * as THREE from 'three';
import { getTreeLeafMaterial, getTreeWoodMaterial, treeBarkColor } from '@features/flora/trees/treeMaterials';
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

    // Drawn exactly as it stood: the standing trees' own materials, as one
    // instance at its old place in the chunk (which seeds its greens). New
    // materials here meant new shaders, and a two-second freeze per tree.
    const wooden = useRef<THREE.InstancedMesh>(null);
    const leafy = useRef<THREE.InstancedMesh>(null);
    const inChunk = (v: number) => ((v % 32) + 32) % 32;
    const at = useMemo(() => new THREE.Vector3(inChunk(position.x), position.y, inChunk(position.z)), [position.x, position.y, position.z]);
    useLayoutEffect(() => {
        // Same rotation formula as the worker's instance matrices (treeInstance.ts).
        const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (seed % 1) * Math.PI * 2);
        const place = new THREE.Matrix4().compose(at, turn, new THREE.Vector3(scale, scale, scale));
        for (const m of [wooden.current, leafy.current]) {
            if (!m) continue;
            m.setMatrixAt(0, place);
            m.instanceMatrix.needsUpdate = true;
            m.computeBoundingSphere();
        }
    }, [at, seed, scale]);
    const bark = treeBarkColor(type);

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

            <group position={[-at.x, -at.y, -at.z]}>
                <instancedMesh ref={wooden} args={[wood, getTreeWoodMaterial(type), 1]} castShadow receiveShadow />
                {leaves.getAttribute('position') && <instancedMesh ref={leafy} args={[leaves, getTreeLeafMaterial(type), 1]} castShadow receiveShadow />}
            </group>
        </RigidBody>
    );
};
