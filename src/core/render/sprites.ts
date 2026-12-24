import * as THREE from 'three';
import type { UniformMaterial } from './materials';

/**
 * A cloud of camera-facing dots whose vertex text writes `gl_PointSize` (pixels)
 * and whose fragment text reads `gl_PointCoord`. WebGPU only knows one-pixel
 * points, so each is a small square (`TextMaterial` moves its corners). Change
 * attributes through the returned object's geometry.
 */
export type SpriteCloud = THREE.Mesh<THREE.InstancedBufferGeometry> & { material: UniformMaterial };

export const spriteCloud = (attributes: Record<string, THREE.BufferAttribute>, material: UniformMaterial): SpriteCloud => {
  const geometry = new THREE.InstancedBufferGeometry();
  for (const [name, a] of Object.entries(attributes)) {
    geometry.setAttribute(name, new THREE.InstancedBufferAttribute(a.array, a.itemSize).setUsage(a.usage));
  }
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.instanceCount = attributes.position.count;
  const cloud = new THREE.Mesh(geometry, material) as SpriteCloud;
  cloud.frustumCulled = false;
  return cloud;
};
