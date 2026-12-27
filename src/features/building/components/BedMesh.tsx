import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { BED_SIZE } from '../logic/pieces';
import { SAWN_WOOD, Wood } from './PieceMeshes';
import { hewn, merged } from './WorkbenchMesh';

/**
 * The bed: four hewn posts, boards let in between them, a higher board at the
 * head, and dry grass heaped inside, more of it where the head lies. Own
 * frame: long side +Y (the head), depth X, up +Z.
 */

const { length: L, halfWidth: W, height: H, legs: LEGS, head: HEAD = 0 } = BED_SIZE;
const HALF = H / 2;
const POST = 0.085;
const POST_WOOD = '#6d5439';
const NO_REACH: readonly number[] = [0, 0, 0, 0];
/** Top of the side boards: the straw stands over them. */
const RAIL_TOP = HALF - 0.035;

let state = 7;
const roll = (): number => { state = (state * 16807) % 2147483647; return state / 2147483647; };

/** Height of the straw over the middle of the bed. */
const strawAt = (x: number, y: number): number => {
  const u = Math.min(1, Math.abs(x) / (W - 0.05)), v = Math.min(1, Math.abs(y) / (L / 2 - 0.05));
  const round = Math.pow(1 - Math.pow(u, 5), 0.5) * Math.pow(1 - Math.pow(v, 9), 0.5);
  const pillow = 0.075 * Math.exp(-(((y - (L / 2 - 0.3)) / 0.2) ** 2));
  // Where one has lain it is pressed down.
  const hollow = 0.03 * Math.exp(-((x / 0.24) ** 2) - ((y + 0.1) / 0.6) ** 2);
  const lumps = 0.012 * (Math.sin(x * 17 + y * 5) + Math.sin(y * 13 - x * 7 + 2));
  return HALF - 0.1 + (0.125 + pillow - hollow + lumps) * round;
};

/** Hay, not gold: bleached stalks, brown ones, a few still green. */
const STRAW = ['#a3936f', '#8a7a58', '#b5a682', '#75654a', '#7c7a58', '#978862'].map((c) => new THREE.Color(c));
const DEEP = new THREE.Color('#3a3020');

/** The heap: a rounded body, and over it stalks lying every way, some out over the boards. */
const makeStraw = (): THREE.BufferGeometry => {
  const pos: number[] = [], col: number[] = [], index: number[] = [], nx = 14, ny = 30;
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const x = (i / nx * 2 - 1) * (W - 0.05), y = (j / ny - 0.5) * (L - 0.1);
    pos.push(x, y, strawAt(x, y) - 0.012);
    const c = DEEP.clone().multiplyScalar(0.8 + roll() * 0.5);
    col.push(c.r, c.g, c.b);
    if (i < nx && j < ny) { const k = j * (nx + 1) + i; index.push(k, k + 1, k + nx + 1, k + 1, k + nx + 2, k + nx + 1); }
  }
  const at = new THREE.Vector3(), side = new THREE.Vector3(), c = new THREE.Color();
  for (let n = 0; n < 2600; n++) {
    const edge = n % 6 === 0;
    const x = edge ? (roll() < 0.5 ? -1 : 1) * (W - 0.1 - roll() * 0.05) : (roll() * 2 - 1) * (W - 0.09), y = (roll() - 0.5) * (L - 0.2);
    const turn = edge ? (x > 0 ? 0 : Math.PI) + (roll() - 0.5) * 1.6 : (roll() < 0.6 ? Math.PI / 2 : 0) + (roll() - 0.5) * 1.8;
    const long = 0.1 + roll() * 0.22, wide = 0.0016 + roll() * 0.0026, lift = roll() * 0.034 - 0.012, bend = (roll() - 0.3) * 0.035;
    const dx = Math.cos(turn), dy = Math.sin(turn);
    side.set(-dy * wide, dx * wide, (roll() - 0.5) * wide * 1.5);
    c.copy(STRAW[Math.floor(roll() * STRAW.length)]).multiplyScalar(edge ? 0.9 : 0.45 + 0.6 * Math.max(0, (lift + 0.012) / 0.034) + roll() * 0.2);
    const first = pos.length / 3;
    for (let k = 0; k <= 3; k++) {
      const s = k / 3 - (edge ? 0.35 : 0.5), px = x + dx * s * long, py = y + dy * s * long;
      const out = Math.abs(px) > W - 0.06;
      // Over the board's edge a stalk stands out free and droops a little.
      const pz = out ? Math.max(RAIL_TOP + 0.008, strawAt(x, y)) - (Math.abs(px) - W + 0.06) * 0.25 : Math.max(strawAt(px, py), HALF - 0.09);
      at.set(px, py, pz + 0.004 + lift + bend * (1 - (2 * k / 3 - 1) ** 2));
      for (const g of [-1, 1]) { pos.push(at.x + side.x * g, at.y + side.y * g, at.z + side.z * g); col.push(c.r, c.g, c.b); }
      if (k < 3) { const q = first + k * 2; index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  // Stalks are lit as the heap is, not as slips of paper.
  const normal = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = (nx + 1) * (ny + 1); i < normal.count; i++) {
    at.set(normal.getX(i), normal.getY(i), Math.abs(normal.getZ(i)) + 1.2).normalize();
    normal.setXYZ(i, at.x, at.y, at.z);
  }
  return g;
};

/** What every bed shares: made once, kept. */
let shared: { straw: THREE.BufferGeometry; stalks: THREE.Material } | null = null;
const strawParts = () => (shared ??= { straw: makeStraw(), stalks: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, side: THREE.DoubleSide }) });

