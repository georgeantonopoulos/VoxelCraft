import * as THREE from 'three';

const APART = new Set(['position', 'normal']);

/**
 * Lay a shape's extra per-vertex values side by side in one buffer. WebGPU only
 * promises eight buffers per draw, and the ground alone has ten extras; the
 * graphics chip also reads neighbouring values faster. Position and normal stay
 * apart: physics, bounds and the shadow maps read them alone.
 */
export const packAttributes = <G extends THREE.BufferGeometry>(geometry: G): G => {
  const extras = Object.entries(geometry.attributes).filter((e): e is [string, THREE.BufferAttribute] => !APART.has(e[0])
    && e[1] instanceof THREE.BufferAttribute && !(e[1] instanceof THREE.InstancedBufferAttribute) && e[1].array instanceof Float32Array);
  if (extras.length < 2) return geometry;
  const { count } = extras[0][1];
  const stride = extras.reduce((sum, [, a]) => sum + a.itemSize, 0);
  const data = new Float32Array(count * stride);
  const buffer = new THREE.InterleavedBuffer(data, stride);
  let offset = 0;
  for (const [name, { array, itemSize }] of extras) {
    for (let i = 0, from = 0, to = offset; i < count; i++, to += stride - itemSize) for (let k = 0; k < itemSize; k++) data[to++] = array[from++];
    geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, itemSize, offset));
    offset += itemSize;
  }
  return geometry;
};
