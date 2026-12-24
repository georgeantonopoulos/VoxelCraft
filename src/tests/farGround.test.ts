import { beforeAll, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { ISO_LEVEL } from '@/constants';
import type { Density } from '@features/terrain/logic/farGround';
import { LooseBodies, type Surroundings } from '@features/terrain/logic/looseBodies';

/** A world of loose things: the land (height, or null: nothing there), where it is solid, known and near can all change while it runs. */
class Scene {
  readonly world = new RAPIER.World({ x: 0, y: -20, z: 0 });
  readonly loose = new LooseBodies();
  readonly at = { solid: false, known: true, near: true, water: null as number | null };
  private slab: RAPIER.RigidBody | null = null;
  constructor(private readonly land: Density) {}

  private around: Surroundings = {
    solid: () => this.at.solid, known: () => this.at.known, near: () => this.at.near,
    density: (x, y, z) => this.land(x, y, z),
    water: () => ({ surface: this.at.water, vx: 0, vz: 0 }), waterLevel: 4.5,
  };

  /** The ground's own body comes or goes (flat, at y 0). */
  ground(there: boolean): this {
    if (this.slab) { this.world.removeRigidBody(this.slab); this.slab = null; }
    if (there) {
      this.slab = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -1, 0));
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(80, 1, 80), this.slab);
    }
    this.at.solid = there;
    return this;
  }

  add(type: string, shape: RAPIER.ColliderDesc, y: number, speed = 0, tilt = 0): RAPIER.RigidBody {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, y, 0).setLinvel(speed, speed / 12, 0)
      .setRotation({ x: 0, y: 0, z: Math.sin(tilt / 2), w: Math.cos(tilt / 2) }));
    body.userData = { type };
    this.world.createCollider(shape, body);
    return body;
  }

  run(seconds: number): this {
    for (let i = 0; i < seconds * 60; i++) { this.loose.step(this.world, this.around); this.world.step(); }
    return this;
  }
}
const hill = (height: (x: number) => number): Density => (x, y) => ISO_LEVEL + (height(x) - y) * 0.4;
const flat = hill(() => 0);
const stone = () => RAPIER.ColliderDesc.ball(0.2);
const log = () => RAPIER.ColliderDesc.cylinder(1.2, 0.2);
const stick = () => RAPIER.ColliderDesc.capsule(0.43, 0.045);
/** How far a body's long side is from lying flat (0) or upright (1). */
const upright = (b: RAPIER.RigidBody) => { const q = b.rotation(); return Math.abs(1 - 2 * (q.x * q.x + q.z * q.z)); };

describe('land beyond the solid ground', () => {
  beforeAll(async () => { await RAPIER.init(); });

  it('holds up what is thrown onto it, and it comes to rest', () => {
    const s = new Scene(flat), b = s.add('stone', stone(), 6, 24);
    s.run(20);
    expect(b.isSleeping()).toBe(true);
    expect(b.translation().y).toBeCloseTo(0.2, 1);
    expect(b.translation().x).toBeGreaterThan(12);
    expect(b.translation().x).toBeLessThan(60);
  });

  it('a hillside too: it ends in the hollow, on the ground', () => {
    const height = (x: number) => 0.005 * (x - 30) ** 2, s = new Scene(hill(height)), b = s.add('stone', stone(), 6, 24);
    s.run(25);
    const t = b.translation();
    expect(Math.abs(t.y - 0.2 - height(t.x))).toBeLessThan(0.15);
    expect(Math.abs(t.x - 30)).toBeLessThan(12);
  });

  it('a thrown stick ends lying down, not on end or half in the ground', () => {
    for (const tilt of [0.1, 0.6, 1.2, 2, 2.9]) {
      const s = new Scene(flat), b = s.add('stick', stick(), 5, 14, tilt);
      b.setAngvel({ x: 0, y: 0, z: -9 }, true);
      s.run(12);
      expect(b.isSleeping()).toBe(true);
      expect(upright(b)).toBeLessThan(0.1);
      expect(b.translation().y).toBeCloseTo(0.045, 1);
    }
  });

  it('a hole in the sky is a hole, to below the world', () => {
    const s = new Scene(() => 0), b = s.add('pickaxe', stick(), 6, 5);
    s.run(6);
    expect(b.translation().y).toBeLessThan(-100);
  });

  it('waits where the land is not known, and goes on when it is', () => {
    const s = new Scene(flat), b = s.add('log', log(), 20);
    s.at.known = false;
    s.run(5);
    expect(b.translation().y).toBeCloseTo(20, 1);
    s.at.known = true;
    s.run(0.1).ground(true).run(8);
    // Asleep in its old place until its ground stood; then down onto it.
    expect(b.translation().y).toBeLessThan(1.5);
    expect(b.translation().y).toBeGreaterThan(0.1);
  });

  it('what was at rest keeps its place while its solid ground is away', () => {
    const s = new Scene(flat).ground(true);
    const post = s.add('log', log(), 1.2);
    s.run(3);
    const before = post.translation().y;
    s.ground(false).run(10);
    expect(post.translation().y).toBeCloseTo(before, 3);
    expect(upright(post)).toBeGreaterThan(0.999);
    s.ground(true).run(5);
    expect(post.translation().y).toBeCloseTo(before, 1);
    expect(upright(post)).toBeGreaterThan(0.99);
  });

  it('holds what comes down on ground that is known but whose body is not there yet', () => {
    const s = new Scene(flat), b = s.add('log', log(), 3, 6, 1.3);
    s.run(0.8);
    expect(b.translation().y).toBeGreaterThan(0.1);
    s.ground(true).run(4);
    expect(b.translation().y).toBeGreaterThan(0.1);
    expect(b.translation().y).toBeLessThan(0.5);
  });

  it('a floating log keeps its place while the player is far, and floats on when they are back', () => {
    const s = new Scene(hill(() => -5)), b = s.add('log', log(), 4.5, 0, Math.PI / 2);
    s.at.water = 4.5;
    s.run(6);
    const afloat = b.translation().y;
    expect(afloat).toBeGreaterThan(4);
    s.at.near = false;
    s.run(10);
    expect(b.translation().y).toBeCloseTo(afloat, 1);
    s.at.near = true;
    s.run(4);
    expect(b.translation().y).toBeCloseTo(afloat, 0);
    expect(b.isSleeping()).toBe(false);
  });

  it('a log saved on the river bed comes up again', () => {
    const s = new Scene(hill(() => -5)), b = s.add('log', log(), -4.8, 0, Math.PI / 2);
    s.at.water = 4.5;
    s.run(15);
    expect(b.translation().y).toBeGreaterThan(4);
  });
});
