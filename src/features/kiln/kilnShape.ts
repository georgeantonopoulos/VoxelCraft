import * as THREE from 'three';
import { KILN_RADIUS, ROUND_TOP } from './kiln';

/**
 * The shape of a kiln, from old field ovens: a dome of earth smeared up by hand,
 * thick at the foot, an arched mouth with a lip, a hole at the top. Described
 * as a distance to its wall and skinned with one point per cell, so mouth, lip
 * and dome run into each other as clay does. Its mouth looks along +Z, the
 * ground is y = 0.
 */

const STEP = 0.038, BLOCK = 4;
const LOW = [-0.92, -0.3, -0.92] as const, HIGH = [0.92, 1.28, 0.98] as const;
/** Half the width of the mouth, its sill and where its arch begins (m). */
export const MOUTH = { half: 0.17, sill: 0.13, spring: 0.33 } as const;
const VENT = 0.08, WALL = 0.13;

const hash = (x: number, y: number, z: number): number => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const noise = (x: number, y: number, z: number): number => {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = x - i, g = y - j, h = z - k;
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), w = h * h * (3 - 2 * h), mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const face = (n: number) => mix(mix(hash(i, j, n), hash(i + 1, j, n), u), mix(hash(i, j + 1, n), hash(i + 1, j + 1, n), u), v);
  return mix(face(k), face(k + 1), w);
};
/** The larger of two, their meeting rounded off over `k`. */
const roundMax = (a: number, b: number, k: number): number => { const h = Math.max(0, 1 - Math.abs(a - b) / k); return Math.max(a, b) + h * h * k * 0.25; };
const roundMin = (a: number, b: number, k: number): number => -roundMax(-a, -b, k);

/** Distance to a dome of this radius and height, about. */
const dome = (r: number, y: number, wide: number, tall: number): number => {
  const q = Math.pow(Math.pow(r / wide, 2.5) + Math.pow(Math.max(0, y) / tall, 2.5), 1 / 2.5);
  return (q - 1) * wide;
};
const outer = (x: number, y: number, z: number): number => {
  const r = Math.hypot(x, z);
  // Not turned on a wheel: bulges a hand wide, and dents of palms and fingers.
  const uneven = (noise(x * 2.6 + 9, y * 2.6, z * 2.6) - 0.5) * 0.085 + (noise(x * 7 + 3, y * 9, z * 7) - 0.5) * 0.034;
  return dome(r, y, KILN_RADIUS - 0.05 + 0.09 * Math.exp(-Math.max(0, y + 0.02) / 0.09), ROUND_TOP[3]) + uneven;
};
const mouthAt = (x: number, y: number): number => (y < MOUTH.spring ? Math.max(Math.abs(x) - MOUTH.half, MOUTH.sill - y) : Math.hypot(x, y - MOUTH.spring) - MOUTH.half);

/** Below 0 inside the clay, for `rounds` of wall. */
export const clayAt = (x: number, y: number, z: number, rounds: number): number => {
  const out = outer(x, y, z), r = Math.hypot(x, z), mouth = mouthAt(x, y);
  let d = out;
  // A lip was pressed on round the mouth, and a collar round the hole.
  if (z > 0) d = roundMin(d, roundMax(out - 0.05, Math.abs(mouth - 0.045) - 0.045, 0.05), 0.07);
  d = roundMin(d, roundMax(Math.abs(r - VENT - 0.035) - 0.03, Math.abs(y - ROUND_TOP[3] + 0.01) - 0.05, 0.04), 0.06);
  d = roundMax(d, -dome(r, y, KILN_RADIUS - 0.05 - WALL, ROUND_TOP[3] - WALL), 0.03);
  // The hearth runs in from the mouth as a shelf, for the pan to stand on.
  if (z > 0) d = roundMin(d, roundMax(roundMax(Math.abs(x) - 0.19, Math.abs(z - 0.4) - 0.2, 0.06), Math.max(y - MOUTH.sill, -0.2 - y), 0.05), 0.05);
  if (z > 0) d = roundMax(d, -mouth, 0.05);
  if (y > 0.6) d = roundMax(d, -(r - VENT), 0.04);
  if (rounds < 3) {
    // The rim as it was left: up and down by a hand's breadth, rounded over.
    const a = Math.atan2(x, z);
    d = roundMax(d, y - ROUND_TOP[rounds] - 0.03 * Math.sin(a * 3 + rounds) - 0.05 * (noise(Math.cos(a) * 3 + 5, rounds, Math.sin(a) * 3) - 0.5), 0.1);
  }
  return d;
};

