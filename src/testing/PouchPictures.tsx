import React from 'react';
import * as THREE from 'three';
import { litMaterial } from '@core/render/materials';
import { COPPER_SHADER } from '@core/graphics/GroundItemShaders';
import { copperUniforms } from '@core/graphics/scans';
import { nuggetGeometry } from '@features/building/logic/nuggetGeometry';
import { limb } from '@features/making/forageShapes';
import { EarthHeap, GlassLumps, SandHeap } from '@features/kiln/glassware';

/** Things of the pouch that are never seen lying about, only for their photographs. */
const metal = litMaterial({ baseMaterial: THREE.MeshStandardMaterial, vertexShader: COPPER_SHADER.vertex, fragmentShader: COPPER_SHADER.fragment, uniforms: copperUniforms() });

const lump = nuggetGeometry(1.3);
const Copper: React.FC = () => <mesh geometry={lump} material={metal} scale={[0.05, 0.037, 0.042]} />;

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
const Hinges: React.FC = () => (
  <>
    {[0, 1].map((i) => (
      <group key={i} position={[i * 0.008, i * -0.062, i * 0.004]} rotation={[0, 0, i ? -0.1 : 0.06]}>
        <mesh geometry={strap} material={metal} />
        <mesh geometry={knuckle} material={metal} position={[-0.056, 0, 0.002]} />
      </group>
    ))}
  </>
);

/** A handful of long grass, held together by one of its own blades. */
const straw = ['#a8a05c', '#8f9450', '#b9ac6c', '#7d8747'].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 }));
const blades = Array.from({ length: 30 }, (_, i) => {
  const a = i * 2.4, r = 0.012 * Math.sqrt(i / 30), fan = 2.2 + (i % 5) * 0.35, x = Math.cos(a) * r, z = Math.sin(a) * r, up = 0.1 + (i % 7) * 0.007;
  return limb([new THREE.Vector3(x * 2, -0.085 - (i % 4) * 0.006, z * 2), new THREE.Vector3(x, -0.01, z), new THREE.Vector3(x * fan, up * 0.6, z * fan), new THREE.Vector3(x * fan * 2, up, z * fan * 2)], (t) => 0.0024 * (1 - 0.75 * t), 14, 5);
});
const band = new THREE.TorusGeometry(0.0125, 0.0028, 7, 26);
const Fibre: React.FC = () => (
  <>
    {blades.map((g, i) => <mesh key={i} geometry={g} material={straw[i % straw.length]} />)}
    {[-0.014, -0.009, -0.004].map((y, i) => <mesh key={y} geometry={band} material={straw[2]} position={[0, y, 0]} rotation={[Math.PI / 2 + i * 0.12 - 0.1, 0, 0]} />)}
  </>
);

export const POUCH_THINGS: Record<'copper' | 'hinges' | 'fibre' | 'sand' | 'earth' | 'glass', React.FC> = { copper: Copper, hinges: Hinges, fibre: Fibre, sand: SandHeap, earth: EarthHeap, glass: GlassLumps };
