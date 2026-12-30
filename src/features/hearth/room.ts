import * as THREE from 'three';
import type { World } from '@dimforge/rapier3d-compat';
import { useLogStore } from '@/state/LogStore';
import { BODY, facing } from './hearth';
import type { Room } from './hearths';

type RapierApi = { Ray: typeof import('@dimforge/rapier3d-compat').Ray };
/** How far off a wall still says which way the hearth looks, how far it is moved off one, and the air it keeps (m). */
const WALL = 3.5, ASIDE = 0.9, AIR = 0.03;

/** The way the nearest lying piece of a build runs, or null when there is none. */
const wallNear = (at: THREE.Vector3): number | null => {
  let near = WALL, way: number | null = null;
  const along = new THREE.Vector3();
  for (const l of Object.values(useLogStore.getState().logs)) {
    if (l.state !== 'placed') continue;
    along.set(0, 1, 0).applyQuaternion(new THREE.Quaternion(...l.rotation));
    if (Math.abs(along.y) > 0.3) continue;
    const dx = at.x - l.position[0], dz = at.z - l.position[2], t = Math.max(-l.length / 2, Math.min(l.length / 2, dx * along.x + dz * along.z));
    const d = Math.hypot(dx - along.x * t, dz - along.z * t);
    if (d < near) { near = d; way = Math.atan2(along.x, along.z); }
  }
  return way;
};

/** Asks the built things round it, as the physics has them. */
export const roomIn = (world: World, rapier: RapierApi): Room => {
  const built = (from: THREE.Vector3, way: THREE.Vector3, reach: number): number => {
    const hit = world.castRay(new rapier.Ray(from, way), reach, true, undefined, undefined, undefined, undefined,
      (c: { parent: () => { userData?: unknown; isFixed: () => boolean } | null }) => (c.parent()?.userData as { type?: string } | undefined)?.type === 'log' && c.parent()!.isFixed());
    return hit ? hit.timeOfImpact : Infinity;
  };
  return {
    seat(ground, eye) {
      const turn = facing(Math.atan2(eye.x - ground.x, eye.z - ground.z), wallNear(ground));
      const front = new THREE.Vector3(Math.sin(turn), 0, Math.cos(turn)), side = new THREE.Vector3(Math.cos(turn), 0, -Math.sin(turn)), at = ground.clone();
      // Moved off a wall that is nearer than its stones are thick. Between two that are too near there is no room.
      for (const [way, plus, minus] of [[front, BODY.front, -BODY.back], [side, BODY.half, BODY.half]] as const) {
        const gap = (sign: number) => Math.min(...[0.35, 0.9].map((up) => built(at.clone().setY(at.y + up), way.clone().multiplyScalar(sign), 2)));
        const ahead = gap(1) - plus - AIR, behind = gap(-1) - minus - AIR;
        if (ahead + behind < 0) return 'There is no room for a hearth between these walls';
        const by = ahead < 0 ? ahead : behind < 0 ? -behind : 0;
        if (Math.abs(by) > ASIDE) return 'The fire is too close to the wall for a hearth';
        at.addScaledVector(way, by);
      }
      return { at, turn };
    },
    roofOver(at) {
      let most = 0;
      for (const [dx, dz] of [[0, 0], [0.3, 0.3], [-0.3, 0.3], [0.3, -0.3], [-0.3, -0.3]]) {
        const d = built(new THREE.Vector3(at.x + dx, at.y + 14, at.z + dz), new THREE.Vector3(0, -1, 0), 12.4);
        if (Number.isFinite(d)) most = Math.max(most, 14 - d);
      }
      return most;
    },
  };
};
