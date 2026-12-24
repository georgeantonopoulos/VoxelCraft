import React, { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { getHollowStumpGeometry, hollowPose } from '@features/flora/trees/hollowStump';
import { getHollowBarkMaterial } from '@features/flora/trees/treeMaterials';

interface StumpLayerProps {
    positions: Float32Array; // Stride 6: x, y, z, nx, ny, nz
    chunkKey: string;
}

/** The instance sits this far below the surface point (RootHollow uses the same offset). */
const EMBED_OFFSET = 0.3;

// The inside of the hollow: darkening toward the floor, where a little Lumina still glows.
let innerMaterial: THREE.MeshStandardMaterial | null = null;
let floorMaterial: THREE.MeshStandardMaterial | null = null;
export const getHollowInteriorMaterials = () => {
    innerMaterial ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
    floorMaterial ??= new THREE.MeshStandardMaterial({
        color: '#15120e', roughness: 1, metalness: 0,
        emissive: new THREE.Color('#62e6d8'), emissiveIntensity: 0.16,
    });
    return { inner: innerMaterial, floor: floorMaterial };
};

/**
 * Instanced renderer for the dormant Root Hollow stumps: a procedural broken
 * ancient stump in the trees' own bark (see hollowStump.ts), hollow inside.
 */
export const StumpLayer = React.memo(({ positions }: StumpLayerProps) => {
    const barkRef = useRef<THREE.InstancedMesh>(null);
    const innerRef = useRef<THREE.InstancedMesh>(null);
    const floorRef = useRef<THREE.InstancedMesh>(null);
    const geo = useMemo(() => getHollowStumpGeometry(), []);
    const bark = useMemo(() => getHollowBarkMaterial(), []);
    const interior = useMemo(() => getHollowInteriorMaterials(), []);
    const count = positions.length / 6;

    useLayoutEffect(() => {
        const meshes = [barkRef.current, innerRef.current, floorRef.current];
        if (meshes.some((m) => !m) || count === 0) return;
        const dummy = new THREE.Object3D();
        for (let i = 0; i < count; i++) {
            const x = positions[i * 6], y = positions[i * 6 + 1], z = positions[i * 6 + 2];
            const pose = hollowPose(x, z, new THREE.Vector3(positions[i * 6 + 3], positions[i * 6 + 4], positions[i * 6 + 5]));
            dummy.position.set(x, y - EMBED_OFFSET, z);
            dummy.quaternion.copy(pose.quaternion);
            dummy.scale.setScalar(pose.scale);
            dummy.updateMatrix();
            for (const m of meshes) m!.setMatrixAt(i, dummy.matrix);
        }
        for (const m of meshes) {
            m!.instanceMatrix.needsUpdate = true;
            m!.computeBoundingSphere();
        }
    }, [positions, count]);

    if (count === 0) return null;
    return (
        <group>
            <instancedMesh ref={barkRef} args={[geo.bark, bark, count]} castShadow receiveShadow />
            <instancedMesh ref={innerRef} args={[geo.inner, interior.inner, count]} receiveShadow />
            <instancedMesh ref={floorRef} args={[geo.floor, interior.floor, count]} />
        </group>
    );
});
