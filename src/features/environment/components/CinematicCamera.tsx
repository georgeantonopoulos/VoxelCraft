import React, { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { TerrainService } from '@features/terrain/logic/terrainService';

export const CinematicCamera: React.FC<{ spawnPos: [number, number, number] | null }> = ({ spawnPos }) => {
    const { camera } = useThree();
    const angle = useRef(0);
    const targetPosition = useRef(new THREE.Vector3());

    // Over the land even when the player waits in a cave below it.
    const surface = useMemo(() => (spawnPos ? TerrainService.getHeightAt(spawnPos[0], spawnPos[2]) : 0), [spawnPos]);

    useFrame((_state, delta) => {
        angle.current += delta * 0.03; // Even slower rotation
        const radius = 25; // Much closer so we don't stream too many chunks
        const centerX = spawnPos ? spawnPos[0] : 16;
        const centerZ = spawnPos ? spawnPos[2] : 16;

        const targetY = Math.max(spawnPos ? spawnPos[1] : 20, surface);
        const camY = targetY + 25; // Fly lower

        const x = centerX + Math.sin(angle.current) * radius;
        const z = centerZ + Math.cos(angle.current) * radius;

        targetPosition.current.set(x, camY, z);
        camera.position.lerp(targetPosition.current, 0.1);
        camera.lookAt(centerX, targetY, centerZ);
    });

    return null;
};
