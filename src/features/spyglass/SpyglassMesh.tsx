import React from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { litMaterial } from '@core/render/materials';
import { COPPER_SHADER } from '@core/graphics/GroundItemShaders';
import { copperUniforms } from '@core/graphics/scans';
import { cordMaterial, winding } from '@features/making/cord';
import { windowGlass } from '@features/kiln/glassware';

const once = <T,>(make: () => T): (() => T) => { let made: T | null = null; return () => (made ??= make()); };

/** Two tubes of beaten bronze, one drawn out of the other, with rolled rims: [radius, height] from the eye (-Y) round the outside to the front, and back in. */
const OUTLINE: readonly [number, number][] = [
  [0.0075, -0.108], [0.0165, -0.112], [0.0195, -0.109], [0.0195, -0.104], [0.0158, -0.1], [0.0158, -0.018],
  [0.0205, -0.016], [0.0228, -0.013], [0.0228, -0.007], [0.0208, -0.004], [0.0212, 0.088], [0.0245, 0.091], [0.0262, 0.096], [0.0262, 0.106], [0.0245, 0.11], [0.0222, 0.108], [0.0205, 0.098], [0.0195, 0.07],
];
const tube = once(() => {
  const g = new THREE.LatheGeometry(OUTLINE.map(([r, y]) => new THREE.Vector2(r, y)), 40);
  // Beaten by hand over a stick: never quite round.
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const a = Math.atan2(v.z, v.x), k = 1 + 0.012 * Math.sin(a * 3 + v.y * 60) + 0.008 * Math.sin(a * 5 - v.y * 95);
    p.setXYZ(i, v.x * k, v.y, v.z * k);
  }
  g.computeVertexNormals();
  // The seam of the lathe is closed again.
  const n = g.attributes.normal, rows = OUTLINE.length;
  for (let r = 0; r < rows; r++) {
    const last = 40 * rows + r;
    v.set(n.getX(r) + n.getX(last), n.getY(r) + n.getY(last), n.getZ(r) + n.getZ(last)).normalize();
    n.setXYZ(r, v.x, v.y, v.z); n.setXYZ(last, v.x, v.y, v.z);
  }
  return g;
});
const grip = once(() => mergeGeometries([winding(0.0222, 0.012, 10, 0.0021), winding(0.0168, -0.034, 3, 0.0016)])!);
/** Ground out of a crystal, bulging a little. */
const lens = once(() => new THREE.SphereGeometry(0.052, 28, 8, 0, Math.PI * 2, 0, 0.415).translate(0, 0.098 - 0.052 * Math.cos(0.415), 0));
const metal = once(() => litMaterial({ baseMaterial: THREE.MeshStandardMaterial, vertexShader: COPPER_SHADER.vertex, fragmentShader: COPPER_SHADER.fragment, uniforms: copperUniforms(6, 1e3, 'bronze'), side: THREE.DoubleSide }) as THREE.Material);

/** Its front is up (+Y). */
export const SpyglassMesh: React.FC = () => (
  <group>
    <mesh geometry={tube()} material={metal()} castShadow receiveShadow />
    <mesh geometry={grip()} material={cordMaterial()} castShadow receiveShadow />
    <mesh geometry={lens()} material={windowGlass()} />
  </group>
);
