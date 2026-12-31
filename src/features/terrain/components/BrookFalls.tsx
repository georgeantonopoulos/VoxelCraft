import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { ConvexHullCollider, RigidBody, useRapier } from '@react-three/rapier';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STANDING_STONE_SHADER } from '@core/graphics/GroundItemShaders';
import { stoneUniforms } from '@core/graphics/scans';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { buildRockGeometry } from '@core/items/ItemGeometry';
import { hash01 } from '@core/math/noise';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { DRAW_ORDER } from '@core/render/drawOrder';
import { litMaterial } from '@core/render/materials';
import type { Brook } from '../logic/brooks';
import { airTime, laid, LEDGE, lipAt, topOver, widthOn, type Ledge } from '../logic/ledges';

/**
 * The falls of a brook (`ledges.ts` says where): the shelf and the boulders that
 * hold the water, the sheet that comes off the lip, and the drops it throws up.
 * One mesh of each for a whole brook.
 */

// --- The rock -------------------------------------------------------------------------------------------------

const ROCKS = 5, SQUAT = 0.86;
const rocks = new Map<number, THREE.BufferGeometry>();
const rock = (k: number): THREE.BufferGeometry => {
  let g = rocks.get(k);
  if (!g) { g = buildRockGeometry(1, 60 + k * 3, 4, SQUAT); g.deleteAttribute('uv'); rocks.set(k, g); }
  return g;
};

/** `aWash`: metres over the ground at its foot, and how wet it is kept. */
const washed = (g: THREE.BufferGeometry, wash: (x: number, y: number, z: number) => [number, number]): THREE.BufferGeometry => {
  const p = g.getAttribute('position'), out = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) out.set(wash(p.getX(i), p.getY(i), p.getZ(i)), i * 2);
  return g.setAttribute('aWash', new THREE.BufferAttribute(out, 2));
};

/** The shelf in its own frame: x across, y up from the water's level, z the way the water falls, the lip at 0. */
const shelf = (l: Ledge): THREE.BufferGeometry => {
  const lies = l.lip - l.from, long = lies + 0.6, deep = l.drop + 0.4;
  const box = new THREE.BoxGeometry(1, 1, 1, 18, 9, 14);
  box.deleteAttribute('uv'); box.deleteAttribute('normal');
  const g = mergeVertices(box), p = g.getAttribute('position') as THREE.BufferAttribute, own = Math.floor(l.own * 900), smooth = THREE.MathUtils.smoothstep;
  const n = (a: number, b: number, c: number, f: number): number => {
    // Smooth noise between the corners of a lattice.
    const x = a * f + 90, y = b * f + 90, z = c * f + 90, i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), e = (t: number) => t * t * (3 - 2 * t), u = e(x - i), v = e(y - j), w = e(z - k);
    let sum = 0;
    for (const [q, r, s] of [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]]) sum += hash01(i + q + own, j + r, k + s, 833) * (q ? u : 1 - u) * (r ? v : 1 - v) * (s ? w : 1 - w);
    return sum - 0.5;
  };
  const beside = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2, h = p.getY(i) + 0.5, v = p.getZ(i) + 0.5, down = (1 - h) * deep;
    let z = -long * (1 - v);
    const wet = widthOn(l, 1 + z / lies), side = Math.sign(u), a = Math.abs(u);
    // As wide as the water, and a ragged rim beyond it; to the sides it spreads towards its foot, as rock that comes out of the ground does.
    let x = u * (wet + 0.2 + 0.26 * n(side * 3, 0, z, 2.1)) + side * a * a * a * (down * 0.55 + 0.35 * n(side * 9, down, z, 2.7) * Math.min(1, down * 5));
    beside[i] = Math.abs(x) / wet;
    let y = -down;
    if (h === 1) {
      // A shallow trough. Its rim stands a hand over the water here and there, and falls away outside; its back goes down into the ground.
      const rim = smooth(beside[i], 0.82, 1.02);
      y = -0.055 + n(x, 0, z, 3.1) * 0.04 + rim * (0.075 + 0.14 * n(x, 4, z, 2.6)) - 0.10 * smooth(a, 0.93, 1) - 0.24 * smooth(-z + 1.3 * n(x, 8, 0, 1.6), lies - 0.35, long - 0.1);
    }
    // The whole of the shelf follows its lip; the face stands back under it in steps, as beds do.
    z += lipAt(l, -x / l.half) * v;
    if (v === 1) {
      const bed = Math.floor(down / 0.17 + 0.4);
      z += (h === 1 ? 0 : -0.05 - 0.11 * hash01(own, bed, 3, 834)) + n(x, bed * 3, 0, 2.3) * 0.13;
      if (h === 1) y -= 0.02;
    }
    if (h < 1) z += n(x, y + 7, z, 4.2) * 0.05;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  let at = 0;
  return washed(g, (_x, y) => [y + l.drop, 1 - 0.85 * smooth(beside[at++], 0.96, 1.12)]);
};

