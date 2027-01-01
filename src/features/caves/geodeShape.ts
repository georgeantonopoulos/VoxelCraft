import * as THREE from 'three';
import { fbm3, hash3 } from '@core/math/shapeNoise';

/**
 * A geode of radius 1, made as its two halves: a knobbly rind like a cauliflower,
 * the broken rim with its pale bands, and the hollow set all over with crystals
 * that point to the middle. Closed, the halves fit together along x = 0; which of
 * the two is `side`. Nothing is swapped when it opens: the halves only turn.
 */

type V3 = [number, number, number];
/** Points spread evenly over a ball, none quite where it should be. */
const spread = (n: number, seed: number, stray: number): V3[] => Array.from({ length: n }, (_, i) => {
  const y = 1 - (2 * i + 1) / n, r = Math.sqrt(1 - y * y), a = i * 2.39996 + (hash3(i, 1, 0, seed) - 0.5) * stray, up = y + (hash3(i, 2, 0, seed) - 0.5) * stray * 0.3;
  const v = new THREE.Vector3(Math.cos(a) * r, up, Math.sin(a) * r).normalize();
  return [v.x, v.y, v.z];
});
const KNOBS = spread(110, 5, 1.0), GRAINS = spread(520, 9, 0.9);
const nearest = (all: V3[], x: number, y: number, z: number): number => { let d = 9; for (const k of all) d = Math.min(d, (k[0] - x) ** 2 + (k[1] - y) ** 2 + (k[2] - z) ** 2); return Math.sqrt(d); };
/** How far out the rind is that way. */
export const rindAt = (x: number, y: number, z: number): number => {
  const knob = Math.sqrt(Math.max(0, 1 - (nearest(KNOBS, x, y, z) / 0.27) ** 2)), grain = Math.sqrt(Math.max(0, 1 - (nearest(GRAINS, x, y, z) / 0.125) ** 2));
  return 0.85 + 0.115 * knob + 0.03 * grain + 0.12 * (fbm3(x * 1.3 + 5, y * 1.3, z * 1.3, 11, 3) - 0.5);
};
/** Its hollow. */
const hollowAt = (x: number, y: number, z: number): number => 0.72 + 0.16 * (fbm3(x * 2.1, y * 2.1 + 3, z * 2.1, 21, 3) - 0.5);

const ROUND = 108, OUTER = 40, RIM = 7, INNER = 12, CRYSTALS = 300;

