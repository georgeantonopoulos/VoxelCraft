import * as THREE from 'three';
import type { World } from '@dimforge/rapier3d-compat';
import { lyingQuat } from './logic/pieceFrame';

type RapierApi = Pick<typeof import('@dimforge/rapier3d-compat'), 'Ray' | 'Cuboid'>;

/** How far under the eye the load leaves the arms (m). */
const ARMS_BELOW_EYE = 0.6;
/** How far ahead, when there is room (m). */
const AHEAD = 1.3;
/** Turns from where the player looks, tried in this order. */
const TURNS = [0, 45, -45, 90, -90, 135, -135, 180].map(THREE.MathUtils.degToRad);
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Where a load as big as `size` (half its width, half its length, all of its
 * height) can leave the arms without ending up inside a wall or the ground:
 * ahead and across the view when there is room, else turned lengthwise, else
 * to a side. `at` is the middle of its underside. Null: no room for it here.
 */
export const roomToSetDown = (
  world: World, rapier: RapierApi, eye: THREE.Vector3, flat: THREE.Vector3, size: { width: number; length: number; height: number },
): { at: THREE.Vector3; rotation: THREE.Quaternion } | null => {
  const solid = (c: { parent: () => { userData?: unknown } | null }) => {
    const type = (c.parent()?.userData as { type?: string } | undefined)?.type;
    return type === 'log' || type === 'terrain';
  };
  const shape = new rapier.Cuboid(size.width, size.length, size.height / 2);
  const spot = (turn: number, across: boolean, away: number) => {
    const way = flat.clone().applyAxisAngle(UP, turn);
    const at = eye.clone().addScaledVector(way, away).setY(eye.y - ARMS_BELOW_EYE);
    return { way, at, rotation: lyingQuat(across ? new THREE.Vector3(-way.z, 0, way.x) : way) };
  };
  for (const turn of TURNS) {
    for (const across of [true, false]) {
      // Its near side stays clear of the player.
      const near = (across ? size.width : size.length) + 0.4;
      for (const away of near < AHEAD ? [AHEAD, near] : [near]) {
        const s = spot(turn, across, away);
        const middle = s.at.clone().setY(s.at.y + size.height / 2);
        if (world.intersectionWithShape(middle, s.rotation, shape, undefined, undefined, undefined, undefined, solid)) continue;
        // Nor on the far side of a thin wall, nor under the ground (which is only a skin).
        const seen = [new THREE.Vector3(s.at.x, eye.y, s.at.z), middle].every((to) => {
          const way = to.sub(eye);
          return !world.castRay(new rapier.Ray(eye, way), 1, true, undefined, undefined, undefined, undefined, solid);
        });
        if (!seen) continue;
        return s;
      }
    }
  }
  return null;
};
