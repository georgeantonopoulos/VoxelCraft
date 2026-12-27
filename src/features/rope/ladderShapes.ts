import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createStickGeometry, ITEM_DIMENSIONS } from '@core/items/ItemGeometry';
import { hash01 } from '@core/math/noise';
import { limb } from '@features/making/forageShapes';
import { LADDER, type Rung } from './ladder';

/**
 * The shape of a rope ladder: rungs and cords, one mesh of each however long
 * it is. It is made lying on its side, across along +Y, because that is the way
 * the grain of the wood runs: X is out over the edge, Z is up.
 */
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** Rungs, cords: how thick (m), and how far a rung stands out past its cords. */
const THICK = 0.0185, CORD = 0.0105, PAST = 0.045;

const rungAt = (x: number, z: number, seed: number, long: number = LADDER.wide): THREE.BufferGeometry => {
  const { radiusBottom, height } = ITEM_DIMENSIONS.stick, thick = (THICK * (0.88 + hash01(seed, 1, 5, 0) * 0.3)) / radiusBottom;
  const g = createStickGeometry(true).clone();
  g.scale(thick, (long + PAST * 2 + (hash01(seed, 2, 5, 0) - 0.5) * 0.03) / height, thick);
  g.rotateY(hash01(seed, 3, 5, 0) * Math.PI * 2);
  g.rotateX((hash01(seed, 4, 5, 0) - 0.5) * 0.07);
  return g.translate(x, (hash01(seed, 5, 5, 0) - 0.5) * 0.02, z);
};
/** A cord tied round a rung. */
const knot = (x: number, y: number, z: number): THREE.BufferGeometry => limb(Array.from({ length: 13 }, (_, i) => {
  const a = (i / 6) * Math.PI * 2;
  return v(x + Math.cos(a) * (THICK + CORD * 0.7), y + (i / 12 - 0.5) * CORD * 3.4, z + Math.sin(a) * (THICK + CORD * 0.7));
}), () => CORD * 0.8, 12, 4, 0, 0.2);
const cord = (points: THREE.Vector3[], long: number): THREE.BufferGeometry => limb(points, () => CORD, Math.max(4, Math.round(long * 10)), 5, 0, long);

export interface LadderShape { wood: THREE.BufferGeometry; cord: THREE.BufferGeometry }

/** As it hangs. Heights are measured from `foot`. */
export const hangingShape = (line: readonly Rung[], foot: number): LadderShape => {
  const wood: THREE.BufferGeometry[] = [], cords: THREE.BufferGeometry[] = [], side = LADDER.wide / 2;
  let long = 0, next = LADDER.rung * 0.9, n = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], step = Math.hypot(b.out - a.out, b.y - a.y);
    for (; next <= long + step; next += LADDER.rung) {
      const t = (next - long) / step, x = a.out + (b.out - a.out) * t, z = a.y + (b.y - a.y) * t - foot;
      wood.push(rungAt(x, z, ++n));
      cords.push(knot(x, side, z), knot(x, -side, z));
    }
    long += step;
  }
  // Fewer points than the line has: a cord bends, it has no corners.
  const kept = line.filter((_, i) => i % 3 === 0 || i === line.length - 1);
  for (const s of [side, -side]) cords.push(cord(kept.map((p) => v(p.out, s, p.y - foot)), long));
  return { wood: mergeGeometries(wood)!, cord: mergeGeometries(cords)! };
};

/** Rolled up to carry. */
export const rolledShape = (): LadderShape => {
  const wood: THREE.BufferGeometry[] = [], cords: THREE.BufferGeometry[] = [], long = 0.24, side = 0.085;
  const spiral = (a: number) => 0.016 + a * 0.0058;
  const turns = Math.PI * 2 * 2.35, line: THREE.Vector2[] = [];
  for (let a = 0; a <= turns; a += 0.35) line.push(new THREE.Vector2(Math.cos(a) * spiral(a), Math.sin(a) * spiral(a)));
  for (let a = 0.2, n = 0; a < turns; a += 0.031 / spiral(a), n++) wood.push(rungAt(Math.cos(a) * spiral(a), Math.sin(a) * spiral(a), 90 + n, long));
  const out = (p: THREE.Vector2, by: number) => p.clone().multiplyScalar(1 + by / Math.max(0.01, p.length()));
  for (const s of [side, -side]) cords.push(cord(line.map((p) => { const q = out(p, 0.016); return v(q.x, s, q.y); }), 1.2));
  // The last turn is tied shut.
  const wide = (a: number) => spiral(turns - ((((turns - a) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2))) + THICK + CORD * 1.2;
  cords.push(limb(Array.from({ length: 25 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return v(Math.cos(a) * wide(a), (i / 24 - 0.5) * 0.03, Math.sin(a) * wide(a)); }), () => CORD, 60, 6, 0, 1.2));
  return { wood: mergeGeometries(wood)!, cord: mergeGeometries(cords)! };
};
