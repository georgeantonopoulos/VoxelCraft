import * as THREE from 'three';

/**
 * Ground that fires have burnt bare: no grass stands on it and the soil under
 * is black. The few nearest to the eye are drawn (`BURNS`); each fire says
 * where it sits when it has settled and takes it back when it is gone.
 */

const BURNS = 4;
const places = new Map<string, THREE.Vector4>();

/** xyz the middle of a burn, w its radius (0 = none); below 0: the swept floor before a hearth, bare earth, black only in the middle. */
export const burnUniform = { value: Array.from({ length: BURNS }, () => new THREE.Vector4(0, -9999, 0, 0)) };

export const setBurn = (id: string, at: THREE.Vector4 | null): void => { if (at) places.set(id, at); else places.delete(id); };

/** Before a hearth things still grow close by: only its very threshold is dead ground, never more than the campfire had burnt that it was built round. */
const THRESHOLD = 0.5;

/** Whether a fire has burnt this place bare (for what lives there; the shaders draw a ragged edge around it). */
export const burntAt = (x: number, y: number, z: number): boolean => within(x, y, z, THRESHOLD);

/** Whether it is drawn bare: nothing new comes up here, or it would stand there unseen. */
export const bareAt = (x: number, y: number, z: number): boolean => within(x, y, z, null);

const within = (x: number, y: number, z: number, hearth: number | null): boolean => {
  for (const b of places.values()) if (Math.abs(y - b.y) < 1.2 && Math.hypot(x - b.x, z - b.z) < (b.w < 0 ? hearth ?? -b.w : b.w) * 1.2) return true;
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
  // x: bare, y: black
  vec2 burnsAt(vec3 p, float ragged) {
    vec2 most = vec2(0.0);
    for (int i = 0; i < ${BURNS}; i++) {
      vec4 b = uBurns[i];
      float d = length(p.xz - b.xz) / max(abs(b.w), 0.01), near = step(abs(p.y - b.y), 1.2);
      most = max(most, near * (1.0 - smoothstep(0.8, 1.2, vec2(d, b.w < 0.0 ? d * 2.2 : d) + ragged * 0.5)));
    }
    return most;
  }
  float burnAt(vec3 p, float ragged) { return burnsAt(p, ragged).x; }
`;