const placed = (l: Ledge, middle: THREE.Vector3): THREE.Matrix4 =>
  // Right-handed: across = up x way.
  new THREE.Matrix4().makeBasis(new THREE.Vector3(l.dz, 0, -l.dx), new THREE.Vector3(0, 1, 0), new THREE.Vector3(l.dx, 0, l.dz)).setPosition(l.x - middle.x, l.level - middle.y, l.z - middle.z);
const lies = (b: Ledge['boulders'][number], middle: THREE.Vector3): THREE.Matrix4 =>
  new THREE.Matrix4().compose(new THREE.Vector3(b.x, b.y, b.z).sub(middle), new THREE.Quaternion().setFromEuler(new THREE.Euler((b.own - 0.5) * 0.4, b.own * 40, ((b.own * 7) % 1 - 0.5) * 0.4)), new THREE.Vector3(b.r, b.r, b.r));

const partsOf = (l: Ledge, middle: THREE.Vector3): THREE.BufferGeometry[] => [
    shelf(l).applyMatrix4(placed(l, middle)),
    ...l.boulders.map((b) => washed(rock(Math.floor(b.own * 997) % ROCKS).clone().applyMatrix4(lies(b, middle)), (x, y, z) => {
      // Wet up to a little over the water, and where the spray reaches.
      const px = x + middle.x - l.x, pz = z + middle.z - l.z, before = px * l.dx + pz * l.dz, water = before > 0 ? l.foot : l.level, h = y + middle.y - water;
      return [Math.max(0, y + middle.y - (b.y - b.r * 0.3)), Math.max(1 - THREE.MathUtils.smoothstep(h, 0.03, 0.12), before > 0 ? 0.55 * (1 - THREE.MathUtils.smoothstep(h, 0.1, 0.5)) : 0)];
    })),
];
const joined = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const g = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  g.computeBoundingSphere();
  return g;
};

let stone: THREE.Material | null = null;
const rockMaterial = (): THREE.Material => stone ??= litMaterial({
  baseMaterial: THREE.MeshStandardMaterial, metalness: 0, defines: { WASHED: '' },
  vertexShader: STANDING_STONE_SHADER.vertex, fragmentShader: STANDING_STONE_SHADER.fragment,
  uniforms: stoneUniforms({ color: '#85827b', zoom: 1.6, moss: 1 }),
});

// --- The sheet of water ----------------------------------------------------------------------------------------

