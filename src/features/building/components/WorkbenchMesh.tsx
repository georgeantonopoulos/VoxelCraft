import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useFrame } from '@react-three/fiber';
import { barkOf } from '@features/flora/trees/treeMaterials';
import { BENCH_SIZE } from '@/state/LogStore';
import { LEGS } from '../logic/workbench';
import { SAWN_WOOD, Wood } from './PieceMeshes';

/**
 * The workbench: two thick boards with the bark left on their outer edges,
 * four stout legs let through the top and wedged, rails pegged between them,
 * a row of peg holes with two holdfasts, shavings. Own frame: long side +Y,
 * depth +X, up +Z. Just built, it comes together piece by piece (`fresh`).
 */

const { length: L, halfWidth: W, height: H, top: T } = BENCH_SIZE;
const HALF = H / 2;
/** Height of the rails above the level foot. */
const RAIL = 0.24;
const LEG_WOOD = '#7d6040';
const TOP_WOOD = '#86694a';
/** The scan drawn larger: thick timber from a good trunk has few knots. */
const ZOOM = 2.4;
const NO_REACH: readonly number[] = [0, 0, 0, 0];

const rnd = (n: number): number => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };
/** A slow, uneven line: how a split edge wanders along the board. */
const wander = (y: number, seed: number): number =>
  Math.sin(y * 3.1 + seed) * 0.55 + Math.sin(y * 7.3 + seed * 2.7) * 0.3 + Math.sin(y * 16.1 + seed * 5.1) * 0.15;

/** Timber dressed with an axe: every few centimetres another small flat face. `taper`: size at the +Y end against the -Y end. */
const hewn = (length: number, wide: number, deep: number, seed: number, taper = 1, bow = 0): THREE.BufferGeometry => {
  const g = new THREE.BoxGeometry(wide, length, deep, 2, Math.max(3, Math.round(length / 0.11)), 2);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), t = y / length + 0.5;
    const size = 1 + (taper - 1) * t;
    // The corners are knocked off, the faces wander.
    const corner = Math.abs(x) > wide * 0.4 && Math.abs(z) > deep * 0.4 ? 0.84 : 1;
    const row = Math.round(t * 40), n = rnd(row * 3.7 + Math.sign(x) * 11 + Math.sign(z) * 29 + seed * 5.3) - 0.5;
    p.setXYZ(i, x * size * corner * (1 + n * 0.12), y, z * size * corner * (1 - n * 0.12) + bow * (4 * t * (1 - t)));
  }
  const flat = g.toNonIndexed();
  g.dispose();
  flat.computeVertexNormals();
  return flat;
};

/** Where the bark edge of the board on side `s` runs, at the top face. */
const edgeAt = (y: number, s: number, seed: number): number =>
  W - 0.03 + wander(y, seed + s * 4) * 0.022 - Math.pow(Math.abs(y) / (L / 2), 8) * 0.03;

/** One of the two top boards: straight where they meet, the tree's own line outside. */
const topBoard = (s: number, seed: number): THREE.BufferGeometry => {
  const g = new THREE.BoxGeometry(1, L, T, 5, 34, 1);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), z = p.getZ(i);
    // 0 at the joint, 1 at the bark.
    const k = p.getX(i) * s + 0.5;
    const joint = 0.003 + (wander(y, seed + 9) + 1) * 0.0015;
    const x = joint + (edgeAt(y, s, seed) - joint) * k;
    const worn = z > 0 ? wander(y * 1.7 + k * 2, seed + s) * 0.0025 - (k === 0 ? 0.002 : 0) : 0;
    p.setXYZ(i, s * x, y + (Math.abs(y) > L / 2 - 1e-4 ? wander(k * 2, seed + y) * 0.004 : 0), z + worn);
  }
  g.computeVertexNormals();
  return g;
};

/** The bark along that board's outer edge, round as the trunk was. */
const barkStrip = (s: number, seed: number): THREE.BufferGeometry => {
  const rows = 40, cols = 6, pos: number[] = [], uv: number[] = [], index: number[] = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
    const y = (r / rows - 0.5) * (L - 0.012), a = (c / cols - 0.5) * Math.PI;
    const lump = 0.02 + rnd(r * 7 + c * 3 + seed) * 0.008 + wander(y * 2.3, seed + c) * 0.004;
    pos.push(s * (edgeAt(y, s, seed) - 0.004 + Math.cos(a) * lump), y, Math.sin(a) * (T / 2 - 0.001));
    uv.push(c / cols, r / rows);
    if (r < rows && c < cols) {
      const i = r * (cols + 1) + c, up = i + cols + 1;
      if (s > 0) index.push(i, up, i + 1, i + 1, up, up + 1); else index.push(i, i + 1, up, i + 1, up + 1, up);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
};

const merged = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  parts.forEach((p) => p.dispose());
  return g;
};

