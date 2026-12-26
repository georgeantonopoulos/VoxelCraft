import { beforeAll, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { LooseBodies, type Surroundings } from '@features/terrain/logic/looseBodies';

beforeAll(async () => { await RAPIER.init(); });
const around: Surroundings = { solid: () => true, known: () => true, near: () => true, density: () => 0, water: () => ({ surface: null, vx: 0, vz: 0 }), waterLevel: -100 };

/** A stone on a board, and the board taken away after so many steps, in the ways the game does it. */
const heightAfter = (steps: number, how: 'body' | 'kinematic' | 'swap'): number => {
  const world = new RAPIER.World({ x: 0, y: -20, z: 0 }), loose = new LooseBodies();
  const board = (y: number) => { const b = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, y, 0)); world.createCollider(RAPIER.ColliderDesc.cuboid(0.6, 0.016, 0.13), b); return b; };
  const shelf = board(1);
  const stone = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0.1, 1.12, 0));
  stone.userData = { type: 'stone' };
  world.createCollider(RAPIER.ColliderDesc.roundCuboid(0.06, 0.04, 0.05, 0.02), stone);
  const step = () => { loose.step(world, around); world.step(); };
  for (let i = 0; i < steps; i++) step();
  if (how === 'body') world.removeRigidBody(shelf);
  if (how === 'swap') { shelf.setBodyType(RAPIER.RigidBodyType.Dynamic, true); world.removeRigidBody(shelf); }
  if (how === 'kinematic') { shelf.setEnabled(false); }
  for (let i = 0; i < 120; i++) step();
  return stone.translation().y;
};
it('what stood on a board falls when it is taken away, whenever that is', () => {
  for (const how of ['body', 'swap', 'kinematic'] as const) {
    const up: number[] = [];
    for (let s = 1; s < 220; s++) if (heightAfter(s, how) > 0.5) up.push(s);
    expect(up, how).toEqual([]);
  }
});
