import { beforeAll, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { AGAINST_WATER, cutUp, floatStep, type Water } from '@features/terrain/logic/buoyancy';

/** Real bodies in a real physics world, over deep water with its surface at 0. */
const still = (): Water => ({ surface: 0, vx: 0, vz: 0 });
const thing = (shape: RAPIER.ColliderDesc, against: number, start: Partial<{ y: number; rot: RAPIER.Rotation }> = {}, water: (x: number, z: number) => Water = still) => {
  const world = new RAPIER.World({ x: 0, y: -20, z: 0 });
  const desc = RAPIER.RigidBodyDesc.dynamic().setTranslation(0, start.y ?? 1.5, 0).setCanSleep(false);
  if (start.rot) desc.setRotation(start.rot);
  const body = world.createRigidBody(desc);
  world.createCollider(shape, body);
  world.step();
  const pieces = cutUp(body);
  let under = 0;
  const run = (seconds: number, each?: () => void) => { for (let i = 0; i < seconds * 60; i++) { under = floatStep(body, pieces, against, 20, world.timestep, water); world.step(); each?.(); } };
  return { body, pieces, run, get under() { return under; } };
};
const LOG = () => RAPIER.ColliderDesc.cylinder(1.5, 0.2);
/** How far it still bobs up and down within two seconds (m). */
const sway = (it: ReturnType<typeof thing>) => { let lo = Infinity, hi = -Infinity; it.run(2, () => { const y = it.body.translation().y; lo = Math.min(lo, y); hi = Math.max(hi, y); }); return hi - lo; };
/** World direction of the body's long axis. */
const along = (q: RAPIER.Rotation) => ({ x: 2 * (q.x * q.y - q.w * q.z), y: 1 - 2 * (q.x * q.x + q.z * q.z), z: 2 * (q.y * q.z + q.w * q.x) });

describe('things in water', () => {
  beforeAll(async () => { await RAPIER.init(); });

  it('cuts a body into pieces that add up to it', () => {
    const p = thing(LOG(), 0.62).pieces;
    expect(p.length).toBe(3);
    expect(p.reduce((s, q) => s + q.share, 0)).toBeCloseTo(1, 4);
    expect(p.reduce((s, q) => s + q.y * q.share, 0)).toBeCloseTo(0, 4);
  });

  it('a weight given late still counts whole', () => {
    const world = new RAPIER.World({ x: 0, y: -20, z: 0 }), body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic());
    const stone = world.createCollider(RAPIER.ColliderDesc.ball(0.2), body);
    world.step();
    stone.setDensity(4);
    expect(cutUp(body).reduce((s, q) => s + q.share, 0)).toBeCloseTo(1, 4);
  });

  it('a log dropped on end ends up lying on the water, with its share under', () => {
    const log = thing(LOG(), AGAINST_WATER.log, { y: 2.5, rot: { x: 0.05, y: 0, z: 0, w: 0.9987 } });
    log.run(25);
    expect(Math.abs(along(log.body.rotation()).y)).toBeLessThan(0.1);
    expect(log.under).toBeGreaterThan(0.55);
    expect(log.under).toBeLessThan(0.7);
    expect(sway(log)).toBeLessThan(0.01);
  });

  it('a board lies flat', () => {
    const board = thing(RAPIER.ColliderDesc.cuboid(0.15, 1, 0.025), AGAINST_WATER.log, { y: 1, rot: { x: 0.6, y: 0.1, z: 0.2, w: 0.768 } });
    board.run(20);
    const q = board.body.rotation(), faceUp = 1 - 2 * (q.x * q.x + q.y * q.y); // z axis, z part
    expect(Math.abs(2 * (q.y * q.z - q.w * q.x))).toBeGreaterThan(0.95); // z axis, y part: its face to the sky
    expect(Math.abs(faceUp)).toBeLessThan(0.35);
  });

  it('a stone goes down, slower than through air; a tool stays at the surface', () => {
    const stone = thing(RAPIER.ColliderDesc.cuboid(0.22, 0.22, 0.22), AGAINST_WATER.stone, { y: 0.5 });
    stone.run(2);
    expect(stone.body.translation().y).toBeLessThan(-2);
    expect(-stone.body.linvel().y).toBeLessThan(6);
    const axe = thing(RAPIER.ColliderDesc.cuboid(0.3, 0.3, 0.3), AGAINST_WATER.axe, { y: 2 });
    axe.run(15);
    expect(axe.body.translation().y).toBeGreaterThan(-0.35);
  });

  it('a river carries a log along at its own speed, and turns it with a faster middle', () => {
    const log = thing(LOG(), AGAINST_WATER.log, { y: 0.1, rot: { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 } }, (_x, z) => ({ surface: 0, vx: z > 0 ? 1.2 : 0.6, vz: 0 }));
    log.run(6);
    const v = log.body.linvel();
    expect(v.x).toBeGreaterThan(0.6);
    expect(v.x).toBeLessThan(1.2);
    expect(Math.abs(along(log.body.rotation()).x)).toBeGreaterThan(0.2);
  });

  it('nothing is ever thrown out of the water', () => {
    for (const [shape, against] of [[LOG(), 0.62], [RAPIER.ColliderDesc.capsule(0.43, 0.045), 0.6], [RAPIER.ColliderDesc.cuboid(0.15, 0.5, 0.0125), 0.62], [RAPIER.ColliderDesc.ball(0.2), 0.7]] as const) {
      const it = thing(shape, against, { y: -6 });
      let top = -Infinity;
      it.run(12, () => { top = Math.max(top, it.body.translation().y); });
      expect(top).toBeLessThan(1);
      it.run(8);
      expect(sway(it)).toBeLessThan(0.01);
    }
  });

  it('dry ground does nothing', () => {
    const log = thing(LOG(), 0.62, { y: -1 }, () => ({ surface: null, vx: 0, vz: 0 }));
    log.run(0.5);
    expect(log.body.linvel().y).toBeCloseTo(-10.3, 0);
  });
});
