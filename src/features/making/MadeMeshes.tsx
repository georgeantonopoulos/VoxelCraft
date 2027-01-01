import { FlowerMesh, SeedMesh } from '@features/garden/plantMeshes';
import React, { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { litMaterial } from '@core/render/materials';
import { STICK_SHADER } from '@core/graphics/GroundItemShaders';
import { woodUniforms } from '@core/graphics/scans';
import { ITEM_DIMENSIONS, conchShape, createStickGeometry } from '@core/items/ItemGeometry';
import { TorchModel } from '@features/interaction/components/TorchModel';
import { ItemType } from '@/types';
import { forageGeometry, forageMaterial, whistleGeometry } from './forageShapes';
import { BagMesh, GlassLampMesh, LAMP_FLAME } from '@features/kiln/glassware';
import { TorchFlame } from '@features/interaction/components/TorchFlame';
import { CLAPPER, HAND, bellGeometry, bellMaterial, clapperGeometry, sinceRung, swingAt } from './bell';
import { BerriesMesh, RoastMesh, RodMesh, SkewerMesh } from '@features/food/foodMeshes';
import { cordMaterial, cordOf, winding } from './cord';
import { rolledShape } from '@features/rope/ladderShapes';
import { HOOK, type ForageKind, type MadeItem } from './makings';
import { crystalShape } from '@features/caves/geodeShape';
import { geodeMaterial } from '@features/caves/geodeLook';
import { BladeMesh } from './BladeMesh';
import { SpyglassMesh } from '@features/spyglass/SpyglassMesh';
import { NestBoxMesh } from './NestBoxMesh';
import { WIND_WAY, stirAt } from './wind';

/** What is made of finds, each about its own middle: in the hand, thrown, hung up and in its picture alike. */

export const ForageMesh: React.FC<{ kind: ForageKind; scale?: number }> = ({ kind, scale = 1 }) => (
  <mesh geometry={forageGeometry(kind)} material={forageMaterial(kind)} scale={scale} castShadow receiveShadow />
);

const once = <T,>(make: () => T): (() => T) => { let made: T | null = null; return () => (made ??= make()); };
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export const barkMaterial = once(() => litMaterial({ baseMaterial: THREE.MeshStandardMaterial, vertexShader: STICK_SHADER.vertex, fragmentShader: STICK_SHADER.fragment, uniforms: woodUniforms({ skin: 'oak', color: '#8d7a62', seed: 7.3, spin: true, zoom: 0.32 }), metalness: 0 }));
const Cord: React.FC<{ geometry: THREE.BufferGeometry }> = ({ geometry }) => <mesh geometry={geometry} material={cordMaterial()} castShadow receiveShadow />;
/** A stick with its bark on, along Y. */
export const Bough: React.FC<{ length: number; thick?: number }> = ({ length, thick = 0.8 }) => (
  <mesh geometry={createStickGeometry(false)} material={barkMaterial()} scale={[thick, length / ITEM_DIMENSIONS.stick.height, thick]} castShadow receiveShadow />
);
const at = new THREE.Vector3(), way = new THREE.Vector3(), turn = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0);

// --- The way marker ---------------------------------------------------------

