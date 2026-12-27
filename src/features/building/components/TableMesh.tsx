import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { barkOf } from '@features/flora/trees/treeMaterials';
import { STOOL_SIZE, TABLE_SIZE } from '../logic/pieces';
import { Wood } from './PieceMeshes';
import { hewn, legPose, merged } from './WorkbenchMesh';

/**
 * The table: three boards pegged onto a frame of rails between four squared
 * legs, with a stretcher low down to rest the feet on. The stool: half a log,
 * its flat side up and the bark left underneath, on four legs that spread and
 * come through the seat. Own frame of both: long side +Y, depth X, up +Z.
 */

const NO_REACH: readonly number[] = [0, 0, 0, 0];
const LEG_WOOD = '#5f4931';
const TOP_WOOD = '#6d5439';
const END_WOOD = '#7f684a';

/** Same number, same wobble: no two boards end at quite the same place. */
const rnd = (n: number): number => { const v = Math.sin(n * 91.7) * 43758.5453; return v - Math.floor(v); };

const useParts = <T extends Record<string, THREE.BufferGeometry>>(make: () => T, deps: React.DependencyList): T => {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const parts = useMemo(make, deps);
  useEffect(() => () => Object.values(parts).forEach((g) => g.dispose()), [parts]);
  return parts;
};

/** A sawn board, planed by use: edges a little out of true, and rounded where hands and arms go over them. */
export const plank = (wide: number, length: number, thick: number, seed: number): THREE.BufferGeometry => {
  const round = Math.min(0.009, thick * 0.3), w = wide / 2, h = thick / 2;
  // Its cross-section, once round; every corner is cut twice.
  const ring: [number, number][] = [[1, 1], [-1, 1], [-1, -1], [1, -1]].flatMap(([x, z]) => {
    const pts: [number, number][] = [0, 0.29, 1].map((k) => [x * (w - round * (1 - Math.sqrt(1 - (1 - k) ** 2)) ), z * (h - round * (1 - Math.sqrt(1 - k ** 2)))]);
    return x * z > 0 ? pts : pts.reverse();
  });
  const rows = 28, n = ring.length, pos: number[] = [], index: number[] = [];
  const edge = (y: number, s: number) => 0.0022 * (Math.sin(y * 5.1 + seed * 3 + s * 2) + 0.6 * Math.sin(y * 13.7 + seed + s * 5));
  for (let r = 0; r <= rows; r++) {
    // The last centimetre rounds off as well.
    const t = r / rows, y = (t - 0.5) * length, end = r === 0 || r === rows ? round * 0.6 : 0;
    const at = r === 1 ? -length / 2 + round * 0.6 : r === rows - 1 ? length / 2 - round * 0.6 : y;
    for (const [x, z] of ring) pos.push(x - Math.sign(x) * end + edge(at, Math.sign(x)) , at, z - Math.sign(z) * end + 0.0008 * Math.sin(at * 9 + x * 40 + seed));
    if (r < rows) for (let k = 0; k < n; k++) { const i = r * n + k, j = r * n + (k + 1) % n; index.push(i, i + n, j, j, i + n, j + n); }
  }
  for (const [first, flip] of [[0, false], [rows * n, true]] as const) for (let k = 1; k < n - 1; k++) index.push(...(flip ? [first, first + k + 1, first + k] : [first, first + k, first + k + 1]));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  const out = toCreasedNormals(g, 0.6);
  g.dispose();
  return out;
};

const T = TABLE_SIZE, TABLE_HALF = T.height / 2, UNDER = TABLE_HALF - T.top;
const LEG = 0.075;

export const TableMesh: React.FC<{ feet?: readonly number[]; seed?: number }> = ({ feet = NO_REACH, seed = 1 }) => {
  const [a, b, c, d] = feet;
  const parts = useParts(() => {
    const legs = merged([a, b, c, d].map((down, k) => {
      const { foot } = T.legs[k], tall = T.height - T.top + down;
      // Thinner towards the foot.
      return hewn(tall, LEG, LEG, seed + k * 3, 1.28).rotateX(Math.PI / 2).translate(foot[0], foot[1], UNDER - tall / 2);
    }));
    const wide = (T.halfWidth * 2 - 0.012) / 3;
    const boards = merged([-1, 0, 1].map((n) => {
      const length = T.length - rnd(seed + n) * 0.014;
      return plank(wide, length, T.top, seed + n * 5).translate(n * (wide + 0.003), (rnd(seed + n + 7) - 0.5) * 0.008, UNDER + T.top / 2);
    }));
    const [x, y] = T.legs[3].foot;
    // Along the table: the rails under the boards, and the stretcher.
    const along = merged([
      ...[-1, 1].map((s) => hewn(y * 2 - LEG, 0.028, 0.09, seed + 11 + s, 1).translate(s * (x - 0.005), 0, UNDER - 0.047)),
      hewn(y * 2, 0.05, 0.055, seed + 14, 1, 0.006).translate(0, 0, -TABLE_HALF + 0.155),
    ]);
    // Across it; drawn along +Y and turned, for the grain.
    const across = merged([-1, 1].flatMap((s) => [
      hewn(x * 2 - LEG, 0.028, 0.09, seed + 17 + s, 1).translate(s * (y - 0.005), 0, UNDER - 0.047),
      hewn(x * 2 - LEG * 0.6, 0.045, 0.055, seed + 21 + s, 1).translate(s * y, 0, -TABLE_HALF + 0.155),
    ]));
    // Pegs through the boards into the rails.
    const pegs = merged([-1, 0, 1].flatMap((n) => [-1, 1].map((s) =>
      new THREE.CylinderGeometry(0.011, 0.011, 0.012, 7).rotateX(Math.PI / 2).translate(n * (wide + 0.005) + (rnd(seed + n * 3 + s) - 0.5) * 0.05, s * y, TABLE_HALF - 0.002))));
    return { legs, boards, along, across, pegs };
  }, [a, b, c, d, seed]);
  return (
    <group>
      <mesh geometry={parts.legs} castShadow receiveShadow><Wood skin="timber" color={LEG_WOOD} seed={seed} pithX={0.04} pithZ={-0.06} /></mesh>
      <mesh geometry={parts.boards} castShadow receiveShadow><Wood skin="timber" color={TOP_WOOD} seed={seed + 2} pithX={0.06} pithZ={-0.17} /></mesh>
      <mesh geometry={parts.along} castShadow receiveShadow><Wood skin="timber" color={LEG_WOOD} seed={seed + 5} pithZ={-0.09} /></mesh>
      <mesh geometry={parts.across} rotation={[0, 0, -Math.PI / 2]} castShadow receiveShadow><Wood skin="timber" color={LEG_WOOD} seed={seed + 6} pithZ={-0.09} /></mesh>
      <mesh geometry={parts.pegs} receiveShadow><Wood skin="timber" color={END_WOOD} seed={seed + 9} /></mesh>
    </group>
  );
};

