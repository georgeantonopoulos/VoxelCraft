import * as THREE from 'three';
import { packAttributes } from '@core/render/packAttributes';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { TreeGeometryFactory } from '@features/flora/logic/TreeGeometryFactory';
import { felledCut } from './felledStump';

/**
 * A felled tree is the standing one cut along the very line its stump ends at,
 * so the two fit together: the roots stay behind, and the trunk shows its rings.
 * All in tree units, standing upright, like the geometry it is cut from.
 */

/** A straight piece of trunk or limb: base, direction, and size (metres). */
export interface WoodPiece { position: THREE.Vector3; quaternion: THREE.Quaternion; length: number; radius: number }

export interface FelledTrunk {
  wood: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
  /** Ring face at the foot; none for a cactus, which breaks off at the ground. */
  face: THREE.BufferGeometry | null;
  pieces: WoodPiece[];
  /** Where it parts from the stump: height above ground and radius there. */
  cut: { height: number; radius: number };
}

const cache = new Map<string, FelledTrunk>();
/** Colliders keep this much clear of the stump, or the two would push each other away. */
const CLEAR = 0.12;

/**
 * Keeps the part of a mesh above `topAt(angle)` around the trunk, cutting triangles where they cross it.
 * `edge` collects the line it was cut along: pairs of points, six numbers a pair.
 */
export const cutAbove = (source: THREE.BufferGeometry, topAt: (angle: number) => number, edge?: number[]): THREE.BufferGeometry => {
  const names = Object.keys(source.attributes);
  const from = names.map((n) => source.getAttribute(n));
  const pos = source.getAttribute('position');
  const depth = source.getAttribute('aBranchDepth') as THREE.BufferAttribute | undefined;
  const out: number[][] = names.map(() => []);
  const index: number[] = [];
  const kept = new Int32Array(pos.count).fill(-1);
  const above = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    // Trunk and roots only: a limb that hangs lower than the cut stays on the tree.
    above[i] = !depth || depth.getX(i) < 0.01 ? pos.getY(i) - topAt(Math.atan2(z, x)) : 1;
  }
  let count = 0;
  const keep = (i: number): number => {
    if (kept[i] < 0) {
      from.forEach((a, n) => { for (let k = 0; k < a.itemSize; k++) out[n].push(a.getComponent(i, k)); });
      kept[i] = count++;
    }
    return kept[i];
  };
  const between = (i: number, j: number): number => {
    const t = above[i] / (above[i] - above[j]);
    from.forEach((a, n) => { for (let k = 0; k < a.itemSize; k++) out[n].push(THREE.MathUtils.lerp(a.getComponent(i, k), a.getComponent(j, k), t)); });
    return count++;
  };
  const idx = source.getIndex()!;
  for (let t = 0; t < idx.count; t += 3) {
    const tri = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
    const ring: number[] = [], ends: number[] = [];
    for (let k = 0; k < 3; k++) {
      const a = tri[k], b = tri[(k + 1) % 3];
      if (above[a] > 0) ring.push(keep(a));
      if ((above[a] > 0) !== (above[b] > 0)) { const n = between(a, b); ring.push(n); if (above[a] > 0) ends.unshift(n); else ends.push(n); }
    }
    if (edge && ends.length === 2) { const at = out[names.indexOf('position')]; for (const n of ends) edge.push(at[n * 3], at[n * 3 + 1], at[n * 3 + 2]); }
    for (let k = 2; k < ring.length; k++) index.push(ring[0], ring[k - 1], ring[k]);
  }
  const cut = new THREE.BufferGeometry();
  names.forEach((n, i) => cut.setAttribute(n, new THREE.Float32BufferAttribute(out[i], from[i].itemSize)));
  cut.setIndex(new THREE.BufferAttribute(new Uint32Array(index), 1));
  return cut;
};

/**
 * The wood shown where it was cut, seen from below: a fan over the very edge the
 * bark ends at. (A face of its own making left gaps to look through: a grown
 * trunk is not as round as its formula.)
 */
export const cutFace = (edge: readonly number[], height: number): THREE.BufferGeometry => {
  const pos = [0, height, 0], uv = [0.5, 0.5], index: number[] = [];
  let rim = 0;
  for (let i = 0; i < edge.length; i += 3) rim = Math.max(rim, Math.hypot(edge[i], edge[i + 2]));
  for (let i = 0; i < edge.length; i += 3) {
    pos.push(edge[i], edge[i + 1], edge[i + 2]);
    uv.push(0.5 + (edge[i] / rim) * 0.5, 0.5 + (edge[i + 2] / rim) * 0.5);
  }
  for (let p = 1; p < pos.length / 3; p += 2) index.push(0, p + 1, p);
  const face = new THREE.BufferGeometry();
  face.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  face.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, k) => (k % 3 === 1 ? -1 : 0)), 3));
  face.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  face.setIndex(index);
  return face;
};

export const getFelledTrunk = (type: TreeType, variant: number): FelledTrunk => {
  const key = `${type}:${variant}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const { wood, leaves, collisionData } = TreeGeometryFactory.getTreeGeometry(type, variant);
  const stands = type !== TreeType.CACTUS; // a cactus leaves no stump
  const { height, radius, topAt } = felledCut(type);
  const cut = stands ? { height, radius } : { height: 0, radius };

  const pieces: WoodPiece[] = [];
  for (const p of collisionData as { position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 }[]) {
    const position = p.position.clone();
    const along = new THREE.Vector3(0, 1, 0).applyQuaternion(p.quaternion);
    let length = p.scale.y;
    const low = cut.height + CLEAR - position.y;
    if (low > 0 && along.y > 0.3) { position.addScaledVector(along, low / along.y); length -= low / along.y; }
    if (length > 0.3) pieces.push({ position, quaternion: p.quaternion, length, radius: 0.225 * p.scale.x });
  }

  const edge: number[] = [];
  const felled = { wood: stands ? packAttributes(cutAbove(wood, topAt, edge)) : wood, leaves, face: stands ? cutFace(edge, height) : null, pieces, cut };
  cache.set(key, felled);
  return felled;
};
