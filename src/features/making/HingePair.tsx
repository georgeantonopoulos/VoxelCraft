import React from 'react';
import * as THREE from 'three';
import { litMaterial } from '@core/render/materials';
import { COPPER_SHADER } from '@core/graphics/GroundItemShaders';
import { copperUniforms } from '@core/graphics/scans';

const metal = litMaterial({ baseMaterial: THREE.MeshStandardMaterial, vertexShader: COPPER_SHADER.vertex, fragmentShader: COPPER_SHADER.fragment, uniforms: copperUniforms() });

/** A strap as it is beaten out: broad at the knuckle, drawn to a rounded end. */
const strap = (() => {
  const s = new THREE.Shape();
  s.moveTo(-0.05, -0.021); s.lineTo(0.03, -0.012); s.absarc(0.04, 0, 0.016, -2.2, 2.2, false); s.lineTo(-0.05, 0.021); s.closePath();
  for (const x of [-0.03, 0.0, 0.04]) { const hole = new THREE.Path(); hole.absarc(x, 0, 0.0042, 0, Math.PI * 2, true); s.holes.push(hole); }
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.003, bevelEnabled: true, bevelSize: 0.0016, bevelThickness: 0.0016, bevelSegments: 2, curveSegments: 14 });
  g.computeVertexNormals();
  return g;
})();
const knuckle = new THREE.CylinderGeometry(0.0085, 0.0085, 0.05, 18);
/** The pair as it lies on the stump and in its photograph. */
export const HingePair: React.FC = () => (
  <>
    {[0, 1].map((i) => (
      <group key={i} position={[i * 0.008, i * -0.062, i * 0.004]} rotation={[0, 0, i ? -0.1 : 0.06]}>
        <mesh geometry={strap} material={metal} />
        <mesh geometry={knuckle} material={metal} position={[-0.056, 0, 0.002]} />
      </group>
    ))}
  </>
);
