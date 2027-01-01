import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { stepsOf, walkOf } from '../logic/stairs';
import { Wood } from './PieceMeshes';
import { plank } from './TableMesh';
import { merged } from './WorkbenchMesh';

/**
 * Stairs: two broad boards on edge that climb from the ground to the floor,
 * and thick treads let in between them. Own frame: up the stairs +Y, across
 * +X, up +Z.
 */
const SIDE = 0.055, TREAD = 0.045;
/** How far a side board stands over the front edges of the treads, how far it goes below them, and into the ground (m). */
const OVER = 0.035, UNDER = 0.2, INTO = 0.16;

/** The outline of a side board: how far along (from the foot), how high (from the foot). */
const sideOutline = (run: number, rise: number): [number, number][] => {
  const { deep } = stepsOf(run, rise), k = rise / run, x = deep * 0.4;
  return [[x, -INTO], [Math.max(x + 0.05, (UNDER - INTO) / k), -INTO], [run, rise - UNDER], [run, rise - 0.004], [(rise - 0.004 - OVER) / k, rise - 0.004], [x, x * k + OVER]];
};

/** One side board, lying in the y-z plane, or turned so that its grain runs along +Y (`turned`). */
const side = (run: number, rise: number, turned: boolean): THREE.BufferGeometry => {
  const a = turned ? Math.atan2(rise, run) : 0, c = Math.cos(a), s = Math.sin(a);
  const shape = new THREE.Shape(sideOutline(run, rise).map(([p, q]) => { const y = p - run / 2, z = q - rise / 2; return new THREE.Vector2(y * c + z * s, z * c - y * s); }));
  // The shape's x is y here, its y is z, and it is as thick as x.
  return new THREE.ExtrudeGeometry(shape, { depth: SIDE, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 })
    .translate(0, 0, -SIDE / 2).applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
};

/** Middle of each tread: how far along, how high its middle lies. */
const treads = (run: number, rise: number): { y: number; z: number; deep: number }[] => {
  const { count, high, deep } = stepsOf(run, rise);
  return Array.from({ length: count - 1 }, (_, k) => ({ y: -run / 2 + (k + 1.5) * deep - 0.015, z: -rise / 2 + (k + 1) * high - TREAD / 2, deep: deep + 0.03 }));
};

/** The whole flight in one piece, for the ghost. */
export const stairsShape = (run: number, halfWidth: number, rise: number): THREE.BufferGeometry => {
  const parts = [-1, 1].map((s) => side(run, rise, false).translate(s * (halfWidth - SIDE / 2), 0, 0));
  for (const t of treads(run, rise)) parts.push(new THREE.BoxGeometry(halfWidth * 2 - SIDE * 2, t.deep, TREAD).toNonIndexed().translate(0, t.y, t.z));
  const one = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  return one;
};

/** What feet and things meet: one slope, so that nobody stumbles (corners of its hull). */
export const stairsHull = (run: number, halfWidth: number, rise: number): Float32Array => {
  const { foot, head } = walkOf(run, rise);
  return new Float32Array([-halfWidth, halfWidth].flatMap((x) => [x, ...foot, x, ...head, x, foot[0] + 0.1, foot[1] - 0.12, x, head[0], head[1] - 0.24]));
};

const COLORS = { side: '#5f4a33', tread: '#7a6246' };

export const StairsMesh: React.FC<{ run: number; halfWidth: number; rise: number; seed?: number }> = ({ run, halfWidth: W, rise, seed = 1 }) => {
  const parts = useMemo(() => ({
    side: side(run, rise, true),
    // Their grain runs across the stairs: laid out along +Y, and the whole turned.
    treads: merged(treads(run, rise).map((t, k) => plank(t.deep, W * 2 - SIDE * 1.2, TREAD, seed + k * 1.7).translate(t.y, 0, t.z))),
  }), [run, W, rise, seed]);
  useEffect(() => () => { parts.side.dispose(); parts.treads.dispose(); }, [parts]);
  const tilt = Math.atan2(rise, run);
  return (
    <group>
      {[-1, 1].map((s) => (
        <mesh key={s} geometry={parts.side} position={[s * (W - SIDE / 2), 0, 0]} rotation={[tilt, 0, 0]} castShadow receiveShadow>
          <Wood skin="timber" color={COLORS.side} seed={seed + s * 2.1} pithX={0.05} pithZ={-0.16} />
        </mesh>
      ))}
      <mesh geometry={parts.treads} rotation={[0, 0, Math.PI / 2]} castShadow receiveShadow>
        <Wood skin="timber" color={COLORS.tread} seed={seed + 5} pithX={0.04} pithZ={-0.2} />
      </mesh>
    </group>
  );
};
