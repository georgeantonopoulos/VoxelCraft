import * as THREE from 'three';
import { litMaterial } from '@core/render/materials';
import { CORD_SHADER } from '@core/graphics/GroundItemShaders';
import { cordUniforms } from '@core/graphics/scans';
import { ITEM_COLORS } from '@core/items/ItemGeometry';
import { limb } from './forageShapes';

/** Twisted fibre, wherever something is tied, slung or wound with it. */

/** Twists of a cord to the metre. */
const TWISTS = 100;
export const cordOf = (points: THREE.Vector3[], r: number, round = 6): THREE.BufferGeometry => {
  const curve = new THREE.CatmullRomCurve3(points), long = curve.getLength();
  return limb(points, () => r, Math.max(3, Math.round(long * 150)), round, 0, long);
};
let made: THREE.Material | null = null;
export const cordMaterial = (): THREE.Material => (made ??= litMaterial({ baseMaterial: THREE.MeshStandardMaterial, vertexShader: CORD_SHADER.vertex, fragmentShader: CORD_SHADER.fragment, uniforms: cordUniforms(ITEM_COLORS.rope, TWISTS), metalness: 0 }));
/** Turns of it round something of radius `r`, side by side upward from `y`. */
export const winding = (r: number, y: number, turns: number, thick: number): THREE.BufferGeometry =>
  cordOf(Array.from({ length: turns * 12 + 1 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return new THREE.Vector3(Math.cos(a) * r, y + (i / 12) * thick * 1.9, Math.sin(a) * r); }), thick);
