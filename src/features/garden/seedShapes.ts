import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm3 } from '@core/math/shapeNoise';
import { skin } from '@core/items/foodShapes';
import { limb } from '@features/making/forageShapes';
import { ItemType } from '@/types';
import type { SeedItem } from './garden';

/**
 * What falls from trees, in metres, lying: up is +Y. `uv` for FORAGE_SHADER: x runs along
 * the part; the whole of y says which part it is, what is over that (0..0.4) how far round it.
 * 0 nut, 1 its cup, 2 a stalk, 3 a dry leaf, 4 the scale of a cone, 5 a pod, 6 a gum nut, 7 its inside.
 */
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const ROUND = 0.4;

/** Turned on a lathe: `r` and `y` along it. */
const lathe = (part: number, rows: number, round: number, at: (t: number) => readonly [number, number], lump = 0, seed = 0): THREE.BufferGeometry => skin(rows, round, (t, c) => {
  const a = -c * Math.PI * 2, [r, y] = at(t), x = Math.cos(a), z = Math.sin(a), n = 1 + (fbm3(x * 1.4 + seed, y * 60, z * 1.4, 3, 2) - 0.5) * lump;
  return [x * r * n, y, z * r * n, t, part + c * ROUND];
});
const stalk = (points: THREE.Vector3[], thick: number): THREE.BufferGeometry => {
  const g = limb(points, (t) => thick * (1.25 - 0.4 * t), 12, 7), uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 2 + uv.getY(i) * ROUND);
  return g;
};
const whole = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!;

/** An oak leaf of last year: round lobes, its edges curled up. */
const oakLeaf = (): THREE.BufferGeometry => skin(26, 10, (t, c) => {
  const u = c * 2 - 1, lobes = 0.72 + 0.28 * Math.cos(t * Math.PI * 9 + 0.6), half = 0.031 * Math.sin(Math.PI * Math.min(1, 0.04 + t * 0.95)) ** 0.8 * (0.55 + 0.6 * t) * lobes;
  return [(t - 0.5) * 0.135, 0.002 + 0.016 * Math.abs(u) ** 1.8 * lobes + 0.014 * (t - 0.45) ** 2 * 4, -u * half, Math.abs(u), 3 + t * ROUND];
});

const acorn = (): THREE.BufferGeometry => {
  const parts: THREE.BufferGeometry[] = [oakLeaf()];
  const one = (x: number, z: number, turn: number, tip: number, k: number, seed: number) => {
    // Along +Y: the cup at its foot, the point at its head; then laid on its side.
    const nut = lathe(0, 18, 26, (t) => [0.0118 * Math.sin(Math.PI * Math.min(1, 0.32 + t * 0.66)) ** 0.62 * (1 - 0.1 * t) + (t > 0.97 ? -0.0004 : 0), 0.004 + t * 0.031 + (t > 0.95 ? (t - 0.95) * 0.05 : 0)], 0.03, seed);
    const cup = lathe(1, 12, 26, (t) => { const a = t * Math.PI * 0.56; return [Math.sin(a) * 0.0142 + 0.0002, 0.0125 - Math.cos(a) * 0.0145]; }, 0.05, seed);
    const lip = lathe(1, 2, 26, (t) => [0.0141 - t * 0.0026, 0.0152 - t * 0.0012], 0.05, seed);
    const m = new THREE.Matrix4().compose(v(x, 0.0125 * k + 0.004, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, turn, -Math.PI / 2 + tip, 'YXZ')), v(k, k, k));
    for (const g of [nut, cup, lip]) parts.push(g.applyMatrix4(m));
    return v(0, 0, 0).applyMatrix4(m);
  };
  const a = one(-0.006, 0.013, 0.35, 0.1, 1, 1), b = one(-0.012, -0.018, -0.5, 0.04, 0.9, 4);
  parts.push(stalk([a, v(a.x - 0.018, 0.012, 0.004), v(-0.052, 0.008, -0.002)], 0.0011), stalk([b, v(b.x - 0.014, 0.012, -0.012), v(-0.052, 0.008, -0.002)], 0.0011));
  return whole(parts);
};

