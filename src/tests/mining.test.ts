import { beforeAll, describe, expect, it } from 'vitest';
import { generateLightGrid, getSkyLightConfig, lightSampler } from '@core/lighting/lightPropagation';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { TerrainService, MATERIAL_HARDNESS } from '@features/terrain/logic/terrainService';
import { generateMesh } from '@features/terrain/logic/mesher';
import { BiomeManager, WorldType } from '@features/terrain/logic/BiomeManager';
import { initializeNoise } from '@core/math/noise';
import { TerrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { biteOf, clearOfBody, isSoft, powerIn } from '@features/terrain/logic/digging';
import { LooseBodies, landOf } from '@features/terrain/logic/looseBodies';
import { ISO_LEVEL, WATER_LEVEL } from '@/constants';
import { MaterialType } from '@/types';
import { clearOutgoing, reshape, tiles, type MakeShape } from '@core/physics/staticBodies';
import { Walker } from '@features/player/walker';
import { climbOut, fits } from '@features/player/climbOut';
import { makeMover } from '@features/player/mover';

const dice = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** One chunk of real land, solid the way the game makes it solid, with a body and loose things in it. */
class Mine {
  readonly world = new RAPIER.World({ x: 0, y: -20, z: 0 });
  readonly land = new TerrainRuntime();
  readonly chunk = TerrainService.generateChunk(0, 0);
  readonly ground = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  made = new Map<string, RAPIER.Collider>();
  constructor() { this.land.registerChunk('0,0', 0, 0, this.chunk.density, this.chunk.material); this.build(); this.step(); }
  solid = (x: number, y: number, z: number) => this.land.isSolidAtWorld(x, y, z) === true;
  build(): void {
    const { density, material, metadata } = this.chunk, m = generateMesh(density, material, metadata.wetness, metadata.mossiness);
    const shapes: MakeShape[] = [...tiles(m.positions, m.indices, 8)].map((t) => Object.assign(() => RAPIER.ColliderDesc.trimesh(t.positions, t.indices)!, { id: t.id }));
    this.made = reshape(this.world, this.ground, this.made, shapes);
  }
  step(): void { this.world.step(); clearOutgoing(this.world); }
  top(x: number, z: number): number { let y = 90; while (!this.solid(x, y, z)) y -= 0.05; return y; }
  blow(eye: THREE.Vector3, dir: THREE.Vector3, power: number, fill = false): boolean {
    const hit = this.world.castRay(new RAPIER.Ray(eye, dir), 4.5, true, undefined, undefined, undefined, undefined, (c) => c.parent() === this.ground);
    if (!hit) return false;
    const at = eye.clone().addScaledVector(dir, hit.timeOfImpact), p = (t: number) => at.clone().addScaledVector(dir, t);
    const rock = this.land.getMaterialAtWorld(p(0.3).x, p(0.3).y, p(0.3).z) ?? MaterialType.STONE;
    const bite = fill ? 0.5 : biteOf(power, MATERIAL_HARDNESS[rock] ?? 1, (t) => !this.solid(p(t).x, p(t).y, p(t).z));
    const c = p((fill ? -1 : 1) * (bite - TerrainService.SCOOP_RADIUS));
    return bite > 0 && TerrainService.scoop(this.chunk.density, this.chunk.material, this.chunk.metadata.wetness, c, bite, 0, 0,
      fill ? { material: MaterialType.STONE, keepOff: clearOfBody(eye) } : undefined);
  }
}

beforeAll(async () => {
  await RAPIER.init();
  BiomeManager.reinitialize(1337); initializeNoise(1337); BiomeManager.setWorldType(WorldType.DEFAULT);
});

describe('digging', () => {
  it('there is ground to stand on at every moment, also while it is being swapped', () => {
    const m = new Mine(), x = 16, z = 16, top = m.top(x, z);
    const feel = () => m.world.castRay(new RAPIER.Ray({ x, y: top + 3, z }, { x: 0, y: -1, z: 0 }), 12, true);
    expect(m.blow(new THREE.Vector3(x, top + 1.6, z), new THREE.Vector3(0, -1, 0), 1)).toBe(true);
    const before = new Set(m.made.values());
    m.build();
    expect(feel()).not.toBeNull();
    m.step();
    expect(feel()!.timeOfImpact).toBeGreaterThan(3.3);
    // Only the dug corner is new: what rests elsewhere is not disturbed.
    expect([...m.made.values()].filter((c) => !before.has(c)).length).toBeLessThanOrEqual(4);
  });

  it('a blow goes as deep as it should and hollows nothing out behind the face', () => {
    const m = new Mine();
    for (const [x, z] of [[8.3, 9.4], [16.3, 16.4], [23.3, 12.4], [12.3, 24.4]]) {
      let was = m.top(x, z);
      const start = was;
      for (let k = 0; k < 5; k++) {
        m.blow(new THREE.Vector3(x, was + 1.5, z), new THREE.Vector3(0, -1, 0), 1);
        m.build(); m.step();
        const now = m.top(x, z);
        expect(was - now).toBeGreaterThan(0.03);
        for (let y = now - 0.05; y > now - 0.5; y -= 0.05) expect(m.solid(x, y, z)).toBe(true);
        was = now;
      }
      expect(start - was).toBeGreaterThan(1.2);
    }
  });

  it('hard rock gives way less, and bedrock not at all', () => {
    const rock = () => false;
    expect(biteOf(1, 1, rock)).toBeCloseTo(0.7);
    expect(biteOf(2.3, 1, rock)).toBeGreaterThan(0.8);
    expect(biteOf(1, 0, rock)).toBe(0);
    expect(biteOf(0, 1, rock)).toBe(0);
    // A thin crust before a cave goes in one blow.
    expect(biteOf(1, 1, (d) => d > 0.9)).toBeGreaterThan(1);
  });

  it('a shovel is for soft ground and leaves the rock beside it; a pick is for rock', () => {
    expect(powerIn('soft', 1, MaterialType.STONE)).toBe(0);
    expect(powerIn('soft', 1, MaterialType.ICE)).toBe(0);
    for (const rock of [MaterialType.STONE, MaterialType.OBSIDIAN]) expect(powerIn('rock', 1, rock)).toBe(1);
    for (const soft of [MaterialType.DIRT, MaterialType.SAND, MaterialType.SNOW]) {
      const shovel = biteOf(powerIn('soft', 1, soft), 1, () => false);
      // The strongest pick is still slower than a carved shovel, and a plain one still gets through.
      expect(shovel).toBeGreaterThan(biteOf(powerIn('rock', 9, soft), 1, () => false) * 1.9);
      expect(biteOf(powerIn('rock', 1, soft), 1, () => false)).toBeGreaterThan(0.3);
    }
    // Earth on one side, rock on the other.
    const { density, material } = TerrainService.generateChunk(0, 0), X = 36, Y = density.length / X / X;
    const at = (x: number, y: number, z: number) => x + 2 + (y + 37) * X + (z + 2) * X * Y;
    for (let i = 0; i < density.length; i++) {
      const y = Math.floor(i / X) % Y - 37, x = i % X - 2;
      density[i] = ISO_LEVEL + Math.max(-3, Math.min(3, 0.5 - y)); material[i] = y > 0 ? MaterialType.AIR : x < 16 ? MaterialType.DIRT : MaterialType.STONE;
    }
    const was = density.slice();
    TerrainService.scoop(density, material, undefined, { x: 15.5, y: 0.57, z: 16 }, 0.98, 0, 0, undefined, isSoft);
    expect(density[at(15, 0, 16)]).toBeLessThan(ISO_LEVEL);
    for (let x = 16; x < 19; x++) for (let y = -2; y <= 0; y++) expect(density[at(x, y, 16)]).toBe(was[at(x, y, 16)]);
    TerrainService.scoop(density, material, undefined, { x: 15.5, y: 0.57, z: 16 }, 0.98, 0, 0);
    expect(density[at(16, 0, 16)]).toBeLessThan(was[at(16, 0, 16)]);
  });

  it('a crust of any rock before a cave opens from the front, with no pocket behind the face', () => {
    for (const rock of [MaterialType.DIRT, MaterialType.STONE, MaterialType.GLOW_STONE, MaterialType.OBSIDIAN]) for (const thick of [0.3, 0.5, 0.8]) {
      const { density, material } = TerrainService.generateChunk(0, 0), land = new TerrainRuntime();
      land.registerChunk('0,0', 0, 0, density, material);
      const X = 36, Y = density.length / X / X;
      for (let i = 0; i < density.length; i++) {
        const y = Math.floor(i / X) % Y - 2 - 35, d = Math.min(0 - y, y + thick);
        density[i] = ISO_LEVEL + Math.max(-3, d); material[i] = d > 0 ? rock : MaterialType.AIR;
      }
      const open = (y: number) => !land.isSolidAtWorld(16, y, 16);
      let blows = 0;
      for (; blows < 12; blows++) {
        let face = 1; while (open(face) && face > -thick - 0.5) face -= 0.02;
        if (face <= -thick - 0.4) break;
        const bite = biteOf(1, MATERIAL_HARDNESS[rock], (t) => open(face - t));
        TerrainService.scoop(density, material, undefined, { x: 16, y: face - bite + TerrainService.SCOOP_RADIUS, z: 16 }, bite, 0, 0);
        let now = 1; while (open(now) && now > -thick - 0.5) now -= 0.02;
        expect(face - now).toBeGreaterThan(0.02);
      }
      expect(blows).toBeLessThan(8);
    }
  });

  it('light agrees on both sides of a chunk border, however different the sky over them', () => {
    const a = TerrainService.generateChunk(0, 0), b = TerrainService.generateChunk(1, 0), sky = getSkyLightConfig(0.5), X = 36;
    // A shaft open to the sky on one side of the border, a gallery under a roof on the other.
    for (const [c, dx] of [[a, 0], [b, 32]] as const) for (let z = 0; z < X; z++) for (let y = 0; y < c.density.length / X / X; y++) for (let x = 0; x < X; x++) {
      const wx = x - 2 + dx, open = y > 60 || (wx < 32 && wx > 24 && y > 30) || (wx >= 32 && wx < 44 && y > 30 && y < 38);
      c.density[x + y * X + z * X * (c.density.length / X / X)] = open ? 0 : 1;
    }
    const la = lightSampler(generateLightGrid(a.density, [], sky), a.density, sky), lb = lightSampler(generateLightGrid(b.density, [], sky), b.density, sky);
    let worst = 0, step = 0;
    for (let y = 20; y < 80; y += 1.3) for (let z = 0; z <= 32; z += 1.7) worst = Math.max(worst, Math.abs(la(32, y, z)[0] - lb(0, y, z)[0]));
    for (let x = 26; x < 32; x += 0.25) step = Math.max(step, Math.abs(la(x, 34, 16)[0] - la(x + 0.25, 34, 16)[0]));
    expect(worst).toBeLessThan(1e-6);
    expect(step).toBeLessThan(0.2);
    expect(la(28, 34, 16)[0]).toBeGreaterThan(0.6);
    expect(lb(8, 34, 16)[0]).toBeLessThan(0.3);
  });

  it('a glowing plant by a chunk border lights the ground right up to it', () => {
    const { density } = TerrainService.generateChunk(0, 0), sky = getSkyLightConfig(0.5), X = 36, Y = density.length / X / X;
    for (let i = 0; i < density.length; i++) { const y = Math.floor(i / X) % Y; density[i] = y > 30 && y < 38 ? 0 : 1; }
    for (const [x, z, bx, bz] of [[29, 16, 32, 16], [3, 16, 0, 16], [16, 29, 16, 32], [29, 29, 32, 32]]) {
      const lamp = { x, y: 34 - 35, z, r: 0, g: 0.9, b: 1, intensity: 0.8, radius: 12 };
      const light = lightSampler(generateLightGrid(density, [lamp], sky), density, sky, [lamp]);
      expect(light(x, 32, z)[2]).toBeGreaterThan(0.4);
      for (let t = 0; t <= 1; t += 0.1) expect(light(x + (bx - x) * t, 32, z + (bz - z) * t)[2]).toBeGreaterThan(light(x, 32, z)[2] * 0.6);
    }
  });

  // name, frames a second, frames until the ground follows, share of blows that set rock down, tool
  it.each([['calm', 60, 1, 0, 1], ['slow', 18, 6, 0, 1], ['strong tool', 60, 10, 0, 2.3], ['filling too', 60, 10, 0.4, 1], ['filling, slow', 15, 4, 0.4, 1]] as const)(
    'nobody and nothing is lost in the rock: %s', (_name, fps, lag, fill, power) => {
      for (let run = 1; run <= 2; run++) {
        const rand = dice(run), m = new Mine(), top = m.top(16, 16), walker = new Walker(9);
        walker.place(16, top + 1.2, 16);
        const body = m.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(16, top + 1.2, 16));
        const shape = m.world.createCollider(RAPIER.ColliderDesc.capsule(0.4, 0.4), body);
        const mover = makeMover(m.world, RAPIER, walker, () => ({ body, shape }));
        const loose = new LooseBodies();
        const around = { ...landOf(m.land, () => 0), solid: () => true, near: () => true, water: () => ({ surface: null, vx: 0, vz: 0 }), waterLevel: WATER_LEVEL };
        const things = Array.from({ length: 12 }, (_, i) => {
          const b = m.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(12 + rand() * 8, top + 3, 12 + rand() * 8).setCcdEnabled(true));
          b.userData = { type: 'log' };
          m.world.createCollider(i % 3 === 0 ? RAPIER.ColliderDesc.ball(0.15) : i % 3 === 1 ? RAPIER.ColliderDesc.capsule(0.43, 0.045) : RAPIER.ColliderDesc.cuboid(0.14, 0.6, 0.03), b);
          return b;
        });
        let due = -1, heading = rand() * 6.28, buried = 0, wedged = 0, longest = 0;
        const frame = (walk: number, jump: boolean) => {
          const { x, y, z } = walker.at;
          walker.step(1 / fps, { x: Math.cos(heading) * walk, z: Math.sin(heading) * walk, speed: 5, jump }, mover.move);
          body.setTranslation(walker.at, true);
          for (let q = 0; q < Math.round(60 / fps); q++) { loose.step(m.world, around); m.step(); }
          if (due >= 0 && due-- === 0) m.build();
          buried = m.solid(walker.at.x, walker.at.y, walker.at.z) ? buried + 1 / fps : 0;
          longest = Math.max(longest, buried);
          if (buried > 0.1) { const o = climbOut(walker.at, m.solid); walker.place(o.x, o.y, o.z); buried = 0; }
          wedged = !walker.grounded && walker.at.distanceTo(new THREE.Vector3(x, y, z)) < 0.002 ? wedged + 1 / fps : 0;
          expect(wedged).toBeLessThan(0.3);
          expect(walker.at.y).toBeGreaterThan(-35);
        };
        for (let k = 0; k < 90; k++) {
          if (k % 14 === 13) heading += (rand() - 0.5) * 2.5;
          const pitch = -1.3 + rand() * 1.5, a = heading + (rand() - 0.5) * 0.8, eye = walker.at.clone().add(new THREE.Vector3(0, 0.75, 0));
          if (m.blow(eye, new THREE.Vector3(Math.cos(a) * Math.cos(pitch), Math.sin(pitch), Math.sin(a) * Math.cos(pitch)), power, rand() < fill) && due < 0) due = lag;
          for (let i = 0; i < 24 * fps / 60; i++) frame(k % 3 ? 0.9 : 0, i === 2 && k % 4 === 0);
          if (Math.abs(walker.at.x - 16) > 11 || Math.abs(walker.at.z - 16) > 11) heading = Math.atan2(16 - walker.at.z, 16 - walker.at.x);
        }
        for (let i = 0; i < fps * 2; i++) frame(0, false);
        expect(longest).toBeLessThan(0.25);
        for (const b of things) {
          const t = b.translation();
          if (t.x < 1 || t.x > 31 || t.z < 1 || t.z > 31) continue;
          expect(t.y).toBeGreaterThan(-35);
          expect([0, 0.15, 0.3].every((h) => (m.land.densityAtWorld(t.x, t.y + h, t.z) ?? 0) > ISO_LEVEL)).toBe(false);
        }
        mover.free(); m.world.free();
      }
    }, 120_000);

  it('a buried body is let out into the passage beside it, not lifted to the meadow above', () => {
    const passage = (x: number, y: number) => y < 40 && !(Math.abs(y - 10) < 1.2 && Math.abs(x) < 1.2);
    const out = climbOut(new THREE.Vector3(1.6, 10, 0), passage);
    expect(out.y).toBeLessThan(12);
    expect(fits(out.x, out.y, out.z, passage)).toBe(true);
  });
});