/** A curl off the axe: a thin ribbon rolled up. */
const shaving = (x: number, y: number, turn: number, size: number): THREE.BufferGeometry => {
  const n = 14, pos: number[] = [], index: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 1.7, r = size * (1 - i / n * 0.35);
    for (const side of [-1, 1]) pos.push(Math.cos(a) * r, side * size * 0.75 + i * size * 0.06, Math.sin(a) * r);
    if (i < n) { const k = i * 2; index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g.rotateZ(turn).translate(x, y, HALF + size);
};

const HOLES = [-0.5, -0.38, -0.27, -0.03, 0.08, 0.19, 0.44, 0.54].map((y, i) => [0.16 + (rnd(i) - 0.5) * 0.012, y]);
const HOLDFASTS = [[0.16, -0.15], [0.165, 0.32]];

/** A peg cut round with a flake: seven faces, standing along Z. */
const whittled = (above: number, below: number, tall: number): THREE.BufferGeometry => {
  const g = new THREE.CylinderGeometry(above, below, tall, 7).toNonIndexed();
  g.computeVertexNormals();
  return g.rotateX(Math.PI / 2);
};

/** What does not depend on the bench: made once, kept. */
let shared: { holes: THREE.BufferGeometry; holdfasts: THREE.BufferGeometry; shavings: THREE.BufferGeometry; dark: THREE.Material; curl: THREE.Material } | null = null;
const sharedParts = () => (shared ??= {
  holes: merged(HOLES.map(([x, y]) => new THREE.CircleGeometry(0.0135, 14).translate(x, y, HALF + 0.0035))),
  holdfasts: merged(HOLDFASTS.flatMap(([x, y], i) => [
    whittled(0.014, 0.015, 0.11).rotateY(i ? 0.22 : 0.03).translate(x, y, HALF + 0.04),
    whittled(0.026, 0.017, 0.042).rotateY(i ? 0.34 : 0.03).translate(x + (i ? 0.017 : 0), y, HALF + 0.108),
  ])),
  shavings: merged([shaving(-0.06, 0.2, 0.4, 0.02), shaving(-0.1, 0.27, 1.9, 0.016), shaving(-0.02, 0.29, 2.8, 0.022), shaving(-0.17, 0.12, 1.1, 0.013), shaving(0.05, -0.31, 0.9, 0.014)]),
  dark: new THREE.MeshStandardMaterial({ color: '#0d0906', roughness: 1, metalness: 0 }),
  curl: new THREE.MeshStandardMaterial({ color: '#8a7350', roughness: 0.85, metalness: 0, side: THREE.DoubleSide }),
});

const Y = new THREE.Vector3(0, 1, 0);

/** Middle, turn and length of a leg whose foot reaches `down` below the level foot. */
const legPose = (k: number, down: number) => {
  const { top, foot } = LEGS[k];
  const a = new THREE.Vector3(top[0], top[1], HALF - T + 0.01), b = new THREE.Vector3(foot[0], foot[1], -HALF);
  // Longer legs go on in their own direction only a little: straight down under the foot.
  b.z -= down;
  const d = a.clone().sub(b), length = d.length();
  return { length, position: a.clone().add(b).multiplyScalar(0.5), quaternion: new THREE.Quaternion().setFromUnitVectors(Y, d.normalize()) };
};

/** Where a leg stands at a height `z` of the bench's frame. */
const legAt = (k: number, z: number, down: number): [number, number] => {
  const { top, foot } = LEGS[k];
  const t = (HALF - T + 0.01 - z) / (H - T + 0.01 + down);
  return [top[0] + (foot[0] - top[0]) * t, top[1] + (foot[1] - top[1]) * t];
};

/** When each part arrives as the bench is put together (s): legs, rails, boards, wedges, the rest. */
const ARRIVE = [0, 0.22, 0.5, 0.78, 1.0];
const FALL = 0.2;

export const WorkbenchMesh: React.FC<{ bark: string; feet?: readonly number[]; seed?: number; fresh?: boolean }> = ({ bark, feet = NO_REACH, seed = 1, fresh = false }) => {
  const [a, b, c, d] = feet;
  const parts = useMemo(() => {
    const down = [a, b, c, d], z = -HALF + RAIL;
    const legs = down.map((v, k) => { const pose = legPose(k, v); return { ...pose, geometry: hewn(pose.length, 0.15, 0.115, seed + k * 3, 0.82) }; });
    const at = (k: number, up = 0) => legAt(k, z + up, down[k]);
    const rail = (from: [number, number], to: [number, number], up: number, s: number) => {
      const dx = to[0] - from[0], dy = to[1] - from[1], length = Math.hypot(dx, dy);
      return { geometry: hewn(length, 0.05, 0.085, seed + s, 1, 0.012), position: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, z + up] as const, turn: -Math.atan2(dx, dy) };
    };
    const rails = [rail(at(0), at(2), 0, 21), rail(at(0, 0.09), at(1, 0.09), 0.09, 23), rail(at(2, 0.09), at(3, 0.09), 0.09, 27)];
    const wedges = merged(LEGS.map(({ top }, k) => hewn(0.075, 0.055, 0.06, seed + k * 7).rotateZ((rnd(seed + k) - 0.5) * 0.3).translate(top[0], top[1], HALF + 0.004)));
    const pegs = merged([0, 2].map((k) => { const p = at(k); return new THREE.CylinderGeometry(0.014, 0.016, 0.21, 8).rotateZ(Math.PI / 2).translate(p[0], p[1], z); }));
    return {
      legs, rails, wedges, pegs,
      boards: [-1, 1].map((s) => topBoard(s, seed)),
      bark: merged([-1, 1].map((s) => barkStrip(s, seed))),
    };
  }, [a, b, c, d, seed]);
  useEffect(() => () => {
    [...parts.legs, ...parts.rails].forEach((p) => p.geometry.dispose());
    [parts.wedges, parts.pegs, parts.bark, ...parts.boards].forEach((g) => g.dispose());
  }, [parts]);

  // Put together before the player's eyes, each part with its knock.
  const steps = useRef<(THREE.Group | null)[]>([]);
  const age = useRef(fresh ? 0 : Infinity);
  const landed = useRef(0);
  useFrame((_, dt) => {
    if (age.current === Infinity) return;
    age.current += Math.min(dt, 0.05);
    steps.current.forEach((g, i) => {
      if (!g) return;
      const t = (age.current - ARRIVE[i]) / FALL;
      g.visible = t > 0;
      g.position.z = 0.22 * (1 - Math.min(1, Math.max(0, t)) ** 2);
      if (t >= 1 && landed.current === i) {
        landed.current++;
        if (i < 4) window.dispatchEvent(new CustomEvent('vc-audio-play', { detail: { soundId: 'wood_hit', options: { pitch: [0.6, 0.85, 0.5, 1.15][i], volume: [0.5, 0.4, 0.8, 0.5][i] } } }));
      }
    });
    if (age.current > ARRIVE[4] + FALL) age.current = Infinity;
  });
  const step = (i: number) => ({ ref: (g: THREE.Group | null) => { steps.current[i] = g; }, visible: !fresh });

  const { holes, holdfasts, shavings, dark, curl } = sharedParts();
  return (
    <group>
      <group {...step(0)}>
        {parts.legs.map((l, k) => (
          <mesh key={k} geometry={l.geometry} position={l.position} quaternion={l.quaternion} castShadow receiveShadow>
            <Wood skin="timber" zoom={ZOOM} color={LEG_WOOD} seed={seed + k * 1.9} pithX={0.05} pithZ={-0.07} />
          </mesh>
        ))}
      </group>
      <group {...step(1)}>
        {parts.rails.map((r, k) => (
          <mesh key={k} geometry={r.geometry} position={r.position} rotation={[0, 0, r.turn]} castShadow receiveShadow>
            <Wood skin="timber" zoom={ZOOM} color={LEG_WOOD} seed={seed + 8 + k * 2.3} pithZ={-0.08} />
          </mesh>
        ))}
        <mesh geometry={parts.pegs} castShadow receiveShadow><Wood skin="timber" color={SAWN_WOOD} seed={seed + 15} /></mesh>
      </group>
      <group {...step(2)}>
        {parts.boards.map((g, k) => (
          <mesh key={k} geometry={g} position={[0, 0, HALF - T / 2]} castShadow receiveShadow>
            <Wood skin="timber" zoom={ZOOM} color={TOP_WOOD} seed={seed + k * 3.1} pithX={k ? 0.05 : -0.05} pithZ={-0.16} />
          </mesh>
        ))}
        <mesh geometry={parts.bark} position={[0, 0, HALF - T / 2]} castShadow receiveShadow><Wood skin={barkOf(bark)} seed={seed} /></mesh>
        <mesh geometry={holes} material={dark} />
      </group>
      <group {...step(3)}>
        <mesh geometry={parts.wedges} castShadow receiveShadow><Wood skin="timber" zoom={ZOOM} color={LEG_WOOD} seed={seed + 17} /></mesh>
      </group>
      <group {...step(4)}>
        <mesh geometry={holdfasts} castShadow receiveShadow><Wood skin="timber" zoom={ZOOM} color={LEG_WOOD} seed={seed + 19} /></mesh>
        <mesh geometry={shavings} material={curl} castShadow receiveShadow />
      </group>
    </group>
  );
};
