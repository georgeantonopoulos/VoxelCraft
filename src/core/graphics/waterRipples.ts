import * as THREE from 'three';
import { stirs } from '@features/water/stirs';
import { sharedUniforms } from './SharedUniforms';

/**
 * Rings spreading on the water from things that touch it (thrown items, a
 * line). Near the player the water itself is worked out (`features/water`) and
 * makes its own; these are drawn further off. A small ring buffer of sources shared by every water chunk's
 * material: x, z, start time (sharedUniforms.uTime clock), strength.
 */
export const MAX_WATER_RIPPLES = 8;

export const waterRippleUniform = {
  value: Array.from({ length: MAX_WATER_RIPPLES }, () => new THREE.Vector4(0, 0, -100, 0)),
};

let next = 0;

export const addWaterRipple = (x: number, z: number, strength = 1): void => {
  waterRippleUniform.value[next].set(x, z, sharedUniforms.uTime.value, strength);
  next = (next + 1) % MAX_WATER_RIPPLES;
  // The hollow it strikes, and the water leaping back in its middle.
  const s = Math.min(strength, 3), radius = 0.10 + 0.06 * s, height = 0.025 + 0.085 * s;
  stirs.drop(x, z, radius, height);
  if (s > 0.5) stirs.drop(x, z, radius * 0.8, -height * 0.8, 0.16 + 0.05 * s);
};

// Debug: window.__waterRipple(x, z, strength) drops a ring on the water.
if (typeof window !== 'undefined') {
  (window as unknown as { __waterRipple?: typeof addWaterRipple }).__waterRipple = addWaterRipple;
}
