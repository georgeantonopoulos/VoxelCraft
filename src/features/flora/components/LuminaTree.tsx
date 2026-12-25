import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { RigidBody, CylinderCollider } from '@react-three/rapier';
import { TreeGeometryFactory } from '@features/flora/logic/TreeGeometryFactory';
import { createLuminaTreeMaterials } from '@features/flora/trees/treeMaterials';
import { DRAW_ORDER } from '@core/render/drawOrder';
import { PooledPointLight, type VirtualPointLight } from '@core/graphics/PointLightPool';

/**
 * LuminaTree: the tree a restored Root Hollow grows.
 *
 * An oak of the forest (same geometry, bark and leaves), a little grander, grown
 * in front of the player: a shoot that climbs, branches, thickens and comes into
 * leaf from the inside out, a whole tree at every moment. Light runs ahead of
 * the wood and goes out at the twigs; leaves open lit and turn green. A few keep
 * their light, and thin threads of it stay in the bark (`LUMINA` in treeMaterials).
 */

const GROW_SECONDS = 22;
/** The shoot already stands inside the stump when the light goes down into it. */
const HIDDEN = 0.14;
const TREE_SCALE = 1.4;
const ONE = new THREE.Matrix4();
const place = (mesh: THREE.InstancedMesh | null) => { mesh?.setMatrixAt(0, ONE); };

export const LuminaTree: React.FC<{
  seed: number;
  /** Grow instantly (hollow was already restored when it loaded). */
  grown?: boolean;
  userData?: Record<string, unknown>;
}> = ({ seed, grown = false, userData }) => {
  const variant = Math.abs(Math.floor(seed)) % 4;
  const geo = useMemo(() => TreeGeometryFactory.getGrowingOak(variant), [variant]);
  const height = useMemo(() => {
    const g = geo.wood;
    if (!g.boundingBox) g.computeBoundingBox();
    return g.boundingBox ? g.boundingBox.max.y : 8;
  }, [geo]);

  const growth = useRef(grown ? 1 : 0);
  const lightRef = useRef<VirtualPointLight>(null);
  const uniforms = useMemo(() => ({ uGrowth: { value: growth.current }, uGrowthLast: { value: growth.current }, uReach: { value: geo.reach } }), [geo]);
  const mats = useMemo(() => createLuminaTreeMaterials(uniforms), [uniforms]);
  useEffect(() => () => { mats.wood.dispose(); mats.leaves.dispose(); }, [mats]);

  useFrame((_s, delta) => {
    growth.current = Math.min(1, growth.current + Math.min(delta, 0.1) / GROW_SECONDS);
    // It sets off slowly, and settles slowly.
    const u = growth.current, g = HIDDEN + (1 - HIDDEN) * THREE.MathUtils.lerp(u, u * u * (3 - 2 * u), 0.55);
    uniforms.uGrowthLast.value = uniforms.uGrowth.value;
    uniforms.uGrowth.value = g;
    if (lightRef.current) lightRef.current.intensity = 0.3 + 0.9 * g * (1 - 0.5 * g);
  });

  return (
    <group scale={TREE_SCALE}>
      {/* One instance each: the trees' shaders sway instances. */}
      <instancedMesh ref={place} args={[geo.wood, mats.wood, 1]} renderOrder={DRAW_ORDER.wood} castShadow receiveShadow />
      <instancedMesh ref={place} args={[geo.leaves, mats.leaves, 1]} renderOrder={DRAW_ORDER.leaves} castShadow receiveShadow />
      <PooledPointLight ref={lightRef} position={[0, height * 0.7, 0]} color="#62e6d8" intensity={0} distance={16} decay={1.6} />
      <RigidBody type="fixed" colliders={false} userData={userData}>
        <CylinderCollider args={[height * 0.35, 0.45]} position={[0, height * 0.35, 0]} />
      </RigidBody>
    </group>
  );
};
