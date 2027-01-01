import React, { forwardRef, useMemo } from 'react';
import * as THREE from 'three';
import { wispGeometry } from '@features/making/NestBoxMesh';
import { StickMesh } from '@features/interaction/components/UniversalTool';
import type { Agent } from './wildlifeSim';

/** What small birds carry home in their beaks (`nests.carried`). A handful of meshes that are only moved about. */
const MOST = 4;

export const Carried = forwardRef<THREE.Group>((_, ref) => {
  const { grass, grub, straw, green } = useMemo(() => ({
    grass: wispGeometry(), straw: new THREE.MeshStandardMaterial({ color: '#b59c62', roughness: 0.9 }),
    grub: new THREE.CapsuleGeometry(0.0032, 0.022, 4, 8).rotateZ(Math.PI / 2 - 0.35), green: new THREE.MeshStandardMaterial({ color: '#7d9a45', roughness: 0.6 }),
  }), []);
  return (
    <group ref={ref}>
      {Array.from({ length: MOST }, (_, i) => (
        <group key={i} position={[0, -900, 0]}>
          <mesh geometry={grass} material={straw} castShadow />
          <mesh geometry={grub} material={green} castShadow />
        </group>
      ))}
    </group>
  );
});
Carried.displayName = 'Carried';

/** The stick a fox or a wolf brings back, crosswise between its teeth. */
export const CarriedStick = forwardRef<THREE.Group>((_, ref) => <group ref={ref} position={[0, -900, 0]}><group rotation-z={Math.PI / 2}><StickMesh natural /></group></group>);
CarriedStick.displayName = 'CarriedStick';

/** After the birds: their beaks move with the pose. */
export const drawCarried = (list: readonly { a: Agent; what: 'grass' | 'food' }[], root: THREE.Group | null, beakOf: (a: Agent, out: THREE.Vector3) => THREE.Vector3 | null): void => root?.children.forEach((g, i) => {
  const one = list[i];
  if (!one || !beakOf(one.a, g.position)) { g.position.set(0, -900, 0); return; }
  g.rotation.set(0, one.a.yaw, 0);
  g.children[0].visible = one.what === 'grass'; g.children[1].visible = one.what === 'food';
});
