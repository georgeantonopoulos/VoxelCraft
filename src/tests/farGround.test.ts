import { beforeAll, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { ISO_LEVEL } from '@/constants';
import type { Density } from '@features/terrain/logic/farGround';
import { backOnTop, landOf, LooseBodies, type Surroundings } from '@features/terrain/logic/looseBodies';
import { TerrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { CHUNK_SIZE_XZ, MESH_Y_OFFSET, PAD, TOTAL_SIZE_XZ, TOTAL_SIZE_Y } from '@/constants';

/** A world of loose things: the land (height, or null: nothing there), where it is solid, known and near can all change while it runs. */
class Scene {
  readonly world = new RAPIER.World({ x: 0, y: -20, z: 0 });
  readonly loose = new LooseBodies();
  readonly at = { solid: false, known: true, near: true, water: null as number | null };
  private slab: RAPIER.RigidBody | null = null;
  constructor(private readonly land: Density) {}

  building = false;
  readonly around: Surroundings & { waterLevel: number } = {
    building: () => this.building,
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

  it('a stick across a slope is soon held by the grass, a stone rolls on and one that tips over is not stopped half way', () => {
    // The slope is a pull to the side: 17 degrees of it.
    const sloped = () => { const s = new Scene(flat).ground(true); s.around.waterLevel = -50; s.world.gravity = { x: 0, y: -19, z: 6 }; return s; };
    const s = sloped(), lying = s.add('stick', stick(), 0.1, 0, Math.PI / 2); lying.setAngularDamping(12); s.run(6);
    expect(lying.translation().z).toBeGreaterThan(0.1); expect(lying.translation().z).toBeLessThan(2.5); expect(lying.isSleeping()).toBe(true);
    const r = sloped(), round = r.add('stone', stone(), 0.25); round.setAngularDamping(1.6); r.run(6); expect(round.translation().z).toBeGreaterThan(5);
    const t = new Scene(flat).ground(true); t.around.waterLevel = -50; const tips = t.add('stick', stick(), 0.5, 0, 0.12); tips.setAngularDamping(12); t.run(6); expect(upright(tips)).toBeLessThan(0.1);
  });
  it('a stick that rolls over an edge falls, wherever it began to roll', () => {
    for (const pull of [2, 3.4, 6]) for (let from = 0.1; from < 2; from += 0.05) {
      const s = new Scene(flat); s.at.solid = true; s.around.waterLevel = -50; s.world.gravity = { x: 0, y: -19, z: pull };
      const shelf = s.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, 1, -5)); s.world.createCollider(RAPIER.ColliderDesc.cuboid(5, 1, 5), shelf);
      const rolling = s.add('stick', stick(), 2.05, 0, Math.PI / 2); rolling.setTranslation({ x: 0, y: 2.05, z: -from }, true); rolling.setAngularDamping(12); s.run(8);
      const { y, z } = rolling.translation(); expect(z < 0.045 || y < 1, `pull ${pull}, from ${from.toFixed(2)}: at ${y.toFixed(2)} ${z.toFixed(2)}`).toBe(true);
    }
  });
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

  it('is not lost when its land is unloaded under it, afloat or flying', () => {
    // The real store of the land: a chunk with its bed at -5, taken away and brought back as the game does.
    const runtime = new TerrainRuntime(), density = new Float32Array(TOTAL_SIZE_XZ * TOTAL_SIZE_Y * TOTAL_SIZE_XZ), material = new Uint8Array(density.length);
    for (let z = 0; z < TOTAL_SIZE_XZ; z++) for (let y = 0; y < TOTAL_SIZE_Y; y++) for (let x = 0; x < TOTAL_SIZE_XZ; x++) {
      density[x + y * TOTAL_SIZE_XZ + z * TOTAL_SIZE_XZ * TOTAL_SIZE_Y] = ISO_LEVEL + (-5 - (y - PAD + MESH_Y_OFFSET)) * 0.4;
    }
    const s = new Scene(flat), land = landOf(runtime, () => -5), half = CHUNK_SIZE_XZ / 2;
    s.around.known = land.known; s.around.density = land.density;
    s.around.water = (x, z) => ({ surface: runtime.knows(x, z) ? 4.5 : null, vx: 0, vz: 0 });
    const load = (there: boolean) => { if (there) runtime.registerChunk('0,0', 0, 0, density, material); else runtime.unregisterChunk('0,0'); };
    load(true);
    const log_ = s.add('log', log(), 4.5, 0, Math.PI / 2), flying = s.add('stone', stone(), 40, 3);
    log_.setTranslation({ x: half, y: 4.5, z: half }, true); flying.setTranslation({ x: half, y: 40, z: half }, true);
    s.run(0.5);
    s.at.near = false; load(false); s.run(12);
    expect(log_.translation().y).toBeGreaterThan(4);
    expect(flying.translation().y).toBeGreaterThan(20);
    s.at.near = true; load(true); s.run(12);
    expect(log_.translation().y).toBeGreaterThan(4);
    expect(flying.translation().y).toBeCloseTo(-4.8, 0);
  });

  it('a stick thrown up under a roof does not come out on top of it', () => {
    // A cave from 0 to 3, five metres of rock over it.
    const cave: Density = (_x, y) => ISO_LEVEL + Math.max(-1, Math.min(1, (y < 1.5 ? -y : y < 6 ? y - 3 : 8 - y) * 0.4));
    const s = new Scene(cave), b = s.add('stick', stick(), 1.5, 3, 0.2);
    b.setLinvel({ x: 3, y: 9, z: 0 }, true);
    let highest = 0;
    for (let i = 0; i < 100; i++) { s.run(0.05); highest = Math.max(highest, b.translation().y); }
    expect(highest).toBeLessThan(4);
    expect(b.translation().y).toBeLessThan(0.6);
  });

  it('a load set down on solid ground falls at once, whatever is still being built', () => {
    const s = new Scene(flat).ground(true), b = s.add('log', log(), 2, 0, Math.PI / 2);
    s.building = true;
    s.run(2);
    expect(b.translation().y).toBeLessThan(0.4);
  });

  it('what is under everything is told of, and only that', () => {
    const s = new Scene(() => 0), b = s.add('log', log(), -50, 0, Math.PI / 2), lost: number[] = [];
    s.around.lost = (body) => { lost.push(body.translation().y); };
    b.setLinvel({ x: 0, y: -1, z: 0 }, true);
    s.run(0.5); expect(lost).toEqual([]);
    s.run(3); expect(lost.length).toBeGreaterThan(0);
    expect(Math.max(...lost)).toBeLessThan(-60);
  });

  it('a log under a hill the player raised is put back on the hill, and stays', () => {
    const raised: Density = (_x, y) => ISO_LEVEL + Math.max(-1, Math.min(1, (4 - y) * 0.4));
    const s = new Scene(raised), b = s.add('log', log(), -65, 0, Math.PI / 2);
    let times = 0;
    b.setLinvel({ x: 0, y: -1, z: 0 }, true);
    s.around.lost = (body) => { times++; backOnTop(body, { densityAtWorld: (x, y, z) => raised(x, y, z) }, () => 0); };
    s.run(10);
    expect(times).toBe(1);
    expect(b.translation().y).toBeGreaterThan(3.9);
    expect(b.translation().y).toBeLessThan(4.6);
  });

  it('land that is not loaded gives the height it was made with', () => {
    const s = new Scene(flat), b = s.add('log', log(), -65);
    backOnTop(b, { densityAtWorld: () => null }, () => 12);
    expect(b.translation().y).toBeCloseTo(13, 3);
  });

  it('what lay there when the world was loaded waits until all that may hold it is solid', () => {
    const s = new Scene(flat), b = s.add('log', log(), 2, 0, Math.PI / 2);
    s.building = true;
    s.run(0.5);
    s.ground(true);
    s.run(2);
    expect(b.translation().y).toBeCloseTo(2, 2);
    s.building = false;
    s.run(3);
    expect(b.translation().y).toBeLessThan(0.4);
  });

  it('a log saved on the river bed comes up again', () => {
    const s = new Scene(hill(() => -5)), b = s.add('log', log(), -4.8, 0, Math.PI / 2);
    s.at.water = 4.5;
    s.run(15);
    expect(b.translation().y).toBeGreaterThan(4);
  });
});
