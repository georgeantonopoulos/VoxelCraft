import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm3, hash3 } from '@core/math/shapeNoise';

/**
 * A low outcrop of weathered rock, split along its middle (a gryke in a limestone
 * pavement): blocks in two rows, set apart by narrow joints, and between the rows
 * a ragged slot that closes at both ends. Metres; the slot runs along Z, the
 * grass is at y = 0, the blocks go `foot` further down.
 */
export const CRACK = { shapes: 3, half: 1.05, foot: 0.45 } as const;
export interface CrackShape { geometry: THREE.BufferGeometry; /** Corners of every block, for the physics. */ blocks: Float32Array[] }

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const ease = (a: number, b: number, x: number): number => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

/** Middle of the slot, and half its width, at a place along it. */
export const slotAt = (shape: number, z: number): { x: number; half: number } => {
  const s = 5.3 + shape * 7.7, end = Math.min(1, Math.abs(z) / CRACK.half);
  return { x: (fbm3(z * 1.6, 1, 2, s, 3) - 0.5) * 0.34, half: 0.01 + (0.045 + 0.04 * fbm3(z * 3.1, 4, 1, s, 2)) * (1 - end ** 3) };
};

const make = (shape: number): CrackShape => {
  const s = 5.3 + shape * 7.7, roll = (n: number, k: number) => hash3(n + 1, k, shape + 3, 4.1);
  const parts: THREE.BufferGeometry[] = [], blocks: Float32Array[] = [];
  for (const side of [-1, 1]) {
    const joints = [-CRACK.half, -0.36 + (roll(side, 1) - 0.5) * 0.3, 0.36 + (roll(side, 2) - 0.5) * 0.3, CRACK.half];
    for (let b = 0; b < 3; b++) {
      const n = (side + 1) * 5 + b, top = lerp(0.27, 0.46, roll(n, 3)), reach = lerp(0.46, 0.80, roll(n, 4)) * (b === 1 ? 1.1 : 0.85);
      const skew = (roll(n, 5) - 0.5) * 0.3, gap = lerp(0.012, 0.03, roll(n, 6)), leanX = (roll(n, 7) - 0.5) * 0.16, leanZ = (roll(n, 8) - 0.5) * 0.14;
      const box = new THREE.BoxGeometry(2, 2, 2, 13, 9, 15);
      box.deleteAttribute('uv'); box.deleteAttribute('normal');
      const g = mergeVertices(box), pos = g.attributes.position as THREE.BufferAttribute, deep = new Float32Array(pos.count);
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const inner = x < -0.999, joint = Math.abs(z) > 0.999 && (z > 0 ? b < 2 : b > 0);
        // Corners worn round.
        const p = 6.5, k = Math.pow(Math.abs(x) ** p + Math.abs(y) ** p + Math.abs(z) ** p, -1 / p) * Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
        x *= k; y *= k; z *= k;
        const t = (y + 1) / 2, u = (x + 1) / 2;
        let Z = lerp(joints[b] + gap, joints[b + 1] - gap, (z + 1) / 2) + skew * u * (1 - 0.5 * Math.abs(z));
        const slot = slotAt(shape, Math.min(CRACK.half, Math.max(-CRACK.half, Z)));
        // The lip has been washed wider than the depth.
        let X = side * lerp(slot.half + 0.05 * t ** 4, reach * (1 - 0.18 * z * z), u) + slot.x * (1 - u * 0.5);
        let Y = lerp(-CRACK.foot, top, t);
        // Beds: ledges round the sides.
        const bed = Math.floor(Y * 11 + fbm3(X * 1.5, 3, Z * 1.5, s, 2) * 2), ledge = (hash3(bed, n, 2, s) - 0.5) * 0.018 * Math.min(1, u * 4);
        const wear = fbm3(X * 5, Y * 7, Z * 5, s + n, 4) - 0.5, broad = fbm3(X * 1.9, Y, Z * 1.9, s + n * 2, 2) - 0.5;
        X += side * (ledge + wear * 0.09 * (u > 0.5 ? 1 : 0.35));
        Z += Math.sign(z) * Math.abs(z) ** 6 * (ledge * 0.5 + wear * 0.05);
        // Its back is never level: tilted, hollowed by rain, a little pitted.
        Y += t ** 3 * (x * leanX + z * leanZ + broad * 0.16 + wear * 0.07);
        pos.setXYZ(i, X, Y, Z);
        // How little daylight gets down there.
        deep[i] = inner ? ease(0, 0.34, top - Y) : joint ? ease(0.02, 0.42, top - Y) * 0.8 : 0;
      }
      // One row is the other's mirror image: turned right side out again.
      if (side < 0) { const at = g.index!; for (let i = 0; i < at.count; i += 3) { const a = at.getX(i); at.setX(i, at.getX(i + 1)); at.setX(i + 1, a); } }
      g.computeVertexNormals();
      g.setAttribute('aDeep', new THREE.BufferAttribute(deep, 1));
      blocks.push(Float32Array.from(pos.array));
      parts.push(g);
    }
  }
  // The bottom of the slot: over the ground and its grass, reaching under the blocks on both sides.
  const rows = 24, pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const z = lerp(-0.94, 0.94, j / rows) * CRACK.half, { x, half } = slotAt(shape, z);
    for (const d of [-1, 1]) pos.push(x + d * (half + 0.14), 0.17, z);
    if (j < rows) { const a = j * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const floor = new THREE.BufferGeometry();
  floor.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  floor.setIndex(idx);
  floor.computeVertexNormals();
  floor.setAttribute('aDeep', new THREE.BufferAttribute(new Float32Array(pos.length / 3).fill(1), 1));
  const geometry = mergeGeometries([...parts, floor]);
  geometry.computeBoundingSphere();
  return { geometry, blocks };
};

const made: CrackShape[] = [];
/** Corners in the world (x, y, z) of every block that is solid now, for whoever asks what stands in the way. */
export const standingBlocks: { all: Float32Array[] } = { all: [] };
export const crackShape = (shape: number): CrackShape => (made[shape] ??= make(shape));
