import type { Collider, RigidBody, World } from '@dimforge/rapier3d-compat';
import type { Mover, Walker } from './walker';

type Rapier = typeof import('@dimforge/rapier3d-compat');

/** Ground steeper than this (normal.y = cos 50 degrees) is not stood on: the player slides. */
export const WALKABLE_NORMAL_Y = 0.64;
/** Air kept between the body and everything else; what it steps up onto and down off without falling (metres). */
const SKIN = 0.02, STEP_UP = 0.42, STEP_DOWN = 0.4;
/** How hard walking into loose things pushes them (kg behind the push). */
const PUSH_MASS = 12;

/** Sweeps the player's body through the world, sliding along what it meets, up small steps and down with the ground. */
export const makeMover = (world: World, rapier: Pick<Rapier, 'Ray' | 'QueryFilterFlags'>, walker: Walker, own: () => { body: RigidBody; shape: Collider }): { move: Mover; free: () => void } => {
  const walk = world.createCharacterController(SKIN);
  walk.setMaxSlopeClimbAngle(Math.acos(WALKABLE_NORMAL_Y));
  walk.setMinSlopeSlideAngle(Math.acos(WALKABLE_NORMAL_Y));
  walk.enableAutostep(STEP_UP, 0.12, true);
  walk.setApplyImpulsesToDynamicBodies(true);
  walk.setCharacterMass(PUSH_MASS);
  const want = { x: 0, y: 0, z: 0 };
  const feel = new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  let steepest = WALKABLE_NORMAL_Y;
  const move: Mover = (dx, dy, dz, stick, steep = false) => {
    const least = steep ? 0 : WALKABLE_NORMAL_Y;
    if (least !== steepest) {
      walk.setMaxSlopeClimbAngle(Math.acos(least));
      walk.setMinSlopeSlideAngle(Math.acos(least));
      steepest = least;
    }
    if (stick) walk.enableSnapToGround(STEP_DOWN); else walk.disableSnapToGround();
    want.x = dx; want.y = dy; want.z = dz;
    const { body: self, shape } = own();
    if (stick) {
      // Walk along the slope, not into it: pressed into a hill, the sweep loses speed at every bump.
      const { at } = walker;
      feel.origin.x = at.x + dx; feel.origin.y = at.y; feel.origin.z = at.z + dz;
      const hit = world.castRayAndGetNormal(feel, 2, true, rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, self);
      if (hit && hit.normal.y > (steep ? 0.2 : WALKABLE_NORMAL_Y)) {
        const climb = -(hit.normal.x * dx + hit.normal.z * dz) / hit.normal.y;
        // Uphill is a little slower than downhill.
        const rise = climb / Math.max(1e-6, Math.hypot(dx, dz)), slow = steep ? 1 / Math.hypot(1, rise) : 1 - 0.3 * Math.max(0, rise);
        want.x = dx * slow; want.z = dz * slow; want.y = climb * slow - 0.002;
      }
    }
    self.setTranslation(walker.at, true);
    world.propagateModifiedBodyPositionsToColliders();
    walk.computeColliderMovement(shape, want, rapier.QueryFilterFlags.EXCLUDE_SENSORS);
    const { x, y, z } = walk.computedMovement();
    let grounded = walk.computedGrounded();
    if (grounded && walk.numComputedCollisions() > 0) {
      // Too steep to stand on: it is a slide, not ground.
      let flattest = -1;
      for (let i = 0; i < walk.numComputedCollisions(); i++) flattest = Math.max(flattest, walk.computedCollision(i)?.normal1.y ?? 1);
      grounded = flattest > WALKABLE_NORMAL_Y || flattest < 0.05;
    }
    return { x, y, z, grounded };
  };
  return { move, free: () => world.removeCharacterController(walk) };
};