/** A board lying along +Y, on edge: `tall` up. */
const board = (length: number, tall: number, seed: number) => hewn(length, 0.035, tall, seed, 1, 0.004);

export const BedMesh: React.FC<{ bark: string; feet?: readonly number[]; seed?: number }> = ({ feet = NO_REACH, seed = 1 }) => {
  const [a, b, c, d] = feet;
  const parts = useMemo(() => {
    const posts = merged([a, b, c, d].map((down, k) => {
      const { foot } = LEGS[k], top = HALF + (foot[1] > 0 ? HEAD + 0.05 : 0.09), tall = H - HALF + top + down;
      return hewn(tall, POST, POST, seed + k * 3, 0.88).rotateX(Math.PI / 2).translate(foot[0], foot[1], top - tall / 2);
    }));
    const sides = merged([-1, 1].map((s) => board(L - 0.12, 0.18, seed + s).translate(s * (W - 0.05), 0, RAIL_TOP - 0.09)));
    // Across the bed; drawn along +Y and turned, for the grain.
    const across = (tall: number, y: number, z: number, n: number) => board(W * 2 - 0.12, tall, seed + n).translate(-y, 0, z);
    const ends = merged([
      across(0.2, -(L / 2 - 0.05), RAIL_TOP - 0.08, 5),
      across(0.18, L / 2 - 0.05, RAIL_TOP - 0.09, 6),
      across(0.17, L / 2 - 0.05, HALF + 0.075, 7),
      across(0.19, L / 2 - 0.05, HALF + HEAD - 0.1, 8),
    ]);
    return { posts, sides, ends };
  }, [a, b, c, d, seed]);
  useEffect(() => () => { parts.posts.dispose(); parts.sides.dispose(); parts.ends.dispose(); }, [parts]);
  const { straw, stalks } = strawParts();
  return (
    <group>
      <group rotation={[0, 0, 0]}>
        <mesh geometry={parts.posts} castShadow receiveShadow><Wood skin="timber" color={POST_WOOD} seed={seed} pithX={0.03} pithZ={-0.05} /></mesh>
        <mesh geometry={parts.sides} castShadow receiveShadow><Wood skin="timber" color={SAWN_WOOD} seed={seed + 3} pithZ={-0.12} /></mesh>
      </group>
      <mesh geometry={parts.ends} rotation={[0, 0, -Math.PI / 2]} castShadow receiveShadow><Wood skin="timber" color={SAWN_WOOD} seed={seed + 6} pithZ={-0.12} /></mesh>
      <mesh geometry={straw} material={stalks} castShadow receiveShadow />
    </group>
  );
};
