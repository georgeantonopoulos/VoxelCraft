import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FORAGE_SHADER } from '@core/graphics/GroundItemShaders';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { fbm3 } from '@core/math/shapeNoise';
import { litMaterial, type UniformMaterial } from '@core/render/materials';
import type { ForageKind } from './makings';
import { mushroomShape } from '@core/items/ItemGeometry';

/** The shapes of the finds, in metres, lying flat: up is +Y, long along X. `uv` tells the shader where on the thing a point is. */

/** A round limb along a line, thinning by `r`; uv.x runs from `from` to `to`. */
export const limb = (points: THREE.Vector3[], r: (t: number) => number, along: number, round: number, from = 0, to = 1): THREE.BufferGeometry => {
  const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), along, 1, round, false);
  const p = g.attributes.position as THREE.BufferAttribute, uv = g.attributes.uv as THREE.BufferAttribute;
  const curve = g.parameters.path, mid = new THREE.Vector3(), at = new THREE.Vector3();
  for (let i = 0; i <= along; i++) {
    curve.getPointAt(i / along, mid);
    const k = r(i / along);
    for (let j = 0; j <= round; j++) {
      const n = i * (round + 1) + j;
      at.fromBufferAttribute(p, n).sub(mid).multiplyScalar(k).add(mid);
      p.setXYZ(n, at.x, at.y, at.z);
      uv.setX(n, from + (to - from) * (i / along));
    }
  }
  g.computeVertexNormals();
  return g;
};

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A drop that ran down before it set: thick below (+X), drawn out above. */
const resin = (): THREE.BufferGeometry => {
  const ball = new THREE.IcosahedronGeometry(1, 10);
  ball.deleteAttribute('uv'); ball.deleteAttribute('normal');
  const g = mergeVertices(ball, 1e-5), p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = 0.86 + fbm3(x * 1.6, y * 1.6, z * 1.6, 5, 3) * 0.3;
    const wide = 0.62 + 0.38 * THREE.MathUtils.smoothstep(x, -0.9, 0.5);
    p.setXYZ(i, x * n * 0.055, (y * wide * n + 0.25) * 0.02, z * wide * n * 0.027);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.count * 2), 2));
  g.computeVertexNormals();
  return g;
};

const FEATHER = 0.32;
/** Height of the shaft along it: it curls up at the tip. */
const curl = (t: number) => 0.004 + 0.03 * t * t;
const bow = (t: number) => 0.018 * Math.sin(t * Math.PI * 0.9);
const feather = (): THREE.BufferGeometry => {
  const along = 36, across = 5, points: number[] = [], uv: number[] = [], index: number[] = [];
  for (const side of [1, -1]) {
    const first = points.length / 3;
    for (let i = 0; i <= along; i++) for (let j = 0; j <= across; j++) {
      const t = 0.14 + 0.86 * (i / along), u = j / across;
      // The leading half is narrow, the other broad; both close at the tip.
      const full = (side > 0 ? 0.017 : 0.030) * Math.min(1, (t - 0.12) * 7) * Math.sqrt(Math.max(0, 1 - ((t - 0.35) / 0.66) ** 4 * (t > 0.35 ? 1 : 0)));
      points.push((t - 0.5) * FEATHER + u * full * 0.5, curl(t) + Math.sin(u * Math.PI * 0.55) * 0.005, bow(t) + side * u * full);
      uv.push(t, side * u);
    }
    const row = across + 1;
    for (let i = 0; i < along; i++) for (let j = 0; j < across; j++) {
      const a = first + i * row + j, b = a + row;
      index.push(...(side > 0 ? [a, a + 1, b, b, a + 1, b + 1] : [a, b, a + 1, b, b + 1, a + 1]));
    }
  }
  const vane = new THREE.BufferGeometry();
  vane.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  vane.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  vane.setIndex(index);
  vane.computeVertexNormals();
  const shaft = limb(Array.from({ length: 9 }, (_, i) => { const t = i / 8; return v((t - 0.5) * FEATHER, curl(t) + 0.001, bow(t)); }), (t) => 0.0021 * (1 - t * 0.85), 24, 6);
  const su = shaft.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < su.count; i++) su.setY(i, 2);
  return mergeGeometries([vane, shaft])!;
};