/** 0..1: the soot of its smoke, over the mouth and round the hole at the top. */
const sootAt = (x: number, y: number, z: number, rounds: number): number => {
  const over = y - MOUTH.spring - MOUTH.half * 0.6;
  const fan = z > 0 && over > -0.12 ? Math.exp(-((x / (0.13 + 0.3 * Math.max(0, over))) ** 2)) * Math.max(0, 1 - Math.max(0, over) / 0.55) : 0;
  const top = rounds === 3 ? Math.exp(-(((Math.hypot(x, z) - VENT) / 0.14) ** 2)) * Math.max(0, Math.min(1, (y - 0.85) / 0.15)) : 0;
  return Math.min(1, Math.max(fan, top));
};

/** The wall after so many rounds. `aLook`: 0 (clay), how far inside, soot, how open. */
const build = (rounds: number): THREE.BufferGeometry => {
  const n = [0, 1, 2].map((i) => Math.ceil((HIGH[i] - LOW[i]) / STEP) + 1), [nx, ny, nz] = n;
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const d = new Float32Array(nx * ny * nz);
  const ask = (i: number, j: number, k: number) => clayAt(LOW[0] + i * STEP, LOW[1] + j * STEP, LOW[2] + k * STEP, rounds);
  // A block of cells whose middle is far from the skin is asked once: most of them are.
  for (let k0 = 0; k0 < nz; k0 += BLOCK) for (let j0 = 0; j0 < ny; j0 += BLOCK) for (let i0 = 0; i0 < nx; i0 += BLOCK) {
    const half = (BLOCK - 1) / 2, mid = ask(i0 + half, j0 + half, k0 + half), far = Math.abs(mid) > BLOCK * STEP;
    for (let k = k0; k < Math.min(nz, k0 + BLOCK); k++) for (let j = j0; j < Math.min(ny, j0 + BLOCK); j++) for (let i = i0; i < Math.min(nx, i0 + BLOCK); i++) d[at(i, j, k)] = far ? mid : ask(i, j, k);
  }
  /** What the grid says of a place, between its points: good enough for slopes and shade. */
  const near = (x: number, y: number, z: number) => {
    const c = [x, y, z].map((v, a) => Math.max(0, Math.min(n[a] - 1.001, (v - LOW[a]) / STEP))), [i, j, k] = c.map(Math.floor), [u, v, w] = [c[0] - i, c[1] - j, c[2] - k];
    const row = (q: number, r: number) => d[at(i, q, r)] * (1 - u) + d[at(i + 1, q, r)] * u;
    return (row(j, k) * (1 - v) + row(j + 1, k) * v) * (1 - w) + (row(j, k + 1) * (1 - v) + row(j + 1, k + 1) * v) * w;
  };
  const point = new Int32Array(d.length).fill(-1), place: number[] = [], normal: number[] = [], look: number[] = [], index: number[] = [];
  const e = STEP * 0.75;
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let sx = 0, sy = 0, sz = 0, cuts = 0;
    for (let c = 0; c < 8; c++) for (const bit of [1, 2, 4]) {
      if (c & bit) continue;
      const a = d[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))], o = c | bit, b = d[at(i + (o & 1), j + ((o >> 1) & 1), k + (o >> 2))];
      if (a < 0 === b < 0) continue;
      const t = a / (a - b);
      sx += (c & 1) + (bit === 1 ? t : 0); sy += ((c >> 1) & 1) + (bit === 2 ? t : 0); sz += (c >> 2) + (bit === 4 ? t : 0); cuts++;
    }
    if (!cuts) continue;
    const x = LOW[0] + (i + sx / cuts) * STEP, y = LOW[1] + (j + sy / cuts) * STEP, z = LOW[2] + (k + sz / cuts) * STEP;
    const nrm = new THREE.Vector3(near(x + e, y, z) - near(x - e, y, z), near(x, y + e, z) - near(x, y - e, z), near(x, y, z + e) - near(x, y, z - e)).normalize();
    let open = 0;
    for (const far of [0.05, 0.12, 0.24]) open += Math.min(1, Math.max(0, near(x + nrm.x * far, y + nrm.y * far, z + nrm.z * far) / far)) / 3;
    point[at(i, j, k)] = place.length / 3;
    place.push(x, y, z); normal.push(nrm.x, nrm.y, nrm.z);
    look.push(0, THREE.MathUtils.smoothstep(-outer(x, y, z), 0.02, WALL * 0.9), sootAt(x, y, z, rounds), open);
  }
  // One square for every edge of the grid that goes through the skin.
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const a = d[at(i, j, k)] < 0;
    const square = (p: number, q: number, r: number, s: number, turned: boolean) => { if (turned) index.push(p, q, r, p, r, s); else index.push(p, r, q, p, s, r); };
    if (a !== d[at(i + 1, j, k)] < 0) square(point[at(i, j - 1, k - 1)], point[at(i, j, k - 1)], point[at(i, j, k)], point[at(i, j - 1, k)], a);
    if (a !== d[at(i, j + 1, k)] < 0) square(point[at(i - 1, j, k - 1)], point[at(i - 1, j, k)], point[at(i, j, k)], point[at(i, j, k - 1)], a);
    if (a !== d[at(i, j, k + 1)] < 0) square(point[at(i - 1, j - 1, k)], point[at(i, j - 1, k)], point[at(i, j, k)], point[at(i - 1, j, k)], a);
  }
  return finish(place, normal, look, index);
};