const tie = once(() => mergeGeometries([winding(0.027, -0.05, 5, 0.0042), cordOf([v(0.02, -0.02, 0.015), v(0.035, -0.06, 0.025), v(0.03, -0.12, 0.03)], 0.0032)])!);
/** Nearer to the eye than this it is in the hand (m). */
const IN_HAND = 1.5;
/** Feathers on a stick. They hang, and stream away from the wind; in the hand always into the view, or they would hide behind the stick. */
export const MarkerMesh: React.FC<{ tall?: number }> = ({ tall }) => {
  const carried = tall === undefined, long = tall ?? ITEM_DIMENSIONS.stick.height;
  const feathers = useRef<(THREE.Group | null)[]>([]);
  useFrame(({ clock, camera }) => {
    const t = clock.elapsedTime;
    feathers.current.forEach((f, i) => {
      if (!f?.parent) return;
      f.parent.getWorldPosition(at);
      f.parent.getWorldQuaternion(turn).invert();
      const stir = stirAt(at.x, at.z), own = i * 2.1;
      const lift = 0.16 + stir * (1.05 - i * 0.16);
      way.set(WIND_WAY.x * lift, -1 + stir * 0.75, WIND_WAY.z * lift);
      if (carried && at.distanceTo(camera.position) < IN_HAND) {
        const { elements: e } = camera.matrixWorld, flat = Math.hypot(e[0], e[2]) || 1, rx = e[0] / flat, rz = e[2] / flat;
        way.x = (-rx * WIND_WAY.x + rz * WIND_WAY.z) * lift; way.z = (-rz * WIND_WAY.x - rx * WIND_WAY.z) * lift;
      }
      way.x += Math.sin(t * (3.1 + i * 0.7) + own) * (0.05 + 0.16 * stir) + Math.cos(own * 3) * 0.24;
      way.z += Math.cos(t * (2.7 + i * 0.9) + own) * (0.05 + 0.16 * stir) + Math.sin(own * 3) * 0.24;
      way.y += Math.sin(t * (7.3 + i) + own) * 0.12 * stir;
      f.quaternion.setFromUnitVectors(X, way.normalize().applyQuaternion(turn));
    });
  });
  return (
    <group>
      <Bough length={long} thick={0.95} />
      <group position={[0, long / 2 - 0.09, 0]}>
        <Cord geometry={tie()} />
        {[0, 1, 2].map((i) => (
          <group key={i} position={[Math.cos(i * 2.1) * 0.026, -0.02 - i * 0.008, Math.sin(i * 2.1) * 0.026]}>
            <group ref={(g) => { feathers.current[i] = g; }} rotation={[0, 0, -1.3]}>
              <group position={[0.145, 0, 0]}><ForageMesh kind="feather" scale={1.15 - i * 0.08} /></group>
            </group>
          </group>
        ))}
      </group>
    </group>
  );
};

// --- The shell chime --------------------------------------------------------

const BAR = 0.09;
const STRANDS = [[-0.115, 0.13], [-0.058, 0.2], [0, 0.155], [0.058, 0.225], [0.115, 0.14]] as const;
const strands = once(() => STRANDS.map(([, long]) => mergeGeometries([
  winding(0.0155, -0.004, 2, 0.002), cordOf([v(0, -0.012, 0), v(0.001, -long * 0.5, 0.001), v(0, -long, 0)], 0.0019, 5),
])!));
const hanger = once(() => mergeGeometries([cordOf([v(-0.125, BAR, 0), v(-0.06, BAR + 0.065, 0), v(0, HOOK, 0)], 0.0026), cordOf([v(0.125, BAR, 0), v(0.06, BAR + 0.065, 0), v(0, HOOK, 0)], 0.0026)])!);
export const ChimeMesh: React.FC = () => {
  const refs = useRef<(THREE.Group | null)[]>([]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime, first = refs.current[0];
    if (!first?.parent) return;
    first.parent.getWorldPosition(at);
    const stir = stirAt(at.x, at.z);
    refs.current.forEach((g, i) => {
      if (!g) return;
      // A short strand swings faster than a long one.
      const rate = 7.4 / Math.sqrt(STRANDS[i][1] * 10), far = 0.025 + 0.3 * stir;
      g.rotation.set(Math.sin(t * rate + i * 1.7) * far * 0.8 + stir * 0.08, Math.sin(t * 0.7 + i) * 0.5, Math.sin(t * rate * 1.13 + i * 2.9) * far);
    });
  });
  return (
    <group>
      <group position={[0, BAR, 0]} rotation={[0, 0, Math.PI / 2]}><Bough length={0.3} thick={0.52} /></group>
      <Cord geometry={hanger()} />
      {STRANDS.map(([x, long], i) => (
        <group key={i} ref={(g) => { refs.current[i] = g; }} position={[x, BAR, 0]}>
          <mesh geometry={strands()[i]} material={cordMaterial()} rotation={[0, 0, 0]} castShadow />
          <group position={[0, -long - 0.032, 0]} rotation={[0, i * 1.3, -Math.PI / 2]}><ForageMesh kind="shell" scale={0.78} /></group>
          {i % 2 === 1 && <group position={[0, -long * 0.42, 0.004]} rotation={[0, i * 2.3 + 1, -Math.PI / 2]}><ForageMesh kind="shell" scale={0.6} /></group>}
        </group>
      ))}
    </group>
  );
};

