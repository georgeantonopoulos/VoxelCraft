import * as THREE from 'three';
import type { World } from '@dimforge/rapier3d-compat';
import { useLogStore } from '@/state/LogStore';
import { BODY, facing } from './hearth';
import type { Room } from './hearths';

type RapierApi = Pick<typeof import('@dimforge/rapier3d-compat'), 'Ray' | 'Cuboid'>;
type Body = { userData?: unknown; isFixed: () => boolean; isDynamic: () => boolean };
type Met = { parent: () => Body | null };
/** How far off a wall still says which way the hearth looks, how far it is moved off one, and the air it keeps (m). */
const WALL = 3.5, ASIDE = 0.9, AIR = 0.03;
/** What it cannot stand in. */
const SOLID = new Set(['log', 'flora_tree', 'fallen_tree', 'stump', 'large_rock', 'standing_stone', 'geode', 'kiln', 'hearth']);
const typeOf = (c: Met): string => (c.parent()?.userData as { type?: string } | undefined)?.type ?? '';

/** The way the nearest wall runs, or null when there is none: lying logs and standing boards, never a table or the floor. */
const wallNear = (at: THREE.Vector3): number | null => {
  let near = WALL, way: number | null = null;
  const along = new THREE.Vector3();
  for (const l of Object.values(useLogStore.getState().logs)) {
    const kind = l.kind ?? 'log';
    if (l.state !== 'placed' || (kind !== 'log' && kind !== 'plank') || l.position[1] < at.y - 0.3 || l.position[1] > at.y + 2.2) continue;
    const q = new THREE.Quaternion(...l.rotation);
    along.set(0, 1, 0).applyQuaternion(q);
    let half = l.length / 2;
    if (kind === 'plank') {
      if (Math.abs(along.y) < 0.7) continue;
      along.set(1, 0, 0).applyQuaternion(q); half = 0.15;
    } else if (Math.abs(along.y) > 0.3) continue;
    const dx = at.x - l.position[0], dz = at.z - l.position[2], t = Math.max(-half, Math.min(half, dx * along.x + dz * along.z));
    const d = Math.hypot(dx - along.x * t, dz - along.z * t);
    if (d < near) { near = d; way = Math.atan2(along.x, along.z); }
  }
  return way;
};

/** Asks what stands round it, as the physics has it. */
export const roomIn = (world: World, rapier: RapierApi): Room => {
  const DOWN = new THREE.Vector3(0, -1, 0);
  const cast = (from: THREE.Vector3, way: THREE.Vector3, reach: number, counts: (c: Met) => boolean): number =>
    world.castRay(new rapier.Ray(from, way), reach, true, undefined, undefined, undefined, undefined, counts)?.timeOfImpact ?? Infinity;
  const solid = (c: Met) => SOLID.has(typeOf(c)) && !c.parent()!.isDynamic();
  return {
    seat(ground, eye) {
      const turn = facing(Math.atan2(eye.x - ground.x, eye.z - ground.z), wallNear(ground)), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn);
      const deep = (BODY.front - BODY.behind) / 2, mid = (BODY.front + BODY.behind) / 2, low = 0.28, high = BODY.shoulder - 0.05;
      const box = new rapier.Cuboid(BODY.wide + AIR, (high - low) / 2, deep + AIR);
      const spot = (x: number, z: number) => new THREE.Vector3(x, 0, z).applyQuaternion(q).add(ground);
      /** The height of the ground, or of a floor on it, there. */
      const floor = (p: THREE.Vector3) => p.y + 0.7 - cast(p.clone().setY(p.y + 0.7), DOWN, 2.5, (c) => typeOf(c) === 'terrain' || (typeOf(c) === 'log' && c.parent()!.isFixed()));
      let steep = false;
      // Where the fire is, else as little to the side as will do: never through a wall to its other side.
      for (let r = 0; r <= ASIDE + 0.001; r += 0.06) for (let k = 0, n = r === 0 ? 1 : 16; k < n; k++) {
        const x = Math.sin((k / n) * Math.PI * 2) * r, z = Math.cos((k / n) * Math.PI * 2) * r, at = spot(x, z), middle = spot(x, z + mid);
        middle.y += (low + high) / 2;
        if (world.intersectionWithShape(middle, q, box, undefined, undefined, undefined, undefined, solid)) continue;
        if (r > 0 && cast(ground.clone().setY(ground.y + 0.9), at.clone().sub(ground).normalize(), r, solid) < r) continue;
        const y = r === 0 ? at.y : floor(at);
        if (!Number.isFinite(y) || Math.abs(y - ground.y) > 0.5) { steep = true; continue; }
        at.y = y;
        // Its foot reaches so deep, and no deeper.
        const corners = [[-BODY.half, BODY.back], [BODY.half, BODY.back], [-BODY.half, BODY.front], [BODY.half, BODY.front]].map(([cx, cz]) => floor(spot(x + cx, z + cz).setY(y)) - y);
        if (corners.some((d) => !(Math.abs(d) < BODY.foot - 0.02))) { steep = true; continue; }
        return { at, turn };
      }
      return steep ? 'The ground is too steep here for a hearth. Level it a little first' : 'There is no room for a hearth here. It needs two steps of free ground';
    },
    roofOver(at) {
      let most = 0;
      const roof = (c: Met) => typeOf(c) === 'log' && c.parent()!.isFixed();
      for (const [dx, dz] of [[0, 0], [0.3, 0.3], [-0.3, 0.3], [0.3, -0.3], [-0.3, -0.3]]) {
        const d = cast(new THREE.Vector3(at.x + dx, at.y + 14, at.z + dz), DOWN, 12.4, roof);
        if (Number.isFinite(d)) most = Math.max(most, 14 - d);
      }
      return most;
    },
  };
};
