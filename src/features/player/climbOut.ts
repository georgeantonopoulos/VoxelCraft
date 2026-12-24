import * as THREE from 'three';

/** The first place at or above `from` with room for a standing body (feet 0.8 m below, head 0.8 m above). */
export const climbOut = (from: THREE.Vector3, solid: (x: number, y: number, z: number) => boolean, reach = 100): THREE.Vector3 => {
  for (let up = 0; up <= reach; up += 0.5) {
    const y = from.y + up;
    if (!solid(from.x, y - 0.5, from.z) && !solid(from.x, y, from.z) && !solid(from.x, y + 0.8, from.z)) return new THREE.Vector3(from.x, y, from.z);
  }
  return from.clone();
};