// --- The sun-catcher ---------------------------------------------------------

/** Where each of its crystals hangs across, how long its cord is, its own length and width (m), its colour. */
const DROPS = [[-0.06, 0.09, 0.075, 0.015, 0.3], [0, 0.13, 0.115, 0.021, 0.9], [0.06, 0.06, 0.082, 0.016, 0.62]] as const;
const drops = once(() => DROPS.map(([, , long, wide, own]) => {
  // Its point is down; a cord holds it by the root.
  const g = crystalShape([{ at: [0, 0, 0], lean: [0, -1, 0], long, wide }]), n = g.attributes.position.count;
  g.setAttribute('aState', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [own, 0, 1, 1]).flat(), 4));
  return g;
}));
const dropCords = once(() => DROPS.map(([, cord, long, wide]) => mergeGeometries([
  winding(0.0155, -0.004, 2, 0.002), cordOf([v(0, -0.012, 0), v(0.001, -cord * 0.5, 0.001), v(0, -cord, 0)], 0.0018, 5), winding(wide * 1.02, -cord - long * 0.12, 3, 0.0017),
])!));
const dropHanger = once(() => mergeGeometries([-1, 1].map((s) => cordOf([v(s * 0.075, BAR, 0), v(s * 0.035, BAR + 0.055, 0), v(0, HOOK, 0)], 0.0024)))!);
export const SunCatcherMesh: React.FC = () => {
  const refs = useRef<(THREE.Group | null)[]>([]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime, first = refs.current[0];
    if (!first?.parent) return;
    first.parent.getWorldPosition(at);
    const stir = stirAt(at.x, at.z);
    refs.current.forEach((g, i) => g?.rotation.set(Math.sin(t * (2.4 + i * 0.5)) * (0.02 + 0.14 * stir), t * 0.22 * (i === 1 ? -1 : 1) * (0.6 + 0.3 * i) + Math.sin(t * 0.5 + i * 2) * 0.5, Math.sin(t * (2.1 + i * 0.4) + i) * (0.02 + 0.14 * stir)));
  });
  return (
    <group>
      <group position={[0, BAR, 0]} rotation={[0, 0, Math.PI / 2]}><Bough length={0.19} thick={0.46} /></group>
      <Cord geometry={dropHanger()} />
      {DROPS.map(([x, cord], i) => (
        <group key={i} ref={(g) => { refs.current[i] = g; }} position={[x, BAR, 0]}>
          <Cord geometry={dropCords()[i]} />
          <mesh geometry={drops()[i]} material={geodeMaterial()} position={[0, -cord, 0]} castShadow />
        </group>
      ))}
    </group>
  );
};

// --- For the wall ------------------------------------------------------------

