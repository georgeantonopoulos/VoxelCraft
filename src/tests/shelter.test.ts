import RAPIER from '@dimforge/rapier3d-compat';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TOTAL_SIZE_XZ as X, TOTAL_SIZE_Y as Y, MESH_Y_OFFSET, PAD } from '@/constants';
import { isSheltered } from '@features/environment/logic/shelter';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';

beforeAll(async () => { await RAPIER.init(); });
afterEach(() => terrainRuntime.clear());

/** Boards 3 m up, each from `from` to `to` along x. */
const roof = (...boards: [number, number][]) => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  for (const [from, to] of boards) {
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation((from + to) / 2, 3, 0));
    body.userData = { type: 'log' };
    world.createCollider(RAPIER.ColliderDesc.cuboid((to - from) / 2, 0.04, 1.5), body);
  }
  world.step();
  return world;
};
const under = (world: InstanceType<typeof RAPIER.World>, x = 0) => isSheltered(world as never, RAPIER as never, x, 0, 0);

describe('a roof over a fire', () => {
  it('counts with a gap between its boards, and stops counting at its edge', () => {
    expect(under(roof([-1, 1]))).toBe(true);
    expect(under(roof([-1, -0.04], [0.04, 1]))).toBe(true);
    expect(under(roof([-1, 1]), 2)).toBe(false);
    expect(under(roof())).toBe(false);
  });

  it('may be rock that is no longer solid to the physics, because the player has walked off', () => {
    const density = new Float32Array(X * Y * X), slab = 3 - MESH_Y_OFFSET + PAD;
    for (let z = 0; z < X; z++) for (let x = 0; x < X; x++) for (let y = slab; y < slab + 3; y++) density[x + (y + z * Y) * X] = 1;
    terrainRuntime.registerChunk('0,0', 0, 0, density, new Uint8Array(density.length));
    const world = roof();
    expect(isSheltered(world as never, RAPIER as never, 8, 0, 8)).toBe(true);
    expect(isSheltered(world as never, RAPIER as never, 8, 20, 8)).toBe(false);
  });
});