const S = STOOL_SIZE, STOOL_HALF = S.height / 2;

/** Half a log, flat side up: its round underside with the bark on. */
const halfRound = (): THREE.BufferGeometry => {
  const rows = 12, cols = 14, pos: number[] = [], uv: number[] = [], index: number[] = [];
  for (let r = 0; r <= rows; r++) for (let k = 0; k <= cols; k++) {
    const y = (r / rows - 0.5) * S.length, turn = Math.PI * (k / cols), lump = 1 + (rnd(r * 5 + k * 3) - 0.5) * 0.035;
    pos.push(Math.cos(turn) * S.halfWidth * lump, y, STOOL_HALF - 0.012 - Math.sin(turn) * (S.top - 0.012) * lump);
    uv.push(k / cols, r / rows);
    if (r < rows && k < cols) { const i = r * (cols + 1) + k, up = i + cols + 1; index.push(i, i + 1, up, i + 1, up + 1, up); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
};

/** The sawn ends and the seat itself, worn a little hollow where one sits. */
const sawnFaces = (): THREE.BufferGeometry => {
  const seat = new THREE.BoxGeometry(S.halfWidth * 1.99, S.length, 0.014, 10, 12, 1).translate(0, 0, STOOL_HALF - 0.007);
  const p = seat.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) if (p.getZ(i) > STOOL_HALF - 0.004) {
    p.setZ(i, p.getZ(i) - 0.007 * Math.exp(-((p.getX(i) / 0.1) ** 2) - (p.getY(i) / 0.14) ** 2));
  }
  seat.computeVertexNormals();
  const ends = [-1, 1].map((s) => {
    const g = new THREE.CircleGeometry(1, 20, Math.PI, Math.PI).scale(S.halfWidth * 0.99, S.top - 0.013, 1).rotateX(Math.PI / 2);
    if (s < 0) return g.translate(0, -S.length / 2, STOOL_HALF - 0.012);
    return g.rotateZ(Math.PI).translate(0, S.length / 2, STOOL_HALF - 0.012);
  });
  return merged([seat, ...ends]);
};

export const StoolMesh: React.FC<{ bark: string; feet?: readonly number[]; seed?: number }> = ({ bark, feet = NO_REACH, seed = 1 }) => {
  const [a, b, c, d] = feet;
  const parts = useParts(() => ({
    bark: halfRound(),
    faces: sawnFaces(),
    legs: merged([a, b, c, d].map((down, k) => {
      const pose = legPose(S, k, down, S.top * 0.6);
      return hewn(pose.length, 0.042, 0.042, seed + k * 3, 0.8).applyQuaternion(pose.quaternion).translate(pose.position.x, pose.position.y, pose.position.z);
    })),
    // Where the legs come through the seat.
    tenons: merged(S.legs.map(({ top }, k) => new THREE.CylinderGeometry(0.016, 0.016, 0.01, 9).rotateX(Math.PI / 2).translate(top[0], top[1], STOOL_HALF - 0.0035 + rnd(seed + k) * 0.002))),
  }), [a, b, c, d, seed]);
  return (
    <group>
      <mesh geometry={parts.bark} castShadow receiveShadow><Wood skin={barkOf(bark)} seed={seed} /></mesh>
      <mesh geometry={parts.faces} castShadow receiveShadow><Wood skin="timber" color={TOP_WOOD} seed={seed + 2} pithX={0.01} pithZ={STOOL_HALF - 0.01} /></mesh>
      <mesh geometry={parts.legs} castShadow receiveShadow><Wood skin="timber" color={LEG_WOOD} seed={seed + 4} pithX={0.05} pithZ={-0.07} /></mesh>
      <mesh geometry={parts.tenons} receiveShadow><Wood skin="timber" color={END_WOOD} seed={seed + 6} /></mesh>
    </group>
  );
};