/** Half as wide as the bough holds cords, how many hang there, and the height of one row of knots (m). */
const NET = { half: 0.19, cords: 16, row: 0.036, rows: 9, top: 0.15 };
/** How far down the net goes at a place across: a point in the middle. */
const netEnd = (x: number): number => NET.top - NET.row * (2 + (NET.rows - 2) * (1 - Math.abs(x) / NET.half) ** 0.85);
const hanging = once(() => {
  const parts: THREE.BufferGeometry[] = [], step = (NET.half * 2) / (NET.cords - 1);
  const x = (i: number) => -NET.half + i * step;
  for (let i = 0; i < NET.cords; i++) {
    parts.push(winding(0.0125, 0, 2, 0.0024).rotateZ(Math.PI / 2).translate(x(i), NET.top, 0));
    // A cord goes from knot to knot, one place aside and back: with its neighbours it makes a net.
    const way = [v(x(i), NET.top - 0.012, 0.006)];
    let last = NET.top - 0.012;
    for (let r = 1; r <= NET.rows; r++) {
      const y = NET.top - r * NET.row, to = (i + r) % 2 ? 1 : -1, there = THREE.MathUtils.clamp(x(i) + to * step * 0.42, -NET.half, NET.half);
      if (y < netEnd(x(i))) break;
      way.push(v(there, y, 0.006 + (i % 2 ? 0.0018 : -0.0018)));
      last = y;
      if (to > 0 && i < NET.cords - 1) parts.push(new THREE.IcosahedronGeometry(0.0062, 1).scale(1, 1.25, 0.9).translate(x(i) + step / 2, y, 0.007));
    }
    // What is left of it hangs down, no two quite alike.
    const own = Math.sin(i * 12.9) * 0.5 + 0.5, end = netEnd(x(i)) - 0.12 - own * 0.035, fromX = way[way.length - 1].x;
    parts.push(cordOf(way, 0.0025, 5));
    for (const s of [-1, 1]) parts.push(cordOf([v(fromX, last, 0.006), v(fromX + s * 0.004, (last + end) / 2, 0.008 + own * 0.004), v(fromX + s * (0.003 + own * 0.005), end + s * 0.007, 0.007)], 0.0019, 4));
  }
  parts.push(cordOf([v(-0.17, NET.top, 0), v(-0.07, NET.top + 0.034, 0), v(0, HOOK, 0), v(0.07, NET.top + 0.034, 0), v(0.17, NET.top, 0)], 0.003));
  // The knots are balls without the numbers a cord has along it: bring all to the same kind.
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!;
});
export const HangingMesh: React.FC<{ scale?: number }> = ({ scale = 1 }) => {
  const feathers = useRef<(THREE.Group | null)[]>([]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime, first = feathers.current[0];
    if (!first?.parent) return;
    first.parent.getWorldPosition(at);
    const stir = stirAt(at.x, at.z);
    feathers.current.forEach((f, i) => f?.rotation.set(0, 0, Math.sin(t * (1.9 + i * 0.4) + i * 2.1) * (0.03 + 0.2 * stir) + (i - 1) * 0.1));
  });
  return (
    <group scale={scale} position={[0, HOOK * (1 - scale), 0]}>
      <group position={[0, NET.top, 0]} rotation={[0, 0, Math.PI / 2]}><Bough length={0.5} thick={0.5} /></group>
      <Cord geometry={hanging()} />
      {[-0.076, 0, 0.076].map((px, i) => (
        <group key={i} ref={(g) => { feathers.current[i] = g; }} position={[px, netEnd(px) - 0.015, 0.016]}>
          <group position={[0, -0.13, 0]} rotation={[0, 0, -Math.PI / 2]}><group rotation={[Math.PI / 2, 0, 0]}><ForageMesh kind="feather" scale={i === 1 ? 1.1 : 0.92} /></group></group>
        </group>
      ))}
      {[-0.127, 0.127].map((px, i) => (
        <group key={i} position={[px, netEnd(px) - 0.045, 0.018]} rotation={[0, 0, -Math.PI / 2 + (i ? 0.12 : -0.1)]}><group rotation={[Math.PI / 2, 0, 0]}><ForageMesh kind="shell" scale={0.62} /></group></group>
      ))}
    </group>
  );
};