/** Attributes: `aPart` x what it is (0 rind, 1 broken rim, 2 floor of the hollow, 3 crystal), y how far along (rim: from the rind inwards; crystal: from its foot to its tip), z its own number. */
export const geodeHalf = (side: 1 | -1): THREE.BufferGeometry => {
  const pos: number[] = [], part: number[] = [], index: number[] = [];
  const add = (x: number, y: number, z: number, a: number, b: number, c: number): number => { pos.push(x, y, z); part.push(a, b, c); return pos.length / 3 - 1; };
  const dir = (tilt: number, a: number): V3 => [side * Math.cos(tilt), Math.sin(tilt) * Math.cos(a), Math.sin(tilt) * Math.sin(a)];
  /** The break is not flat; what stands out of one half is missing in the other. */
  const uneven = (y: number, z: number): number => 0.05 * (fbm3(y * 3.1, z * 3.1, 2, 31, 3) - 0.5) + 0.014 * (hash3(Math.round(y * 40), Math.round(z * 40), 0, 7) - 0.5);
  /** Rows of rings, joined by faces that look out of the stone. */
  const skin = (rows: number, at: (row: number, a: number) => number, inwards: boolean): void => {
    const rings: number[][] = [];
    for (let j = 0; j <= rows; j++) rings.push(Array.from({ length: ROUND }, (_, i) => at(j, (i / ROUND) * Math.PI * 2)));
    for (let j = 0; j < rows; j++) for (let i = 0; i < ROUND; i++) {
      const a = rings[j][i], b = rings[j][(i + 1) % ROUND], c = rings[j + 1][i], d = rings[j + 1][(i + 1) % ROUND];
      if ((side > 0) !== inwards) index.push(a, c, b, b, c, d); else index.push(a, b, c, b, d, c);
    }
  };
  skin(OUTER, (j, a) => {
    const [x, y, z] = dir(Math.max(1e-3, (j / OUTER) * Math.PI / 2), a), r = rindAt(x, y, z), edge = Math.max(0, j / OUTER - 0.92) / 0.08;
    return add(x * r + uneven(y * r, z * r) * edge, y * r, z * r, 0, 0, 0);
  }, false);
  skin(RIM, (j, a) => {
    const [, y, z] = dir(Math.PI / 2, a), t = j / RIM, r = THREE.MathUtils.lerp(rindAt(0, y, z), hollowAt(0, y, z), t);
    return add(uneven(y * r, z * r), y * r, z * r, 1, t, 0);
  }, false);
  skin(INNER, (j, a) => {
    const [x, y, z] = dir(Math.max(1e-3, (1 - j / INNER) * Math.PI / 2), a), r = hollowAt(x, y, z), edge = Math.max(0, 1 - j);
    return add(x * r + uneven(y * r, z * r) * edge, y * r, z * r, 2, 0, 0);
  }, false);
  const smooth = new THREE.BufferGeometry();
  smooth.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  smooth.setIndex(index);
  smooth.computeVertexNormals();
  const normal = Array.from(smooth.attributes.normal.array as Float32Array);
  smooth.dispose();

  // The crystals: six sides and a point that is never quite in the middle, each face flat.
  const X = new THREE.Vector3(), U = new THREE.Vector3(), W = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), N = new THREE.Vector3();
  const face = (p: { v: THREE.Vector3; t: number }[], id: number): void => {
    N.crossVectors(A.subVectors(p[1].v, p[0].v), B.subVectors(p[2].v, p[0].v)).normalize();
    const first = pos.length / 3;
    for (const { v, t } of p) { add(v.x, v.y, v.z, 3, t, id); normal.push(N.x, N.y, N.z); }
    for (let i = 1; i + 1 < p.length; i++) index.push(first, first + i, first + i + 1);
  };
  spread(CRYSTALS * 2, 41, 1.1).forEach(([x, y, z], i) => {
    if (x * side < 0.035) return;
    const r = hollowAt(x, y, z), id = hash3(i, 5, side, 3), big = hash3(i, 6, side, 3) ** 3, foot = new THREE.Vector3(x, y, z).multiplyScalar(r + 0.02);
    X.set(-x + (hash3(i, 7, 0, 3) - 0.5) * 0.75, -y + (hash3(i, 8, 0, 3) - 0.5) * 0.75, -z + (hash3(i, 9, 0, 3) - 0.5) * 0.75).normalize();
    let long = 0.13 + 0.29 * big + 0.05 * id;
    // None reaches over the break, or it would stick into the other half.
    const over = (foot.x + X.x * long) * side;
    if (over < 0.02) long *= Math.max(0.45, (foot.x * side - 0.02) / Math.max(0.02, foot.x * side - over));
    const wide = Math.min(0.036 + 0.062 * big + 0.012 * id, long * 0.42);
    U.set(0.3, 0.9, 0.2).cross(X).normalize(); W.crossVectors(X, U);
    const ring = (h: number, w: number): THREE.Vector3[] => Array.from({ length: 6 }, (_, k) => {
      const a = (k / 6) * Math.PI * 2 + id * 3, q = w * (k % 2 ? 1 : 0.86);
      return foot.clone().addScaledVector(X, h).addScaledVector(U, Math.cos(a) * q).addScaledVector(W, Math.sin(a) * q);
    });
    const low = ring(0, wide * 0.94), high = ring(long * 0.52, wide), tip = foot.clone().addScaledVector(X, long).addScaledVector(U, wide * (hash3(i, 10, 0, 3) - 0.5) * 0.6);
    for (let k = 0; k < 6; k++) {
      const n = (k + 1) % 6;
      face([{ v: low[k], t: 0 }, { v: low[n], t: 0 }, { v: high[n], t: 0.52 }, { v: high[k], t: 0.52 }], id);
      face([{ v: high[k], t: 0.52 }, { v: high[n], t: 0.52 }, { v: tip, t: 1 }], id);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 3));
  g.setIndex(index);
  return g;
};

/** One loose crystal, or a little cluster of three on their root (for the pouch and the sun-catcher). Length about 1, point up. */
export const crystalShape = (points: readonly { at: V3; lean: V3; long: number; wide: number }[] = [{ at: [0, 0, 0], lean: [0, 1, 0], long: 1, wide: 0.2 }]): THREE.BufferGeometry => {
  const pos: number[] = [], part: number[] = [];
  points.forEach(({ at, lean, long, wide }, n) => {
    const axis = new THREE.Vector3(...lean).normalize(), u = new THREE.Vector3(0.2, 0.1, 1).cross(axis).normalize(), w = new THREE.Vector3().crossVectors(axis, u), foot = new THREE.Vector3(...at);
    const ring = (h: number, r: number) => Array.from({ length: 6 }, (_, k) => foot.clone().addScaledVector(axis, h * long).addScaledVector(u, Math.cos(k / 3 * Math.PI + n) * r * (k % 2 ? 1 : 0.85)).addScaledVector(w, Math.sin(k / 3 * Math.PI + n) * r * (k % 2 ? 1 : 0.85)));
    const end = foot.clone().addScaledVector(axis, 0.02 * long), low = ring(0.1, wide * 0.86), high = ring(0.68, wide), tip = foot.clone().addScaledVector(axis, long).addScaledVector(u, wide * 0.2);
    const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, ta: number, tb: number, tc: number): void => { for (const [v, t] of [[a, ta], [b, tb], [c, tc]] as const) { pos.push(v.x, v.y, v.z); part.push(3, t, (n * 0.37 + 0.2) % 1); } };
    for (let k = 0; k < 6; k++) {
      const m = (k + 1) % 6;
      tri(low[k], low[m], high[m], 0.1, 0.1, 0.68); tri(low[k], high[m], high[k], 0.1, 0.68, 0.68);
      tri(high[k], high[m], tip, 0.68, 0.68, 1);
      tri(low[m], low[k], end, 0.1, 0.1, 0);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 3));
  g.computeVertexNormals();
  return g;
};
