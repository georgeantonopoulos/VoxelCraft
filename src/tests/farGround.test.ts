import { beforeAll, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { ISO_LEVEL } from '@/constants';
import { farGroundStep, type Density } from '@features/terrain/logic/farGround';

/** A stone thrown over land that is not solid to the physics. */
const thrown = (land: Density, speed = 24) => {
  const world = new RAPIER.World({ x: 0, y: -20, z: 0 });
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 6, 0).setLinvel(speed, 2, 0));
  world.createCollider(RAPIER.ColliderDesc.ball(0.2), body);
  for (let i = 0; i < 60 * 20; i++) { if (!body.isSleeping()) farGroundStep(body, 0.2, world.timestep, land); world.step(); }
  return body;
};
const hill = (height: (x: number) => number): Density => (x, y) => ISO_LEVEL + (height(x) - y) * 0.4;

describe('land beyond the solid ground', () => {
  beforeAll(async () => { await RAPIER.init(); });

  it('holds up what is thrown onto it, and it comes to rest', () => {
    const b = thrown(hill(() => 0));
    expect(b.isSleeping()).toBe(true);
    expect(b.translation().y).toBeCloseTo(0.2, 1);
    expect(b.translation().x).toBeGreaterThan(12);
    expect(b.translation().x).toBeLessThan(45);
  });

  it('a hillside too: it ends in the hollow, on the ground', () => {
    const height = (x: number) => 0.005 * (x - 30) ** 2, b = thrown(hill(height)), t = b.translation();
    expect(Math.abs(t.y - 0.2 - height(t.x))).toBeLessThan(0.15);
    expect(Math.abs(t.x - 30)).toBeLessThan(12);
  });

  it('waits where the land is not known', () => {
    const b = thrown((x, y) => (x > 5 ? null : ISO_LEVEL - y));
    expect(b.translation().y).toBeGreaterThan(3);
    expect(b.isSleeping()).toBe(true);
  });

  it('a hole in the sky is a hole', () => {
    expect(thrown(() => 0).translation().y).toBeLessThan(-100);
  });
});