/** Two curtains, one behind the other: every strand leaves the lip at a speed of its own, so none of them is a flat pane. */
const DOWN = 14, ACROSS = 44, CURTAINS = 2;
const SHEET_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform float uTimeLast;
  attribute vec4 aSheet;  // -1..1 across, seconds since it left the lip, half its width, seconds until it lands
  attribute vec3 aFalls;  // the way it falls, its own number
  varying vec4 vSheet;
  varying float vOwn;
  varying vec2 vFalls;
  void main() {
    vSheet = aSheet; vOwn = aFalls.z; vFalls = aFalls.xy;
    csm_Position = position;
    // Where this water was a frame ago, or its beads are smeared into one pane.
    float gone = clamp(uTime - uTimeLast, 0.0, 0.05), fell = max(aSheet.y, 0.0);
    csm_LocalLast = position - vec3(aFalls.x * ${LEDGE.leaves.toFixed(3)}, -9.81 * fell, aFalls.y * ${LEDGE.leaves.toFixed(3)}) * gone;
    // It lets light through and scatters it, so its upper side counts for much.
    csm_Normal = normalize(vec3(aFalls.x * 0.8, 0.75, aFalls.y * 0.8));
  }
`;
const SHEET_FRAGMENT = /* glsl */ `
  uniform sampler3D uNoiseTexture;
  uniform float uTime;
  varying vec4 vSheet;
  varying float vOwn;
  varying vec2 vFalls;
  float grain(vec3 p) { return texture(uNoiseTexture, p).r; }
  void main() {
    float x = vSheet.x * vSheet.z, t = max(vSheet.y, 0.0), done = clamp(vSheet.y / vSheet.w, 0.0, 1.0);
    // What left the lip together stays together: every pattern is carried along by its own time of leaving.
    float left = vSheet.y - uTime;
    float strand = grain(vec3(x * 1.7 + vOwn * 9.0, left * 0.13, vOwn * 5.0));
    float thread = grain(vec3(x * 7.5 + vOwn * 7.0, left * 0.34, 0.31 + vOwn));
    float beside = grain(vec3((x + 0.012) * 7.5 + vOwn * 7.0, left * 0.34, 0.31 + vOwn));
    float bead = grain(vec3(x * 11.0, left * 3.1, 0.77 + vOwn));
    // Thick and thin places of the lip, which stay where they are.
    float lip = grain(vec3(x * 2.4 + vOwn * 31.0, 0.13, vOwn * 3.0));
    float body = 0.38 * lip + 0.32 * strand + 0.30 * thread;
    // Nearly whole at the lip; it parts into strings as it falls, first where it is thin, and the strings into beads.
    float torn = mix(0.36, 0.53, smoothstep(0.0, 0.8, done)) + 0.10 * smoothstep(0.72, 1.0, abs(vSheet.x));
    float there = smoothstep(torn - 0.045, torn + 0.05, body + (bead - 0.5) * 0.34 * done);
    // Clear where it bends over the lip, full of air further down.
    float white = smoothstep(0.42, 0.68, 0.50 * thread + 0.22 * strand + 0.28 * bead + 0.17 * done);
    float edge = 1.0 - smoothstep(0.86, 1.0, abs(vSheet.x) + (thread - 0.5) * 0.3);
    float begins = smoothstep(-0.12, 0.02, vSheet.y);
    // Every string is round: its sides turn away from the light.
    csm_FragNormal = normalize(csm_FragNormal + (viewMatrix * vec4(vFalls.y, 0.0, -vFalls.x, 0.0)).xyz * clamp((thread - beside) * 9.0, -0.9, 0.9));
    csm_DiffuseColor = vec4(mix(vec3(0.10, 0.14, 0.13), vec3(0.84, 0.87, 0.87), white * (0.55 + 0.45 * smoothstep(0.36, 0.62, bead))), there * edge * begins * mix(0.20, 0.94, white * (0.30 + 0.70 * smoothstep(0.0, 0.55, done))));
    // Where there is hardly any water, the rock behind must not be told that it falls.
    if (csm_DiffuseColor.a < 0.1) discard;
    csm_Roughness = mix(0.10, 0.55, white);
    csm_Metalness = 0.0;
  }
