import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm3 } from '@core/math/shapeNoise';

/** The shapes of what is eaten, in metres. `uv` tells FORAGE_SHADER where on the thing a point is. */

/** A skin of rows, each a closed ring or an open line of `across` + 1 points. */
export const skin = (rows: number, across: number, at: (r: number, c: number) => readonly [number, number, number, number, number]): THREE.BufferGeometry => {
  const place: number[] = [], uv: number[] = [], index: number[] = [], w = across + 1;
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= across; c++) { const [x, y, z, u, v] = at(r / rows, c / across); place.push(x, y, z); uv.push(u, v); }
  for (let r = 0; r < rows; r++) for (let c = 0; c < across; c++) { const a = r * w + c, d = a + w; index.push(a, d, a + 1, a + 1, d, d + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
};
const { smoothstep, lerp } = THREE.MathUtils;

/** A penny bun, standing: a stout foot, a cap like a loaf. `uv.y` 0 the cap, 1 under it, 2 the foot. */
export const mushroomShape = (): THREE.BufferGeometry => {
  const round = 30, turn = (r: number, y: number, c: number, u: number, v: number, lump: number) => {
    const a = -c * Math.PI * 2, n = 1 + (fbm3(Math.cos(a) * 1.3 + 4, y * 14, Math.sin(a) * 1.3, 3, 2) - 0.5) * lump;
    return [Math.cos(a) * r * n, y + (fbm3(Math.cos(a) * r * 40, 2, Math.sin(a) * r * 40, 7, 2) - 0.5) * 0.004 * lump * 5, Math.sin(a) * r * n, u, v] as const;
  };
  const cap = skin(12, round, (t, c) => { const a = t * Math.PI * 0.56; return turn(Math.sin(a) * 0.052, 0.068 + Math.cos(a) * 0.034, c, t, 0, 0.16); });
  const rim = skin(5, round, (t, c) => turn(lerp(Math.sin(Math.PI * 0.56) * 0.052, 0.014, t), 0.0616 - 0.006 * Math.sin(t * Math.PI), c, t, 1, 0.16));
  const foot = skin(10, 20, (t, c) => turn(lerp(0.0145, 0.024, smoothstep(t, 0.1, 0.85)) * (1 - 0.35 * smoothstep(t, 0.88, 1)), lerp(0.064, -0.012, t), c, t, 2, 0.22));
  return mergeGeometries([cap, rim, foot])!;
};

/** A handful of blackberries on one of their own leaves. `uv.y` 0 fruit (`uv.x` how ripe), 1 leaf (`uv.x` from its rib). */
export const berriesShape = (): THREE.BufferGeometry => {
  const parts: THREE.BufferGeometry[] = [], at: [number, number, number][] = [[0, 0, 0], [0.027, 0.001, 0.008], [-0.022, 0.001, 0.017], [-0.018, 0, -0.018], [0.013, 0.001, -0.025], [0.007, 0.002, 0.031], [-0.043, 0, -0.002], [0.037, 0, -0.019], [0.006, 0.02, 0.008], [-0.013, 0.02, -0.003], [0.021, 0.019, -0.009]];
  at.forEach(([x, y, z], i) => {
    const lie = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(1.2 + i * 1.7, i * 2.3, i)), beads = 26;
    for (let k = 0; k < beads; k++) {
      const up = 1 - ((k + 0.5) / beads) * 2, a = k * 2.39996, out = Math.sqrt(1 - up * up);
      const bead = new THREE.SphereGeometry(0.0046, 8, 6).translate(Math.cos(a) * out * 0.0088, up * 0.0115, Math.sin(a) * out * 0.0088).applyMatrix4(lie).translate(x, y + 0.012, z);
      (bead.attributes.uv as THREE.BufferAttribute).array.fill(0);
      for (let v = 0; v < bead.attributes.uv.count; v++) bead.attributes.uv.setX(v, i === 7 ? 0.35 : i === 3 && k % 5 === 0 ? 0.55 : 1);
      parts.push(bead);
    }
  });
  parts.push(skin(14, 10, (t, c) => {
    const u = c * 2 - 1, half = 0.05 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.88)) ** 0.75 * (Math.round(t * 14) % 2 ? 0.93 : 1);
    return [(t - 0.5) * 0.15, 0.001 + 0.022 * Math.abs(u) ** 1.6 + 0.02 * (t - 0.5) ** 2 * 4, -u * half, Math.abs(u), 1];
  }));
  return mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
};

const FISH = 0.3;
/** A trout along X, its head at +X. `uv.y` 0 the body (`uv.x` from the nose to the tail), 1 its fins, 2 an eye. */
export const fishShape = (): THREE.BufferGeometry => {
  const high = (t: number) => 0.034 * Math.sin(Math.PI * Math.min(1, 0.06 + t * 0.94) ** 0.72) ** 0.8 * (1 - 0.35 * smoothstep(t, 0.55, 0.95)) + 0.0085 * smoothstep(t, 0.7, 0.95) + 0.002;
  const body = skin(34, 22, (t, c) => { const a = -c * Math.PI * 2, h = high(t); return [(0.5 - t * 0.86) * FISH, Math.sin(a) * h - 0.002 * Math.sin(t * Math.PI), Math.cos(a) * h * 0.55 * (1 - 0.72 * smoothstep(t, 0.6, 1)), t, 0]; });
  /** A flat fin between two lines. */
  const fin = (foot: (s: number) => [number, number, number], edge: (s: number) => [number, number, number]) => skin(1 * 4, 8, (r, s) => { const p = foot(s), q = edge(s); return [lerp(p[0], q[0], r), lerp(p[1], q[1], r), lerp(p[2], q[2], r), r, 1]; });
  const X = (t: number) => (0.5 - t * 0.86) * FISH;
  const parts = [body,
    fin((s) => [X(0.985), (s - 0.5) * 0.017, 0], (s) => [X(1.1) - 0.012 * Math.abs(s - 0.5) * 2, (s - 0.5) * 0.074, 0]),
    fin((s) => [X(0.42 + s * 0.13), high(0.42 + s * 0.13) - 0.003, 0], (s) => [X(0.47 + s * 0.13), high(0.45) + 0.026 * (1 - s * 0.75), 0]),
    fin((s) => [X(0.8 + s * 0.03), high(0.8) - 0.003, 0], (s) => [X(0.83 + s * 0.03), high(0.8) + 0.009, 0]),
    fin((s) => [X(0.7 + s * 0.08), -high(0.7 + s * 0.08) + 0.003, 0], (s) => [X(0.75 + s * 0.07), -high(0.74) - 0.02 * (1 - s * 0.7), 0]),
    ...[-1, 1].flatMap((d) => [
      fin((s) => [X(0.2 + s * 0.035), -0.013 - s * 0.004, d * 0.0145], (s) => [X(0.31 + s * 0.02), -0.022 - s * 0.012, d * 0.026]),
      fin((s) => [X(0.5 + s * 0.04), -0.028, d * 0.007], (s) => [X(0.57 + s * 0.03), -0.041, d * 0.013]),
    ]),
  ];
  for (const d of [-1, 1]) { const eye = new THREE.SphereGeometry(0.0048, 12, 8).scale(1, 1, 0.5).translate(X(0.085), 0.006, d * 0.0128); for (let i = 0; i < eye.attributes.uv.count; i++) eye.attributes.uv.setY(i, 2); parts.push(eye); }
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!;
};