/** Both sides of a crown, their feet bound to a piece of bough. */
const antlerTies = once(() => mergeGeometries([-1, 1].map((s) => winding(0.027, -0.012, 5, 0.0036).rotateZ(Math.PI / 2).translate(s * 0.045 + 0.012, -0.13, 0.012)))!);
export const AntlersMesh: React.FC<{ scale?: number }> = ({ scale = 1 }) => (
  <group scale={scale}>
    <group position={[0, -0.13, 0]} rotation={[0, 0, Math.PI / 2]}><Bough length={0.24} thick={0.95} /></group>
    <Cord geometry={antlerTies()} />
    {[1, -1].map((s) => (
      <group key={s} scale={[s, 1, 1]} position={[s * 0.042, -0.15, 0.016]}>
        {/* Up and outward along the wall, its points toward the room. */}
        <group rotation={[0, 0, Math.PI / 2 - 0.62]}><group rotation={[Math.PI / 2 - 0.35, 0, 0]}><group position={[0.29, 0, 0]}><ForageMesh kind="antler" /></group></group></group>
      </group>
    ))}
  </group>
);

// --- The firefly cage -------------------------------------------------------

const cage = once(() => {
  const parts: THREE.BufferGeometry[] = [], ribs = 13;
  const wide = (h: number) => 0.05 + 0.04 * Math.sin(Math.min(1, Math.max(0, h)) * Math.PI) ** 0.8;
  for (let i = 0; i < ribs; i++) {
    const a = (i / ribs) * Math.PI * 2;
    parts.push(cordOf(Array.from({ length: 7 }, (_, k) => { const h = k / 6, r = wide(h), b = a + (i % 2 ? 0.06 : -0.06) * h; return v(Math.cos(b) * r, -0.1 + h * 0.2, Math.sin(b) * r); }), 0.0034));
  }
  const ring = (r: number, y: number, thick: number) => cordOf(Array.from({ length: 25 }, (_, i) => { const a = (i / 24) * Math.PI * 2; return v(Math.cos(a) * r, y + Math.sin(a * ribs) * 0.0025, Math.sin(a) * r); }), thick);
  for (const h of [0.24, 0.5, 0.76]) parts.push(ring(wide(h) + 0.0025, -0.1 + h * 0.2, 0.0032));
  // Floor and lid are wound like a mat.
  for (const y of [-0.102, 0.102]) parts.push(cordOf(Array.from({ length: 6 * 14 + 1 }, (_, i) => { const a = (i / 14) * Math.PI * 2, r = 0.004 + (i / 84) * 0.052; return v(Math.cos(a) * r, y + (y > 0 ? (0.052 - r) * 0.28 : 0), Math.sin(a) * r); }), 0.0052));
  parts.push(cordOf(Array.from({ length: 11 }, (_, i) => { const a = (i / 10) * Math.PI; return v(Math.cos(a) * 0.052, 0.1 + Math.sin(a) * (HOOK - 0.1), 0); }), 0.0036));
  return mergeGeometries(parts)!;
});
export const CageMesh: React.FC = () => <Cord geometry={cage()} />;

// --- The whistle ------------------------------------------------------------

const loop = once(() => mergeGeometries([winding(0.0118, -0.026, 3, 0.0018), cordOf([v(0.011, -0.022, 0.004), v(0.03, -0.045, 0.006), v(0.024, -0.085, 0.004), v(0.006, -0.08, 0.012), v(0.011, -0.022, 0.006)], 0.0017)])!);
export const WhistleMesh: React.FC = () => (
  <group scale={1.35}>
    <mesh geometry={whistleGeometry()} material={forageMaterial('carved')} castShadow receiveShadow />
    <Cord geometry={loop()} />
  </group>
);

// --- The great shell --------------------------------------------------------

const conch = once(conchShape);
/** Its tip is up; see `conchShape`. */
export const ConchMesh: React.FC = () => <mesh geometry={conch()} material={forageMaterial('conch')} castShadow receiveShadow />;

// --- The shovel -------------------------------------------------------------

