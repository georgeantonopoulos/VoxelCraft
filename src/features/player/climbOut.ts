import * as THREE from 'three';

type Solid = (x: number, y: number, z: number) => boolean;

/** Whether a standing body has room there (its centre; feet 0.8 m below, head 0.8 m above). */
export const fits = (x: number, y: number, z: number, solid: Solid): boolean => {
  for (const h of [-0.7, -0.35, 0, 0.35, 0.75]) if (solid(x, y + h, z)) return false;
  for (const h of [-0.35, 0, 0.35]) for (const [a, b] of [[0.32, 0], [-0.32, 0], [0, 0.32], [0, -0.32]]) if (solid(x + a, y + h, z + b)) return false;
  return true;
};

/**
 * The nearest place with room for the body: in a mine that is the passage it was dug from, not the
 * meadow above. Only when nothing is within `near` metres does it go straight up.
 */
export const climbOut = (from: THREE.Vector3, solid: Solid, near = 3, reach = 100): THREE.Vector3 => {
  if (fits(from.x, from.y, from.z, solid)) return from.clone();
  for (let r = 0.25; r <= near; r += 0.25) {
    const n = Math.ceil(12 * r) + 6;
    for (let i = 0; i < n; i++) {
      // From the top down, so of two places as near the higher one is taken.
      const up = 1 - (i + 0.5) * 2 / n, out = Math.sqrt(1 - up * up), a = i * 2.399963;
      const x = from.x + Math.cos(a) * out * r, y = from.y + up * r, z = from.z + Math.sin(a) * out * r;
      if (fits(x, y, z, solid)) return new THREE.Vector3(x, y, z);
    }
  }
  for (let up = near; up <= reach; up += 0.5) if (fits(from.x, from.y + up, from.z, solid)) return new THREE.Vector3(from.x, from.y + up, from.z);
  return from.clone();
};
