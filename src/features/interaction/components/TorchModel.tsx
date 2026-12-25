import React from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { litMaterial } from '@core/render/materials';
import { CORD_SHADER, STICK_SHADER } from '@core/graphics/GroundItemShaders';
import { cordUniforms, woodUniforms } from '@core/graphics/scans';
import { ITEM_COLORS, ITEM_DIMENSIONS, createStickGeometry } from '@core/items/ItemGeometry';
import { forageGeometry, forageMaterial } from '@features/making/forageShapes';
import { TorchFlame } from './TorchFlame';

/**
 * A torch: a stick with its bark on, its head rolled in resin-soaked bark and
 * bound twice with twisted cord, burnt black and glowing where the flame sits.
 * Shared by the held and the placed torch. The bottom of the handle is at
 * y = 0; the flame burns from the torn rim of the roll.
 */

export const TORCH_HEAD = 0.15;

const fract = (v: number) => v - Math.floor(v);
const rough = (i: number, k: number) => fract(Math.sin(i * 12.9898 + k * 78.233) * 43758.5453);
/** Noise around the roll that closes on itself. */
const ragged = (a: number, k: number) => Math.sin(a * 3 + k) * 0.4 + Math.sin(a * 7 + k * 2.3) * 0.35 + Math.sin(a * 13 + k * 4.1) * 0.25;

/** One turn of bark around the head: open ended, a torn rim, its edge standing off a little where the roll ends. */
const roll = (radius: number, from: number, to: number, k: number): THREE.BufferGeometry => {
  const around = 40, rings = 9;
  const g = new THREE.CylinderGeometry(radius, radius, 1, around, rings, true);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = p.getY(i) + 0.5, a = Math.atan2(p.getZ(i), p.getX(i)), turn = fract((a + k) / (Math.PI * 2));
    const top = to + ragged(a, k) * 0.018, low = from + ragged(a, k + 5) * 0.006;
    // Drawn in where the cords hold it, flaring at the rim.
    const bound = Math.exp(-(((u - 0.28) / 0.07) ** 2)) + Math.exp(-(((u - 0.62) / 0.07) ** 2));
    const r = radius * (1 + ragged(a * 2, k + 2) * 0.03 - bound * 0.05 + Math.max(0, u - 0.8) * (0.5 + ragged(a, k + 8) * 0.5)) + turn * 0.005;
    p.setXYZ(i, Math.cos(a) * r, low + (top - low) * u, Math.sin(a) * r);
  }
  g.computeVertexNormals();
  return g;
};

const cord = (radius: number, y: number, turns: number, k: number): THREE.BufferGeometry => {
  const points = Array.from({ length: turns * 18 + 1 }, (_, i) => {
    const t = i / (turns * 18), a = t * turns * Math.PI * 2 + k;
    return new THREE.Vector3(Math.cos(a) * radius, y + t * turns * 0.0095 + (rough(i, k) - 0.5) * 0.0012, Math.sin(a) * radius);
  });
  // The loose end hangs down.
  const last = points[points.length - 1];
  points.push(new THREE.Vector3(last.x * 1.07, last.y - 0.012, last.z * 1.07 + 0.004), new THREE.Vector3(last.x * 1.1, last.y - 0.045, last.z * 1.05 + 0.007));
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), turns * 40, 0.0052, 7, false);
};

const parts = (() => {
  let made: { head: THREE.BufferGeometry; cords: THREE.BufferGeometry; bark: THREE.Material; rolled: THREE.Material; fibre: THREE.Material } | null = null;
  return () => (made ??= {
    head: mergeGeometries([roll(0.041, 0.012, TORCH_HEAD, 0.4), roll(0.047, 0, TORCH_HEAD - 0.028, 2.7)]),
    cords: mergeGeometries([cord(0.052, 0.026, 3, 0.3), cord(0.053, 0.072, 3, 2.1)]),
    bark: litMaterial({
      baseMaterial: THREE.MeshStandardMaterial, vertexShader: STICK_SHADER.vertex, fragmentShader: STICK_SHADER.fragment,
      uniforms: woodUniforms({ skin: 'oak', color: '#8d7a62', seed: 5.2, spin: true, zoom: 0.32 }), metalness: 0,
    }),
    rolled: litMaterial({
      baseMaterial: THREE.MeshStandardMaterial, vertexShader: STICK_SHADER.vertex, fragmentShader: STICK_SHADER.fragment, side: THREE.DoubleSide,
      uniforms: woodUniforms({ skin: 'acacia', color: '#d8c9ab', seed: 2.6, zoom: 0.28, burnt: [0.075, 0.125, 1] }), metalness: 0,
    }),
    fibre: litMaterial({
      baseMaterial: THREE.MeshStandardMaterial, vertexShader: CORD_SHADER.vertex, fragmentShader: CORD_SHADER.fragment,
      uniforms: cordUniforms(ITEM_COLORS.lashing.leather, 90), metalness: 0,
    }),
  });
})();

/** Resin smeared over the roll, run down and set. */
const coat = (() => {
  let made: THREE.BufferGeometry | null = null;
  return () => (made ??= mergeGeometries(Array.from({ length: 9 }, (_, i) => {
    const a = i * 2.4 + rough(i, 3), y = 0.02 + rough(i, 5) * 0.085, long = 0.6 + rough(i, 7) * 0.65;
    const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), down = new THREE.Vector3(0, -1, 0);
    const m = new THREE.Matrix4().makeBasis(down.clone().multiplyScalar(long), out.clone().multiplyScalar(0.55), new THREE.Vector3().crossVectors(down, out).multiplyScalar(0.62));
    return forageGeometry('resin').clone().applyMatrix4(m.setPosition(out.x * 0.049, y, out.z * 0.049));
  }))!);
})();

export const TorchModel: React.FC<{ length: number; flameScale?: number; /** Coated with resin: burns in the rain. */ pitch?: boolean }> = ({ length, flameScale = 1, pitch = false }) => {
  const p = parts();
  return (
    <group>
      <mesh geometry={createStickGeometry(false)} material={p.bark} position={[0, (length + 0.04) / 2, 0]} scale={[0.9, (length + 0.04) / ITEM_DIMENSIONS.stick.height, 0.9]} castShadow receiveShadow />
      <mesh geometry={p.head} material={p.rolled} position={[0, length - 0.02, 0]} castShadow receiveShadow />
      <mesh geometry={p.cords} material={p.fibre} position={[0, length - 0.02, 0]} castShadow receiveShadow />
      {pitch && <mesh geometry={coat()} material={forageMaterial('resin')} position={[0, length - 0.02, 0]} castShadow receiveShadow />}
      <TorchFlame position={[0, length + TORCH_HEAD - 0.06, 0]} scale={flameScale} width={0.19} height={0.36} phase={3.1} />
      <TorchFlame position={[0.018, length + TORCH_HEAD - 0.07, 0.012]} scale={flameScale} width={0.13} height={0.2} phase={11.7} />
    </group>
  );
};