const SHELL = 0.105;
/** One half of a mussel: a pointed beak, a long curved back. */
const shell = (): THREE.BufferGeometry => {
  const rings = 20, round = 40, halves: THREE.BufferGeometry[] = [];
  for (const inside of [0, 1]) {
    const points: number[] = [], uv: number[] = [], index: number[] = [];
    for (let i = 0; i <= rings; i++) for (let j = 0; j <= round; j++) {
      const t = i / rings, a = (j / round) * Math.PI * 2;
      // The rim: an egg with its sharp end at the beak; every ring is that egg, smaller, touching the beak.
      const ex = 0.5 - 0.5 * Math.cos(a), wide = 0.27 * Math.sin(a) * (0.55 + 0.75 * ex) * (Math.sin(a) > 0 ? 1.15 : 0.85);
      const x = ex * t, z = wide * t, k = Math.min(1, Math.hypot((x - 0.42 * t) / 0.5, z / 0.3));
      const high = 0.20 * Math.sqrt(Math.max(0, 1 - t ** 2.2)) + 0.012;
      const wave = (fbm3(x * 9, z * 9, inside, 3, 2) - 0.5) * 0.012 * k;
      points.push((x - 0.5) * SHELL, (high * (inside ? 0.86 : 1) - (inside ? 0.014 : 0) + wave) * SHELL, z * SHELL * 1.5);
      uv.push(t, inside);
    }
    const row = round + 1;
    for (let i = 0; i < rings; i++) for (let j = 0; j < round; j++) {
      const a = i * row + j, b = a + row;
      index.push(...(inside ? [a, b, a + 1, b, b + 1, a + 1] : [a, a + 1, b, b, a + 1, b + 1]));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    halves.push(g);
  }
  return mergeGeometries(halves)!;
};

/** One side of a stag's crown, lying on its points. */
const antler = (): THREE.BufferGeometry => {
  const beam = [v(-0.30, 0.03, 0.02), v(-0.22, 0.055, -0.03), v(-0.08, 0.085, -0.075), v(0.08, 0.095, -0.065), v(0.22, 0.075, 0.0), v(0.32, 0.03, 0.08)];
  const tine = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, r: number, from: number) => limb([a, b, c], (t) => r * (1 - t) ** 0.7 + 0.0012, 12, 9, from, 1);
  return mergeGeometries([
    limb(beam, (t) => 0.0165 * (1 - t) ** 0.55 + 0.0015 + 0.012 * Math.exp(-(((t - 0.015) / 0.02) ** 2)), 44, 12),
    tine(v(-0.245, 0.048, -0.015), v(-0.215, 0.03, 0.07), v(-0.135, 0.012, 0.135), 0.0115, 0.2),
    tine(v(-0.06, 0.088, -0.077), v(-0.02, 0.055, 0.005), v(0.045, 0.012, 0.075), 0.0105, 0.35),
    tine(v(0.11, 0.094, -0.058), v(0.17, 0.10, -0.12), v(0.255, 0.075, -0.165), 0.0095, 0.45),
  ])!;
};

/** Half a hand of antler, its tip cut off to blow into. */
export const whistleGeometry = (() => {
  let g: THREE.BufferGeometry | null = null;
  return () => (g ??= limb([v(0, -0.055, 0), v(0.004, -0.02, 0), v(0.003, 0.02, 0), v(-0.004, 0.055, 0)], (t) => (0.0125 - 0.0045 * t) * (t < 0.02 || t > 0.98 ? 0.55 : 1), 40, 16));
})();

/** A crystal that a brook has rolled along: blunt faces, rounded corners. `uv.x`: how far towards the end the quartz sits on. */
const tinstone = (): THREE.BufferGeometry => {
  const ball = new THREE.IcosahedronGeometry(1, 14);
  ball.deleteAttribute('uv'); ball.deleteAttribute('normal');
  const g = mergeVertices(ball, 1e-5), p = g.attributes.position as THREE.BufferAttribute, uv = new Float32Array(p.count * 2);
  const faces = [v(0.3, 1, 0.2), v(-0.7, 0.75, 0.5), v(0.9, 0.35, 0.5), v(0.2, 0.3, 1), v(0.1, 0.55, -0.9), v(-1, -0.1, -0.35), v(0.85, -0.1, -0.7), v(-0.35, -0.2, 0.95), v(0, -1, 0)].map((f) => f.normalize());
  const at = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    at.fromBufferAttribute(p, i);
    // Cut by each face, the corners between two of them rounded off.
    let sum = 0;
    faces.forEach((f, k) => { sum += Math.pow(Math.max(0, at.dot(f)) / (0.74 + 0.1 * ((k * 0.618) % 1)), 30); });
    const r = Math.min(1.15, Math.pow(sum, -1 / 30)) * (1 + (fbm3(at.x * 3, at.y * 3, at.z * 3, 3, 3) - 0.5) * 0.07);
    uv[i * 2] = at.x * 0.5 + 0.5;
    p.setXYZ(i, at.x * r * 0.048, at.y * r * 0.040 + 0.026, at.z * r * 0.038);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
};

const SHAPES: Record<ForageKind, () => THREE.BufferGeometry> = { resin, feather, shell, antler, mushroom: mushroomShape, tinstone };
/** What wears this skin without being a find: carved antler, and what is eaten (features/food). */
export type Skin = ForageKind | 'carved' | 'berries' | 'fish' | 'roast' | 'cooked' | 'conch' | 'seed';
/** The numbers of FORAGE_SHADER. */
const KIND_NUMBER: Record<Skin, number> = { resin: 0, feather: 1, shell: 2, antler: 3, carved: 4, mushroom: 5, berries: 6, fish: 7, roast: 8, cooked: 9, conch: 10, seed: 11, tinstone: 12 };
const THIN: readonly Skin[] = ['feather', 'berries', 'fish', 'roast', 'seed'];

const shapes = new Map<ForageKind, THREE.BufferGeometry>(), materials = new Map<string, UniformMaterial>();
export const forageGeometry = (kind: ForageKind): THREE.BufferGeometry => {
  let g = shapes.get(kind);
  if (!g) shapes.set(kind, g = SHAPES[kind]());
  return g;
};
export const forageMaterial = (kind: Skin): UniformMaterial => {
  let m = materials.get(kind);
  if (!m) {
    materials.set(kind, m = litMaterial({
      baseMaterial: THREE.MeshStandardMaterial, metalness: 0, side: THIN.includes(kind) ? THREE.DoubleSide : THREE.FrontSide,
      vertexShader: FORAGE_SHADER.vertex, fragmentShader: FORAGE_SHADER.fragment,
      uniforms: { uKind: { value: KIND_NUMBER[kind] }, uNoiseTexture: { value: getNoiseTexture() }, uRain: sharedUniforms.uRain, uSunDir: sharedUniforms.uSunDir },
    }));
  }
  return m;
};