/** Carved from one split piece: square shoulders, an end worn round, hollowed a little, a rib where the shaft runs into it. Up is +Y. */
const BLADE = { from: 0.13, long: 0.36, half: 0.088 };
const bladeGeometry = once(() => {
  const along = 26, across = 14, { smoothstep } = THREE.MathUtils;
  const half = (t: number) => BLADE.half * (0.3 + 0.7 * smoothstep(t, 0, 0.16)) * (1 - 0.1 * t) * Math.sqrt(Math.max(0.12, 1 - smoothstep(t, 0.78, 1.04) ** 2));
  const point = (t: number, u: number, face: number) => {
    const rib = Math.max(0, 1 - (u / (0.36 - 0.2 * t)) ** 2) * (1 - smoothstep(t, 0.25, 0.85));
    const thick = 0.0085 * (1 - 0.6 * t) * (1 - 0.35 * u * u), hollow = 0.017 * u * u + 0.02 * t * t;
    return [u * half(t), BLADE.from + BLADE.long * (t - 0.03 * u * u * smoothstep(t, 0.7, 1)), hollow + (face > 0 ? thick + rib * 0.012 : -thick - rib * 0.017)];
  };
  const sheet = (rows: number, columns: number, at: (r: number, c: number) => number[], turned: boolean) => {
    const place: number[] = [], index: number[] = [], w = columns + 1;
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) place.push(...at(r / rows, c / columns));
    for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
      const a = r * w + c, b = a + 1, d = a + w, e = d + 1;
      index.push(...(turned ? [a, d, b, b, d, e] : [a, b, d, b, e, d]));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((place.length / 3) * 2), 2));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  };
  return mergeGeometries([
    sheet(along, across, (t, c) => point(t, c * 2 - 1, 1), false),
    sheet(along, across, (t, c) => point(t, c * 2 - 1, -1), true),
    // Its edges: both sides, the end, the shoulder.
    sheet(along, 1, (t, f) => point(t, 1, f ? -1 : 1), false),
    sheet(along, 1, (t, f) => point(t, -1, f ? -1 : 1), true),
    sheet(across, 1, (c, f) => point(1, c * 2 - 1, f ? -1 : 1), true),
    sheet(across, 1, (c, f) => point(0, c * 2 - 1, f ? -1 : 1), false),
  ])!;
});
const bladeMaterial = once(() => litMaterial({ baseMaterial: THREE.MeshStandardMaterial, vertexShader: STICK_SHADER.vertex, fragmentShader: STICK_SHADER.fragment, uniforms: woodUniforms({ skin: 'timber', color: '#8d7252', seed: 5.6, zoom: 1.7 }), metalness: 0, side: THREE.DoubleSide }));
const lashing = once(() => mergeGeometries([winding(0.031, 0.112, 5, 0.0042), winding(0.032, 0.165, 3, 0.0042)])!);
export const ShovelMesh: React.FC = () => (
  <group>
    <group position={[0, -0.13, 0]}><Bough length={0.68} thick={0.8} /></group>
    <mesh geometry={bladeGeometry()} material={bladeMaterial()} castShadow receiveShadow />
    <Cord geometry={lashing()} />
  </group>
);

// --- The rope ladder ---------------------------------------------------------

const rolled = once(rolledShape);
/** Not turned about its own length: all rungs are one piece to it. */
export const rungMaterial = once(() => litMaterial({ baseMaterial: THREE.MeshStandardMaterial, vertexShader: STICK_SHADER.vertex, fragmentShader: STICK_SHADER.fragment, uniforms: woodUniforms({ skin: 'oak', color: '#8d7a62', seed: 3.1, zoom: 0.32 }), metalness: 0 }));
export const LadderMesh: React.FC = () => (
  <group rotation={[0, 0, Math.PI / 2]}>
    <mesh geometry={rolled().wood} material={rungMaterial()} castShadow receiveShadow />
    <Cord geometry={rolled().cord} />
  </group>
);

/** Burning, but without the light it gives: that belongs to where it hangs, or to the hand. */
export const LitLamp: React.FC = () => <GlassLampMesh><TorchFlame position={[0, LAMP_FLAME, 0]} width={0.11} height={0.17} phase={3.3} /></GlassLampMesh>;

// --- The bell ----------------------------------------------------------------