/** An open pine cone: scales in two spirals about a spindle, each thick and pale at its end. */
const cone = (): THREE.BufferGeometry => {
  const parts: THREE.BufferGeometry[] = [], n = 78, long = 0.062;
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n, a = k * 2.39996, wide = Math.sin(Math.PI * Math.min(1, 0.16 + t * 0.8)) ** 0.7, reach = 0.0285 * wide * (1 - 0.25 * t), lift = -0.55 + t * 1.35, big = 0.0088 * (0.45 + 0.6 * wide);
    const scale = skin(6, 8, (s, c) => {
      const b = -c * Math.PI * 2, end = s > 0.9 ? 1 - ((s - 0.9) / 0.1) * 0.94 : 1, w = big * (0.35 + 0.65 * s ** 0.8) * end, h = big * (0.1 + 0.34 * THREE.MathUtils.smoothstep(s, 0.55, 0.9)) * end;
      return [0.003 + s * reach, Math.sin(b) * h + s * s * 0.005, Math.cos(b) * w, s, 4 + c * ROUND];
    });
    parts.push(scale.applyMatrix4(new THREE.Matrix4().compose(v(0, (t - 0.5) * long, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -a, lift, 'YXZ')), v(1, 1, 1))));
  }
  parts.push(lathe(4, 6, 8, (t) => [0.0045 * (1 - t * 0.6), (t - 0.5) * long]));
  // On its side, as it fell.
  return whole(parts).applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.2, 0, Math.PI / 2 - 0.12))).translate(0, 0.023, 0);
};

/** Two dry pods, bent like a horn, swollen over every seed. */
const pod = (): THREE.BufferGeometry => {
  const one = (bend: number, long: number, twist: number, x: number, z: number, turn: number, y: number) => skin(44, 14, (t, c) => {
    const b = -c * Math.PI * 2, along = t - 0.5, arc = along * bend, seed = 0.5 + 0.5 * Math.cos(t * Math.PI * 2 * 7), end = Math.min(1, t * 9, (1 - t) * 7) ** 0.7;
    const half = 0.0085 * end * (0.86 + 0.14 * seed), thick = 0.0036 * end * (0.5 + 0.75 * seed), roll = twist * along, w = Math.cos(b) * half, h = Math.sin(b) * thick;
    const side = w * Math.cos(roll) - h * Math.sin(roll), up = w * Math.sin(roll) + h * Math.cos(roll);
    const px = (Math.sin(arc) / bend) * long, pz = ((1 - Math.cos(arc)) / bend) * long, ox = px - Math.sin(arc) * side, oz = pz + Math.cos(arc) * side;
    return [x + ox * Math.cos(turn) + oz * Math.sin(turn), y + up + 0.018 * along * along, z - ox * Math.sin(turn) + oz * Math.cos(turn), t, 5 + c * ROUND];
  });
  return whole([one(1.7, 0.125, 1.2, 0, -0.008, 0.2, 0.006), one(-1.4, 0.105, -0.9, 0.008, 0.016, -0.35, 0.012)]);
};

/** Three urns of wood on one twig, open at the mouth. */
const gumnut = (): THREE.BufferGeometry => {
  const parts: THREE.BufferGeometry[] = [];
  const one = (x: number, z: number, turn: number, tip: number, k: number, seed: number) => {
    const out = lathe(6, 20, 26, (t) => [t < 0.86 ? 0.0135 * Math.sin(Math.PI * (0.1 + (t / 0.86) * 0.62)) ** 0.75 : 0.0112 + (t - 0.86) * 0.012 - (t > 0.97 ? 0.0012 : 0), t * 0.028], 0.1, seed);
    const inside = lathe(7, 7, 26, (t) => [0.0118 * (1 - t * 0.9), 0.028 - 0.009 * Math.sin(t * Math.PI * 0.5) + 0.003 * t * t], 0.06, seed);
    const m = new THREE.Matrix4().compose(v(x, 0.013 * k, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, turn, -Math.PI / 2 + tip, 'YXZ')), v(k, k, k));
    parts.push(out.applyMatrix4(m), inside.applyMatrix4(m), stalk([v(0, 0.002, 0).applyMatrix4(m), v(-0.012, 0.0005, 0).applyMatrix4(m).lerp(v(-0.03, 0.012, 0), 0.4), v(-0.034, 0.012, 0)], 0.0019));
  };
  one(0, 0.017, -0.55, 0.45, 1, 2); one(0.006, -0.012, 0.35, 0.3, 1.05, 5); one(-0.022, -0.032, 1.25, 0.55, 0.85, 8);
  parts.push(stalk([v(-0.033, 0.012, 0), v(-0.05, 0.011, 0.004), v(-0.072, 0.008, 0.002)], 0.0026));
  return whole(parts);
};

const SHAPES: Record<SeedItem, () => THREE.BufferGeometry> = { [ItemType.ACORN]: acorn, [ItemType.CONE]: cone, [ItemType.POD]: pod, [ItemType.GUMNUT]: gumnut };
const made = new Map<SeedItem, THREE.BufferGeometry>();
export const seedGeometry = (item: SeedItem): THREE.BufferGeometry => {
  let g = made.get(item);
  if (!g) made.set(item, g = SHAPES[item]());
  return g;
};
