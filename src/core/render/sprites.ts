import * as THREE from 'three';
import { gpuEngine } from '@core/gpu/gpu';
import type { UniformMaterial } from './materials';

/**
 * A cloud of camera-facing dots whose vertex text writes `gl_PointSize` (pixels)
 * and whose fragment text reads `gl_PointCoord`. The old renderer draws them as
 * points; WebGPU only knows one-pixel points, so there each is a small square
 * (`TextMaterial` moves its corners). Change attributes through the returned
 * object's geometry.
 */
export type SpriteCloud = (THREE.Points | THREE.Mesh) & { material: UniformMaterial };

export const spriteCloud = (attributes: Record<string, THREE.BufferAttribute>, material: UniformMaterial): SpriteCloud => {
  const squares = !!gpuEngine();
  const geometry = squares ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(attributes)) {
    geometry.setAttribute(name, squares ? new THREE.InstancedBufferAttribute(a.array, a.itemSize).setUsage(a.usage) : a);
  }
  if (geometry instanceof THREE.InstancedBufferGeometry) {
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    geometry.instanceCount = attributes.position.count;
  }
  const cloud = (squares ? new THREE.Mesh(geometry, material) : new THREE.Points(geometry, material)) as SpriteCloud;
  cloud.frustumCulled = false;
  return cloud;
};
