import * as THREE from 'three';
import { CHUNK_SIZE_XZ } from '@/constants';

/** Helpers for what chunks hand to the crowds (`crowd.ts`): places in the world and balls round things. */

/** The corner of a chunk in the world, from its key. */
export const chunkCorner = (key: string): readonly [number, number, number] => {
  const [cx, cz] = key.split(',').map(Number);
  return [cx * CHUNK_SIZE_XZ, 0, cz * CHUNK_SIZE_XZ];
};

/** The same places (16 numbers each), moved by the chunk's corner. */
export const placedAt = (matrices: Float32Array, [x, y, z]: readonly [number, number, number]): Float32Array => {
  const rows = matrices.slice();
  for (let i = 0; i < rows.length; i += 16) { rows[i + 12] += x; rows[i + 13] += y; rows[i + 14] += z; }
  return rows;
};

/** Leaves swing in the wind and bend round the player. */
const SWING = 0.8;

/** A ball round all of these shapes, in their own frame. */
export const reachOf = (...shapes: THREE.BufferGeometry[]): THREE.Sphere => {
  const box = new THREE.Box3();
  for (const g of shapes) {
    if (!g.getAttribute('position')) continue;
    if (!g.boundingBox) g.computeBoundingBox();
    box.union(g.boundingBox!);
  }
  const ball = box.getBoundingSphere(new THREE.Sphere());
  ball.radius += SWING;
  return ball;
};

const place = new THREE.Matrix4(), ball = new THREE.Sphere();
/** The ball `reach` round the thing whose place begins at `rows[from]`. */
export const ballOf = (rows: Float32Array, from: number, reach: THREE.Sphere, out: Float32Array, o: number): void => {
  ball.copy(reach).applyMatrix4(place.fromArray(rows, from));
  out[o] = ball.center.x; out[o + 1] = ball.center.y; out[o + 2] = ball.center.z; out[o + 3] = ball.radius;
};
