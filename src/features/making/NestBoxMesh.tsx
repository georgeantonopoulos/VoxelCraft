import React from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { plank } from '@features/building/components/TableMesh';
import { Wood } from '@features/building/components/PieceMeshes';
import { cordOf } from './cord';
import { NESTBOX as B } from './nestBox';

/**
 * A nest box of six short boards, about its own middle: the wall it hangs on
 * is behind it (-Z), the hole looks out (+Z). Its roof leans forward, so rain
 * runs off before the hole; a longer board behind it is what it hangs by.
 */

let made: { sides: THREE.BufferGeometry; front: THREE.BufferGeometry; roof: THREE.BufferGeometry; floor: THREE.BufferGeometry; dark: THREE.BufferGeometry; peg: THREE.BufferGeometry } | null = null;
/** Its grain across the box, its face up and leaning forward. */
const ROOF = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeRotationX(Math.atan2(B.slope, B.deep)).multiply(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0))));
const FLOOR = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)));
const dark = new THREE.MeshBasicMaterial({ color: '#0c0805' });

const shapes = () => {
  if (made) return made;
  const { half: W, deep: D, tall: H, board: T, slope } = B, out = D / 2;
  // The front with its hole, rounded at the rim by many small knives.
  const face = new THREE.Shape([[-W, -H / 2], [W, -H / 2], [W, H / 2 - slope], [-W, H / 2 - slope]].map(([x, y]) => new THREE.Vector2(x, y)));
  const hole = new THREE.Path();
  hole.absarc(0, B.hole.y, B.hole.r, 0, Math.PI * 2, true);
  face.holes.push(hole);
  const front = new THREE.ExtrudeGeometry(face, { depth: T - 0.004, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelOffset: -0.002, bevelSegments: 2, curveSegments: 28 }).translate(0, 0, out - T + 0.002);
  // The side boards are cut to the slope of the roof.
  const side = (s: number) => {
    const cut = new THREE.Shape([[-out + T, -H / 2], [out - T, -H / 2], [out - T, H / 2 - slope + 0.004], [-out + T, H / 2 - 0.004]].map(([x, y]) => new THREE.Vector2(x, y)));
    return new THREE.ExtrudeGeometry(cut, { depth: T - 0.004, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelOffset: -0.002, bevelSegments: 1 })
      .rotateY(-Math.PI / 2).translate(s > 0 ? W - 0.002 : -W + T - 0.002, 0, 0);
  };
  const strip = (g: THREE.BufferGeometry) => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); return n; };
  const back = plank(W * 2 + 0.012, H + 0.13, T, 3).translate(0, 0.012, -out + T / 2);
  // Boards keep their grain along their own Y, so these are turned as they are set, not here.
  const floor = plank(D - T * 2, W * 2 - T * 2, T, 5), roof = plank(D * 1.36, W * 2 + 0.055, T, 7);
  const inner = new THREE.BoxGeometry((W - T) * 2 - 0.002, H - slope - T, D - T * 2 - 0.002).translate(0, -slope / 2, 0);
  inner.index!.array.reverse(); // seen from within only
  const peg = new THREE.CylinderGeometry(0.0055, 0.0065, B.peg.long + T, 10);
  const uv = (g: THREE.BufferGeometry) => { if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2)); return g; };
  made = { sides: mergeGeometries([side(1), side(-1), back].map((g) => uv(strip(g))))!, front: uv(strip(front)), roof, floor, dark: inner, peg };
  return made;
};

export const NestBoxMesh: React.FC<{ scale?: number }> = ({ scale = 1 }) => {
  const s = shapes();
  return (
    <group scale={scale}>
      <mesh geometry={s.sides} castShadow receiveShadow><Wood skin="timber" color="#7b6246" seed={2} pithX={0.05} pithZ={-0.1} /></mesh>
      <mesh geometry={s.front} castShadow receiveShadow><Wood skin="timber" color="#8a6f50" seed={6} pithX={-0.03} pithZ={-0.12} /></mesh>
      <mesh geometry={s.floor} position={[0, -B.tall / 2 + B.board / 2 + 0.006, 0]} rotation={FLOOR} castShadow receiveShadow><Wood skin="timber" color="#7b6246" seed={5} pithX={0.05} pithZ={-0.1} /></mesh>
      <mesh geometry={s.roof} position={[0, B.tall / 2 - B.slope / 2 + B.board * 0.62, B.deep * 0.17]} rotation={ROOF} castShadow receiveShadow><Wood skin="timber" color="#5f4b36" seed={9} pithX={0.06} pithZ={-0.1} /></mesh>
      <mesh geometry={s.peg} position={[0, B.peg.y, B.deep / 2 + B.peg.long / 2 - B.board / 2]} rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow><Wood skin="timber" color="#6b543a" seed={4} /></mesh>
      <mesh geometry={s.dark} material={dark} />
    </group>
  );
};

/** What a bird brings: a wisp of dry grass across its beak, or something small and green that still moves. */
export const wispGeometry = (): THREE.BufferGeometry => mergeGeometries([0, 1, 2, 3, 4].map((i) => {
  const r = (k: number) => Math.sin(i * 12.9 + k * 78.2) * 0.5, long = 0.045 + 0.02 * r(1);
  return cordOf([-1, -0.4, 0, 0.45, 1].map((t) => new THREE.Vector3(t * long, -0.012 * t * t + 0.004 * r(2) + t * 0.008 * r(3), 0.004 * r(4) - 0.014 * Math.abs(t) * (0.6 + r(5)))), 0.0009);
}))!;