`;
const sheetOf = (ledges: readonly Ledge[], middle: THREE.Vector3): THREE.BufferGeometry => {
  const pos: number[] = [], sheet: number[] = [], falls: number[] = [], index: number[] = [];
  // The last is drawn first: the further curtain is behind.
  for (const l of ledges) for (let c = CURTAINS - 1; c >= 0; c--) {
    const base = pos.length / 3, lands = airTime(l.drop), own = (l.own + c * 0.37) % 1;
    const wave = (x: number, f: number): number => { const a = x * f + 50, i = Math.floor(a), t = a - i, e = t * t * (3 - 2 * t), at = (k: number) => hash01(Math.floor(own * 900), k, c, 835); return at(i) * (1 - e) + at(i + 1) * e - 0.5; };
    for (let j = 0; j <= DOWN; j++) for (let i = 0; i <= ACROSS; i++) {
      const u = (i / ACROSS) * 2 - 1, t = -0.12 + ((lands + 0.13) * j) / DOWN, air = Math.max(0, t);
      // It leaves faster in the middle, and draws together as it falls.
      const x = u * l.half, faster = 1.1 - 0.35 * u * u + 0.55 * wave(x, 3.1) + 0.32 * wave(x, 9.7) - 0.3 * c,
        out = t * LEDGE.leaves * (t > 0 ? faster : 1) + 0.02 - 0.015 * c + lipAt(l, -u), across = u * l.half * (1 - 0.12 * (air / lands)), y = l.level + 0.004 - 4.905 * air * air - 0.02 * u * u - 0.012 * c + 0.022 * wave(x, 5.3);
      pos.push(l.x + l.dx * out + l.dz * across - middle.x, y - middle.y, l.z + l.dz * out - l.dx * across - middle.z);
      sheet.push(u, t, l.half, lands); falls.push(l.dx, l.dz, own);
      if (i && j) { const o = base + j * (ACROSS + 1) + i, w = ACROSS + 1; index.push(o - w - 1, o - 1, o - w, o - w, o - 1, o); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aSheet', new THREE.Float32BufferAttribute(sheet, 4));
  g.setAttribute('aFalls', new THREE.Float32BufferAttribute(falls, 3));
  g.setIndex(index); g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
};
let water: THREE.Material | null = null;
const sheetMaterial = (): THREE.Material => water ??= litMaterial({
  baseMaterial: THREE.MeshStandardMaterial, vertexShader: SHEET_VERTEX, fragmentShader: SHEET_FRAGMENT, metalness: 0,
  transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uNoiseTexture: { value: getNoiseTexture() }, uTime: sharedUniforms.uTime, uTimeLast: sharedUniforms.uTimeLast },
});

// --- The drops it throws up ------------------------------------------------------------------------------------

const DROPS = 46, DROPS_FAR = 26;
const DROP_VERTEX = /* glsl */ `
  attribute vec4 aFoot;   // where the water lands, its own number
  attribute vec4 aWay;    // the way it falls, half its width, how far it fell
  uniform float uTime;
  uniform float uTimeLast;
  varying vec3 vOut;
  float roll(float a, float b) { return fract(sin(mod(a * 91.7 + b * 47.3, 61.0)) * 437.585); }
  // Its place at a time in one of its short flights; each flight is another.
  vec3 at(float age, float which) {
    float a = roll(aFoot.w, which), b = roll(aFoot.w + 0.31, which), c = roll(aFoot.w + 0.67, which), up = mix(0.35, 1.0, a) * sqrt(2.0 * 9.81 * aWay.w) * 0.42;
    float across = (b * 2.0 - 1.0) * aWay.z * 0.9, out1 = mix(-0.25, 0.75, c);
    vec3 from = aFoot.xyz + vec3(aWay.y * across, 0.03, -aWay.x * across);
    return from + vec3(aWay.x * out1 + aWay.y * (b - 0.5) * 0.9, 0.0, aWay.y * out1 - aWay.x * (b - 0.5) * 0.9) * age + vec3(0.0, up * age - 4.905 * age * age, 0.0);
  }
  void main() {
    float long1 = 0.26 + 0.16 * fract(aFoot.w * 7.7), beat = uTime / long1 + aFoot.w * 13.0, which = mod(floor(beat), 57.0), age = fract(beat) * long1, step1 = min(uTime - uTimeLast, age);
    vec3 here = at(age, which);
    float size = mix(0.0035, 0.009, pow(fract(aFoot.w * 31.3), 3.0)) * (1.0 - smoothstep(${(DROPS_FAR - 10).toFixed(1)}, ${DROPS_FAR.toFixed(1)}, distance(aFoot.xyz, cameraPosition)));
    if (size < 0.0005 || here.y < aFoot.y) { csm_Position = csm_PositionLast = vec3(0.0, -9999.0, 0.0); }
    else { csm_Position = here + position * size; csm_PositionLast = at(age - step1, which) + position * size; }
    vOut = normalize(position); csm_Normal = vOut;
  }