/** Hangs from its hook; a pull swings it, and its clapper comes after. */
export const BellMesh: React.FC<{ id?: string }> = ({ id = HAND }) => {
  const bell = useRef<THREE.Group>(null), clapper = useRef<THREE.Mesh>(null);
  useFrame(() => {
    if (!bell.current || !clapper.current) return;
    const since = sinceRung(id), lean = swingAt(since);
    bell.current.rotation.x = lean;
    clapper.current.rotation.x = THREE.MathUtils.clamp((swingAt(since - 0.14) - lean) * 1.1, -0.2, 0.2);
  });
  return (
    <group position={[0, HOOK, 0]}><group ref={bell}>
      <mesh geometry={bellGeometry()} material={bellMaterial()} position={[0, -HOOK, 0]} castShadow receiveShadow />
      <mesh ref={clapper} geometry={clapperGeometry()} material={bellMaterial()} position={[0, -CLAPPER, 0]} castShadow receiveShadow />
    </group></group>
  );
};

/** One mesh for every made thing: a new one will not compile without its entry here. */
export const MADE_MESHES: Record<MadeItem, React.FC> = {
  [ItemType.BLADE]: () => <BladeMesh />,
  [ItemType.BRONZE]: () => <BladeMesh bronze />,
  [ItemType.PITCH]: () => <group position={[0, -0.35, 0]}><TorchModel length={0.6} pitch /></group>,
  [ItemType.MARKER]: () => <MarkerMesh />,
  [ItemType.CHIME]: ChimeMesh,
  [ItemType.WHISTLE]: WhistleMesh,
  [ItemType.LANTERN]: CageMesh,
  [ItemType.SHOVEL]: ShovelMesh,
  [ItemType.LADDER]: LadderMesh,
  [ItemType.BAG]: BagMesh,
  [ItemType.GLASSLAMP]: LitLamp,
  // In the hand they would hide the way.
  [ItemType.HANGING]: () => <HangingMesh scale={0.62} />,
  [ItemType.ANTLERS]: () => <AntlersMesh scale={0.6} />,
  [ItemType.NESTBOX]: () => <NestBoxMesh scale={0.75} />,
  [ItemType.SUNCATCHER]: SunCatcherMesh,
  [ItemType.SPYGLASS]: SpyglassMesh,
  [ItemType.BELL]: () => <BellMesh />,
  [ItemType.BERRIES]: () => <BerriesMesh />,
  [ItemType.SKEWER]: () => <SkewerMesh />,
  [ItemType.ROAST]: () => <RoastMesh />,
  [ItemType.ROD]: () => <RodMesh />,
  [ItemType.CONCH]: ConchMesh,
  [ItemType.ACORN]: () => <SeedMesh item={ItemType.ACORN} />,
  [ItemType.CONE]: () => <SeedMesh item={ItemType.CONE} />,
  [ItemType.POD]: () => <SeedMesh item={ItemType.POD} />,
  [ItemType.GUMNUT]: () => <SeedMesh item={ItemType.GUMNUT} />,
  [ItemType.DAISY]: () => <FlowerMesh item={ItemType.DAISY} />,
  [ItemType.BUTTERCUP]: () => <FlowerMesh item={ItemType.BUTTERCUP} />,
  [ItemType.POPPY]: () => <FlowerMesh item={ItemType.POPPY} />,
  [ItemType.CORNFLOWER]: () => <FlowerMesh item={ItemType.CORNFLOWER} />,
  [ItemType.KNAPWEED]: () => <FlowerMesh item={ItemType.KNAPWEED} />,
  [ItemType.BLUEBELL]: () => <FlowerMesh item={ItemType.BLUEBELL} />,
  [ItemType.ANEMONE]: () => <FlowerMesh item={ItemType.ANEMONE} />,
};

export const MadeMesh: React.FC<{ item: MadeItem }> = ({ item }) => {
  const Mesh = useMemo(() => MADE_MESHES[item], [item]);
  return <Mesh />;
};
