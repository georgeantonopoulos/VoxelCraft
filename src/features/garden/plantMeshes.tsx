import React from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FLOWERS } from '@features/flora/flowers/flowerKinds';
import { buildFlower } from '@features/flora/flowers/flowerShapes';
import { forageMaterial, limb } from '@features/making/forageShapes';
import { ItemType } from '@/types';
import { LIFTED, type FlowerItem, type SeedItem } from './garden';
import { seedGeometry } from './seedShapes';
import { clodShape, soilMaterial } from './soil';

/** What is planted, as it is held, lies about and is photographed. */
export const SeedMesh: React.FC<{ item: SeedItem; scale?: number }> = ({ item, scale = 1 }) => <mesh geometry={seedGeometry(item)} material={forageMaterial('seed')} scale={scale} castShadow receiveShadow />;

const once = <T,>(make: () => T): (() => T) => { let made: T | undefined; return () => (made ??= make()); };
/** Held short, and drawn larger than life like everything small in the hand: a head of two centimetres would be a dot. */
const TALL = 0.15, LARGER = 1.75;

/** The flower of the meadow itself, its stem drawn out and bent a little, as a shape without its shader. */
const standing = (item: FlowerItem): THREE.BufferGeometry => {
  const plant = buildFlower(FLOWERS[LIFTED[item]], 2, true), p = plant.attributes.position, part = plant.attributes.aPart, tint = plant.attributes.aTint;
  const bells = item === ItemType.BLUEBELL, tall = bells ? 0.24 : TALL;
  const place = new Float32Array(p.count * 3), colour = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = part.getX(i), petal = part.getW(i) > 0.5 && part.getW(i) < 1.5, large = bells ? (petal ? 1.2 : t < 0.35 ? 0.55 : 1.2) : LARGER, deep = 0.35 + 0.3 * THREE.MathUtils.smoothstep(t, 0, 0.7);
    place.set([p.getX(i) * large + 0.02 * t * t, p.getY(i) * large + t * tall, p.getZ(i) * large + 0.01 * t], i * 3);
    for (let k = 0; k < 3; k++) colour[i * 3 + k] = tint.getComponent(i, k) * (petal ? 0.8 : deep);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(place, 3));
  g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  g.setIndex(plant.getIndex());
  g.computeVertexNormals();
  plant.dispose();
  return g;
};
const plants = new Map<FlowerItem, THREE.BufferGeometry>();
const green = once(() => new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8, metalness: 0 }));
const roots = once(() => mergeGeometries(Array.from({ length: 11 }, (_, k) => {
  const a = k * 2.39996, x = Math.cos(a), z = Math.sin(a), r = 0.018 + 0.012 * ((k * 0.618) % 1), down = 0.045 + 0.03 * ((k * 0.377) % 1);
  return limb([new THREE.Vector3(x * r * 0.6, 0, z * r * 0.6), new THREE.Vector3(x * r * 1.3, -0.026, z * r * 1.3), new THREE.Vector3(x * r * 1.1 + 0.006 * Math.sin(k), -down, z * r * 1.1), new THREE.Vector3(x * r * 0.7 + 0.012 * Math.sin(k * 3), -down - 0.022, z * r)], (t) => 0.0011 * (1 - 0.75 * t), 12, 5);
}))!);
const rootMaterial = once(() => new THREE.MeshStandardMaterial({ color: '#b8a27c', roughness: 0.8 }));
const clod = once(clodShape);

export const FlowerMesh: React.FC<{ item: FlowerItem }> = ({ item }) => {
  let g = plants.get(item);
  if (!g) plants.set(item, g = standing(item));
  return (
    <group position={[0, -0.05, 0]}>
      <mesh geometry={g} material={green()} position={[0, 0.02, 0]} castShadow receiveShadow />
      <mesh geometry={clod()} material={soilMaterial()} castShadow receiveShadow />
      <mesh geometry={roots()} material={rootMaterial()} castShadow />
    </group>
  );
};
