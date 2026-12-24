import * as THREE from 'three';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { speciesFoot } from './treeGrowth';
import { footBottom, footRadius, type TrunkFootSpec } from './trunkFoot';

/**
 * The stump a felled tree leaves: the foot of its trunk (the same surface as
 * the standing tree, in the tree's local units so the tree's instance scale
 * fits it) cut off just above the roots by a slightly slanted axe cut. The bark
 * carries the tree's bark attributes, so it wears that species' bark; the cut
 * face is a separate geometry for the growth-ring texture.
 */

const COLS = 36;
const ROWS = 12;
const TAU = Math.PI * 2;
const SLANT = 0.07; // rise across the cut, from the notch side to the hinge
const BARK_TILE = 0.9;

/** Cut height above ground (tree units): just over the roots. */
const cutHeight = (foot: TrunkFootSpec): number => 0.5 + foot.buttress * 0.35;

/** The line the axe takes: a slightly slanted, uneven cut around the trunk (`angle` about its axis). */
export const felledCut = (type: TreeType) => {
  const foot = speciesFoot(type), height = cutHeight(foot);
  return { height, radius: footRadius(foot, 0, height), topAt: (a: number) => height + SLANT * Math.cos(a) + 0.015 * Math.sin(a * 9) };
};

export interface FelledStumpGeometry { bark: THREE.BufferGeometry; cut: THREE.BufferGeometry }

const cache = new Map<number, FelledStumpGeometry>();

export const getFelledStumpGeometry = (type: TreeType): FelledStumpGeometry => {
  const hit = cache.get(type);
  if (hit) return hit;
  const foot = speciesFoot(type);
  const cutAt = cutHeight(foot);
  const radiusAt = (a: number, h: number) => footRadius(foot, a, h) * (1 + 0.045 * Math.sin(a * 7 + h * 0.9));
  const { topAt } = felledCut(type);

  const bark = new THREE.BufferGeometry();
  {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const ring = COLS + 1;
    const circ = Math.max(1, Math.round((TAU * foot.radius) / BARK_TILE));
    for (let j = 0; j <= ROWS; j++) {
      for (let i = 0; i <= COLS; i++) {
        const a = ((i % COLS) / COLS) * TAU;
        const h = j === 0 ? footBottom(foot) : topAt(a) * Math.pow((j - 1) / (ROWS - 1), 1.7);
        const r = radiusAt(a, h);
        pos.push(Math.cos(a) * r, h, Math.sin(a) * r);
        uv.push((i / COLS) * circ, 0);
      }
    }
    // Bark runs along the surface, down from the cut.
    for (let j = ROWS - 1; j >= 0; j--) {
      for (let i = 0; i <= COLS; i++) {
        const p = (j * ring + i) * 3, q = p + ring * 3;
        const ds = Math.hypot(pos[p] - pos[q], pos[p + 1] - pos[q + 1], pos[p + 2] - pos[q + 2]);
        uv[(j * ring + i) * 2 + 1] = uv[((j + 1) * ring + i) * 2 + 1] - (ds * circ) / (TAU * foot.radius);
      }
    }
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++) {
        const a = j * ring + i, b = a + 1, c = a + ring, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const n = pos.length / 3;
    bark.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    bark.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    bark.setIndex(idx);
    bark.computeVertexNormals();
    // The first and last column are the same line: give them one normal.
    const nrm = bark.getAttribute('normal') as THREE.BufferAttribute;
    const va = new THREE.Vector3(), vb = new THREE.Vector3();
    for (let j = 0; j <= ROWS; j++) {
      const first = j * ring, last = first + COLS;
      va.fromBufferAttribute(nrm, first).add(vb.fromBufferAttribute(nrm, last)).normalize();
      nrm.setXYZ(first, va.x, va.y, va.z);
      nrm.setXYZ(last, va.x, va.y, va.z);
    }
    const axis = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) axis[i * 3 + 1] = 1;
    bark.setAttribute('aBranchDepth', new THREE.Float32BufferAttribute(new Float32Array(n), 1));
    bark.setAttribute('aBranchAxis', new THREE.Float32BufferAttribute(axis, 3));
    bark.setAttribute('aBranchOrigin', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
  }

  // The cut face: a fan over the top ring, UVs planar for the growth rings.
  const pos: number[] = [0, cutAt, 0], uv: number[] = [0.5, 0.5], idx: number[] = [];
  const rim = radiusAt(0, cutAt);
  for (let i = 0; i < COLS; i++) {
    const a = (i / COLS) * TAU;
    const r = radiusAt(a, topAt(a)); // right up to the bark, or there is a gap to look through
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    pos.push(x, topAt(a), z);
    uv.push(0.5 + (x / rim) * 0.5, 0.5 + (z / rim) * 0.5);
  }
  for (let i = 0; i < COLS; i++) idx.push(0, 1 + ((i + 1) % COLS), 1 + i);
  const cut = new THREE.BufferGeometry();
  cut.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  cut.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  cut.setIndex(idx);
  cut.computeVertexNormals();

  bark.computeBoundingSphere();
  cut.computeBoundingSphere();
  const out = { bark, cut };
  cache.set(type, out);
  return out;
};

/** Collider size of a stump in tree units (radius, full height above ground). */
export const felledStumpCollider = (type: TreeType): { radius: number; height: number } => {
  const foot = speciesFoot(type);
  return { radius: foot.radius * 1.15, height: cutHeight(foot) };
};
