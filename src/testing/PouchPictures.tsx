import { crystalShape } from '@features/caves/geodeShape';
import { geodeMaterial } from '@features/caves/geodeLook';
import React from 'react';
import * as THREE from 'three';
import { litMaterial } from '@core/render/materials';
import { COPPER_SHADER } from '@core/graphics/GroundItemShaders';
import { copperUniforms } from '@core/graphics/scans';
import { nuggetGeometry } from '@features/building/logic/nuggetGeometry';
import { HingePair } from '@features/making/HingePair';
import { FishMesh } from '@features/food/foodMeshes';
import { fbm3 } from '@core/math/shapeNoise';
import { limb } from '@features/making/forageShapes';
import { EarthHeap, GlassLumps, SandHeap } from '@features/kiln/glassware';

/** Things of the pouch that are never seen lying about, only for their photographs. */
const metal = litMaterial({ baseMaterial: THREE.MeshStandardMaterial, vertexShader: COPPER_SHADER.vertex, fragmentShader: COPPER_SHADER.fragment, uniforms: copperUniforms() });

const lump = nuggetGeometry(1.3);
const Copper: React.FC = () => <mesh geometry={lump} material={metal} scale={[0.05, 0.037, 0.042]} />;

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

/** As it comes out of the pan: a round cake, flat on top. */
const golden = litMaterial({ baseMaterial: THREE.MeshStandardMaterial, vertexShader: COPPER_SHADER.vertex, fragmentShader: COPPER_SHADER.fragment, uniforms: copperUniforms(1.5, 1e3, 'bronze') });
const cake = new THREE.LatheGeometry([[0, -0.021], [0.022, -0.02], [0.041, -0.012], [0.052, 0.002], [0.0535, 0.009], [0.050, 0.013], [0.044, 0.0115], [0.02, 0.0095], [0, 0.009]].map(([r, y]) => new THREE.Vector2(r, y)), 64);
{
  const p = cake.attributes.position;
  for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.045 * Math.sin(3 * a + 1) + 0.025 * Math.sin(7 * a); p.setXYZ(i, p.getX(i) * k * 1.15, p.getY(i) + 0.002 * Math.sin(2 * a) + (fbm3(p.getX(i) * 40, 1, p.getZ(i) * 40, 3, 3) - 0.5) * 0.006, p.getZ(i) * k); }
  cake.computeVertexNormals();
}
const BronzeBar: React.FC = () => <mesh geometry={cake} material={golden} />;

/** Three points on one root. */
const cluster = crystalShape([{ at: [0, -0.04, 0], lean: [0.08, 1, 0.1], long: 0.1, wide: 0.017 }, { at: [0.012, -0.038, 0.004], lean: [0.75, 1, 0.2], long: 0.072, wide: 0.013 }, { at: [-0.012, -0.038, 0.006], lean: [-0.7, 1, 0.35], long: 0.06, wide: 0.012 }]);
cluster.setAttribute('aState', new THREE.Float32BufferAttribute(Array.from({ length: cluster.attributes.position.count }, () => [0.3, 0, 1, 1]).flat(), 4));
const Crystals: React.FC = () => <mesh geometry={cluster} material={geodeMaterial()} />;

export const POUCH_THINGS: Record<'copper' | 'hinges' | 'fibre' | 'sand' | 'earth' | 'glass' | 'bronze' | 'crystal' | 'fish', React.FC> = { copper: Copper, hinges: HingePair, fibre: Fibre, sand: SandHeap, earth: EarthHeap, glass: GlassLumps, bronze: BronzeBar, crystal: Crystals, fish: () => <FishMesh /> };
