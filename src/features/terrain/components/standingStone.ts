import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm3, hash3 } from '@core/items/ItemGeometry';
import { STANDING_STONE_SHADER } from '@core/graphics/GroundItemShaders';
import { stoneUniforms } from '@core/graphics/scans';
import { litMaterial, type UniformMaterial } from '@core/render/materials';
import { RING } from '../logic/stoneRings';

/**
 * A standing stone: a rough slab split from bedded rock and set on end. One
 * metre tall from the grass up, its broad faces toward +Z and -Z, with a foot
 * that goes FOOT further down. The beds of the rock run up through it: they
 * part in steps on the broad faces and in deep furrows on the narrow ones.
 */
const FOOT = 0.16;
const DETAIL = { near: [30, 84, 16], far: [8, 20, 5] } as const;
export type StoneDetail = keyof typeof DETAIL;

const made = new Map<string, THREE.BufferGeometry>();

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const standingStoneGeometry = (shape: number, detail: StoneDetail): THREE.BufferGeometry => {
  const key = `${shape}-${detail}`;
  const old = made.get(key);
  if (old) return old;
  const s = 3.7 + shape * 11.31, roll = (k: number) => hash3(shape + 1, k, 5, 2.9);
  const wide = lerp(0.2, 0.33, roll(1)), thick = lerp(0.075, 0.125, roll(2));
  const taper = lerp(0.3, 0.8, roll(3)), belly = lerp(0.3, 0.6, roll(4)), side = (roll(5) - 0.5) * 0.24;
  // How the top broke off: one long slant, and a smaller one the other way.
  const slant = (roll(6) < 0.5 ? -1 : 1) * lerp(0.8, 2.4, roll(7)), back = -Math.sign(slant) * lerp(1.4, 3.6, roll(8));
  const beds = lerp(0.028, 0.04, roll(9)), dip = (roll(10) - 0.5) * 0.35;

  const [nx, ny, nz] = DETAIL[detail];
  const box = new THREE.BoxGeometry(2, 2, 2, nx, ny, nz);
  box.deleteAttribute('uv'); box.deleteAttribute('normal');
  const g = mergeVertices(box), pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    // Corners worn round.
    const p = 5.5, k = Math.pow(Math.abs(x) ** p + Math.abs(y) ** p + Math.abs(z) ** p, -1 / p) * Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
    x *= k; y *= k; z *= k;
    const t = (y + 1) / 2, h = lerp(-FOOT, 1, t);
    // Outline: broadest at the belly, narrower to the top, never straight.
    const swell = t < belly ? lerp(0.86, 1, Math.sin((t / belly) * Math.PI * 0.5)) : lerp(1, taper, ((t - belly) / (1 - belly)) ** 1.6);
    const edge = 1 + (fbm3(h * 3.1, Math.sign(x) * 4, 1, s, 4) - 0.5) * 0.62;
    let X = x * wide * swell * edge + side * t * t + (fbm3(h * 1.7, 2, 7, s, 2) - 0.5) * 0.08;
    // Broad faces: whole beds have come away, leaving steps with crisp edges.
    const u = X * 3 + h * dip, layer = fbm3(u * 1.5, h * 1.25, Math.sign(z) * 3, s + 4, 3) * 5.2;
    const step = (Math.floor(layer) + Math.min(1, (layer - Math.floor(layer)) / 0.16)) * beds * 0.5;
    const flat = Math.min(1, Math.abs(z) * 1.05);
    let Z = z * thick * lerp(1.05, 0.72, t) + Math.sign(z) * flat * (step - beds * 1.2) + (fbm3(u, h * 1.5, 9, s, 3) - 0.5) * 0.06;
    // Narrow faces: furrows between the beds.
    const end = Math.min(1, Math.max(0, Math.abs(x) - 0.55) / 0.4);
    X -= Math.sign(x) * end * Math.pow(fbm3(Z * 46, h * 1.7, Math.sign(x), s + 9, 2), 2) * 0.085;
    // Weather: pits and knobs of every size.
    const wear = (fbm3(X * 9, h * 7, Z * 14, s + 2, 4) - 0.5) * 0.034;
    X += Math.sign(x) * wear; Z += Math.sign(z) * wear * 0.6;
    // The top, broken along two slants; what sticks out is gone.
    let H = h;
    const rough = (fbm3(X * 11, Z * 24, 2, s, 3) - 0.5) * 0.09;
    H = Math.min(H, 0.94 - Math.max(0, X * slant + 0.02) * 1 + rough, 0.98 - Math.max(0, X * back) + rough);
    pos.setXYZ(i, X, Math.max(H, -FOOT), Z);
  }
  // Exactly one metre of stone over the grass.
  g.computeBoundingBox();
  const top = g.boundingBox!.max.y;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0) pos.setY(i, pos.getY(i) / top);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  made.set(key, g);
  return g;
};

/** Points of its hull, for the physics: metres, `tall` metres high. */
export const standingStoneHull = (shape: number, tall: number): Float32Array => {
  const from = standingStoneGeometry(shape, 'far').attributes.position.array;
  return Float32Array.from(from, (v) => v * tall);
};

let material: UniformMaterial | null = null;
export const standingStoneMaterial = (): UniformMaterial => (material ??= litMaterial({
  baseMaterial: THREE.MeshStandardMaterial, metalness: 0,
  vertexShader: STANDING_STONE_SHADER.vertex, fragmentShader: STANDING_STONE_SHADER.fragment,
  uniforms: stoneUniforms({ color: '#85827b', zoom: 2.1, moss: 1 }),
}));

export const STONE_SHAPES = Array.from({ length: RING.shapes }, (_, i) => i);
