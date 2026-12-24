import * as THREE from 'three';
import { STANDING_STONE_SHADER } from '@core/graphics/GroundItemShaders';
import { stoneUniforms } from '@core/graphics/scans';
import { litMaterial, type UniformMaterial } from '@core/render/materials';
import { RING } from '../logic/stoneRings';
import type { StoneDetail, StoneShape } from '../logic/stoneShape';

export const STONE_SHAPES = Array.from({ length: RING.shapes }, (_, i) => i);

/** The shapes as the worker sent them (`stoneShape.ts`), kept for every world after the first. */
const made = new Map<string, THREE.BufferGeometry>();
export const keepShape = ({ shape, detail, position, normal, index }: StoneShape): void => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  made.set(`${shape}-${detail}`, g);
};
export const allShaped = (): boolean => made.size === STONE_SHAPES.length * 2;
export const standingStoneGeometry = (shape: number, detail: StoneDetail): THREE.BufferGeometry => made.get(`${shape}-${detail}`)!;

/** Points of its hull, for the physics: metres, `tall` metres high. */
export const standingStoneHull = (shape: number, tall: number): Float32Array =>
  Float32Array.from(standingStoneGeometry(shape, 'far').attributes.position.array, (v) => v * tall);

let material: UniformMaterial | null = null;
export const standingStoneMaterial = (): UniformMaterial => (material ??= litMaterial({
  baseMaterial: THREE.MeshStandardMaterial, metalness: 0,
  vertexShader: STANDING_STONE_SHADER.vertex, fragmentShader: STANDING_STONE_SHADER.fragment,
  uniforms: stoneUniforms({ color: '#85827b', zoom: 2.1, moss: 1 }),
}));
