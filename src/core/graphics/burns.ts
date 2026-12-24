import * as THREE from 'three';

/**
 * Ground that fires have burnt bare: no grass stands on it and the soil under
 * is black. The few nearest to the eye are drawn (`BURNS`); each fire says
 * where it sits when it has settled and takes it back when it is gone.
 */

const BURNS = 4;
const places = new Map<string, THREE.Vector4>();

/** xyz the middle of a burn, w its radius (0 = none). */
export const burnUniform = { value: Array.from({ length: BURNS }, () => new THREE.Vector4(0, -9999, 0, 0)) };

export const setBurn = (id: string, at: THREE.Vector4 | null): void => { if (at) places.set(id, at); else places.delete(id); };

/** Whether a fire has burnt this place bare (for what lives there; the shaders draw a ragged edge around it). */
export const burntAt = (x: number, y: number, z: number): boolean => {
  for (const b of places.values()) if (Math.abs(y - b.y) < 1.2 && Math.hypot(x - b.x, z - b.z) < b.w * 1.2) return true;
  return false;
};

/** Once in a while: the nearest burns take the few places there are. */
export const updateBurns = (eye: THREE.Vector3): void => {
  const near = [...places.values()].sort((a, b) => Math.hypot(a.x - eye.x, a.z - eye.z) - Math.hypot(b.x - eye.x, b.z - eye.z));
  burnUniform.value.forEach((slot, i) => { if (near[i]) slot.copy(near[i]); else slot.set(0, -9999, 0, 0); });
};

/** 1 = burnt bare, 0 = untouched; `ragged` -0.5..0.5 frays the edge. */
export const BURN_GLSL = /* glsl */ `
  uniform vec4 uBurns[${BURNS}];
  float burnAt(vec3 p, float ragged) {
    float most = 0.0;
    for (int i = 0; i < ${BURNS}; i++) {
      vec4 b = uBurns[i];
      float d = length(p.xz - b.xz) / max(b.w, 0.01) + ragged * 0.5;
      most = max(most, (1.0 - smoothstep(0.8, 1.2, d)) * step(abs(p.y - b.y), 1.2));
    }
    return most;
  }
`;