const finish = (place: number[], normal: number[], look: number[], index: number[] | null): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('aLook', new THREE.Float32BufferAttribute(look, 4));
  if (index) g.setIndex(index);
  return g;
};

/** Where the pan with the sand stands: just inside the mouth (m). */
export const PAN = { y: MOUTH.sill + 0.01, z: 0.4, r: 0.145 } as const;
/** A clay pan (part 0) and what lies in it (part 1), a heap that sinks as it melts: the shader lowers it by `aLook.y`. */
const pan = (): THREE.BufferGeometry => {
  const place: number[] = [], normal: number[] = [], look: number[] = [], index: number[] = [], around = 36;
  const turn = (profile: [number, number][], part: number) => {
    const first = place.length / 3, g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), around), p = g.attributes.position, m = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z), rough = part ? (noise(x * 22 + 4, 1, z * 22) - 0.5) * 0.022 * (1 - (r / PAN.r) ** 2) : 0;
      place.push(x * (1 + 0.03 * Math.sin(3 * Math.atan2(x, z))), p.getY(i) + rough, z); normal.push(m.getX(i), m.getY(i), m.getZ(i));
      look.push(part, part ? 1 - Math.min(1, r / (PAN.r - 0.02)) : 0, 0, part ? 1 : 0.75);
    }
    for (let i = 0; i < g.index!.count; i++) index.push(first + g.index!.getX(i));
  };
  const { r } = PAN;
  turn([[0.001, 0], [r * 0.8, 0.002], [r * 0.95, 0.02], [r, 0.052], [r - 0.012, 0.058], [r - 0.024, 0.05], [r * 0.78, 0.018], [0.001, 0.012]], 0);
  turn([[r - 0.022, 0.034], [r * 0.7, 0.046], [r * 0.45, 0.062], [r * 0.2, 0.074], [0.001, 0.078]], 1);
  const g = finish(place, normal, look, index);
  g.computeVertexNormals();
  return g;
};

const made: THREE.BufferGeometry[] = [];
/** The wall after 1..3 rounds. */
export const wallGeometry = (rounds: number): THREE.BufferGeometry => (made[rounds] ??= build(rounds));
let panMade: THREE.BufferGeometry | null = null;
export const panGeometry = (): THREE.BufferGeometry => (panMade ??= pan());

/** The same shape with a state of its own, so that all kilns share one material. xyzw: heat, fire, melted, damp. */
export const withState = (shape: THREE.BufferGeometry): { geometry: THREE.InstancedBufferGeometry; state: THREE.InstancedBufferAttribute } => {
  const geometry = new THREE.InstancedBufferGeometry(), state = new THREE.InstancedBufferAttribute(new Float32Array(4), 4);
  for (const [name, a] of Object.entries(shape.attributes)) geometry.setAttribute(name, a);
  geometry.setIndex(shape.index);
  geometry.setAttribute('aState', state);
  geometry.instanceCount = 1;
  shape.computeBoundingSphere();
  geometry.boundingSphere = shape.boundingSphere!.clone();
  return { geometry, state };
};