`;
const DROP_FRAGMENT = /* glsl */ `
  varying vec3 vOut;
  void main() {
    csm_DiffuseColor = vec4(vec3(0.62, 0.66, 0.67) * mix(0.7, 1.0, smoothstep(-0.4, 0.6, vOut.y)), 1.0);
    csm_Roughness = 0.2;
    csm_Metalness = 0.0;
  }
`;
const dropsOf = (ledges: readonly Ledge[]): THREE.InstancedBufferGeometry => {
  const ball = new THREE.IcosahedronGeometry(1, 0), g = new THREE.InstancedBufferGeometry(), foot: number[] = [], way: number[] = [];
  g.setAttribute('position', ball.getAttribute('position')); g.setAttribute('normal', ball.getAttribute('normal'));
  const box = new THREE.Box3();
  for (const l of ledges) {
    const out = LEDGE.leaves * airTime(l.drop), many = Math.round(DROPS * THREE.MathUtils.clamp((l.drop * l.half) / 0.5, 0.35, 1));
    for (let k = 0; k < many; k++) { foot.push(l.x + l.dx * out, l.foot + 0.04, l.z + l.dz * out, (k + l.own) / many); way.push(l.dx, l.dz, l.half, l.drop); }
    box.expandByPoint(new THREE.Vector3(l.x, l.level, l.z)); box.expandByPoint(new THREE.Vector3(l.x, l.foot, l.z));
  }
  g.setAttribute('aFoot', new THREE.InstancedBufferAttribute(new Float32Array(foot), 4));
  g.setAttribute('aWay', new THREE.InstancedBufferAttribute(new Float32Array(way), 4));
  g.instanceCount = foot.length / 4;
  g.boundingSphere = box.expandByScalar(1.5).getBoundingSphere(new THREE.Sphere());
  return g;
};
let drop: THREE.Material | null = null;
const dropMaterial = (): THREE.Material => drop ??= litMaterial({
  baseMaterial: THREE.MeshStandardMaterial, vertexShader: DROP_VERTEX, fragmentShader: DROP_FRAGMENT, metalness: 0,
  uniforms: { uTime: sharedUniforms.uTime, uTimeLast: sharedUniforms.uTimeLast },
});

// --- What one bumps into ---------------------------------------------------------------------------------------

/** Points of a rough hull: every so many corners are enough. */
const hullOf = (g: THREE.BufferGeometry, m: THREE.Matrix4, step: number): Float32Array => {
  const p = g.getAttribute('position'), v = new THREE.Vector3(), out: number[] = [];
  for (let i = 0; i < p.count; i += step) out.push(...v.fromBufferAttribute(p, i).applyMatrix4(m).toArray());
  return new Float32Array(out);
};
const sameLedge = (a: { ledge: Ledge }, b: { ledge: Ledge }): boolean => a.ledge.own === b.ledge.own && a.ledge.lip === b.ledge.lip && a.ledge.x === b.ledge.x;
const Solid: React.FC<{ ledge: Ledge }> = React.memo(({ ledge: l }) => {
  const hulls = useMemo(() => {
    const middle = new THREE.Vector3(l.x, l.level, l.z), wide = l.half + 0.3, long = l.lip - l.from + 0.4, block = new THREE.BoxGeometry(wide * 2, l.drop + 0.35, long).translate(0, -(l.drop + 0.35) / 2 - 0.05, -long / 2 - 0.03);
    // Wider at its back, as the shelf is.
    const at = block.getAttribute('position');
    for (let i = 0; i < at.count; i++) if (at.getZ(i) < -long / 2) at.setX(i, Math.sign(at.getX(i)) * (l.back + 0.15));
    return [hullOf(block, placed(l, middle), 1), ...l.boulders.filter((b) => b.r > 0.22).map((b) => hullOf(rock(Math.floor(b.own * 997) % ROCKS), lies(b, middle), 23))];
  }, [l]);
  const { world } = useRapier();
  useEffect(() => {
    // What lay here while the rock was not yet there comes up onto it (the player: Player.tsx).
    world.forEachRigidBody((b) => {
      if (!b.isDynamic()) return;
      const t = b.translation(), top = topOver(l, t.x, t.y, t.z);
      if (top !== null) { b.setTranslation({ x: t.x, y: top + 0.15, z: t.z }, true); b.setLinvel({ x: 0, y: 0, z: 0 }, true); }
    });
    laid.add(l);
    return () => { laid.delete(l); };
  }, [l, world]);
  return (
    <RigidBody type="fixed" colliders={false} position={[l.x, l.level, l.z]} userData={{ type: 'standing_stone' }}>
      {hulls.map((h, i) => <ConvexHullCollider key={i} args={[h]} />)}
    </RigidBody>
  );
}, sameLedge);

interface Made { middle: THREE.Vector3; rock: THREE.BufferGeometry; sheet: THREE.BufferGeometry; drops: THREE.BufferGeometry; ledges: readonly Ledge[] }
export const BrookFalls: React.FC<{ brook: Brook; ledges: readonly Ledge[] }> = ({ brook, ledges }) => {
  const [made, setMade] = useState<Made | null>(null);
  // One fall a frame: all those of a brook at once held the picture up. Until they are done the old ones stay.
  const work = useRef<{ ledges: readonly Ledge[]; parts: THREE.BufferGeometry[]; middle: THREE.Vector3; next: number } | null>(null);
  useEffect(() => {
    work.current = { ledges, parts: [], middle: new THREE.Vector3(ledges[0].x, ledges[0].level, ledges[0].z), next: 0 };
    return () => { work.current?.parts.forEach((g) => g.dispose()); work.current = null; };
  }, [ledges]);
  useFrame(() => {
    const w = work.current;
    if (!w) return;
    if (w.next < w.ledges.length) { w.parts.push(...partsOf(w.ledges[w.next++], w.middle)); return; }
    work.current = null;
    setMade({ middle: w.middle, ledges: w.ledges, rock: joined(w.parts), sheet: sheetOf(w.ledges, w.middle), drops: dropsOf(w.ledges) });
  });
  useEffect(() => () => { made?.rock.dispose(); made?.sheet.dispose(); made?.drops.dispose(); }, [made]);
  if (!made) return null;
  return (
    <>
      <mesh position={made.middle} geometry={made.rock} material={rockMaterial()} castShadow receiveShadow userData={{ cost: 'brooks' }} />
      <mesh position={made.middle} geometry={made.sheet} material={sheetMaterial()} receiveShadow renderOrder={DRAW_ORDER.water + 0.5} userData={{ cost: 'brooks' }} />
      <mesh geometry={made.drops} material={dropMaterial()} userData={{ cost: 'brooks' }} />
      {made.ledges.map((l) => <Solid key={`${brook.id} ${l.lip}`} ledge={l} />)}
    </>
  );
};
