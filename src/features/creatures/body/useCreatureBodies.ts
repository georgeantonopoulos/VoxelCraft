import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { playerState } from '@core/player/PlayerState';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import type { Agent, WildlifeWorld } from '../wildlife/wildlifeSim';
import { CreatureBody, loadCreatureFile } from './creatureBody';
import { groundAtlas } from '@features/terrain/logic/groundAtlas';
import { Pose, writeBones, type Stand } from './pose';
import { Walker } from './walker';
import { madeYoung } from './young';
import { SPECIES, type Species, type SpeciesName } from './species';

/** Beyond this land has no body for the physics; the height map there may be half a metre off, which feet show. */
const NEAR = 48;

interface Body { species: Species; body: CreatureBody }
/** Animals drawn together: a group of the simulation, or the guide on its own. */
interface Drawn { state: string; members: Agent[] }

const loadColours = (url: string): Promise<THREE.Texture> => new THREE.TextureLoader().loadAsync(url).then((t) => {
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
});

/** The bodies of all wildlife: loads each species' files and draws the simulation's agents with them. */
export const useCreatureBodies = () => {
  const bodies = useMemo(() => {
    const root = new THREE.Group();
    const ready = new Map<string, Body>();
    const poses = new WeakMap<Agent, Pose>();
    const walkers = new WeakMap<Agent, Walker>();
    const settled = new WeakMap<Agent, number>();
    const stands = new WeakMap<Agent, Stand>();
    const watch = { distance: 0, angle: 0, up: 0 }, other = { distance: 0, angle: 0, up: 0 };
    let time = 0;

    /** Loads them; the answer takes them away again. (React may do both more than once.) */
    const start = () => {
      let gone = false;
      for (const [name, species] of Object.entries(SPECIES) as [SpeciesName, Species][]) {
        Promise.all([loadCreatureFile(species.file), loadColours(species.colours)]).then(([file, colours]) => {
          if (gone) { colours.dispose(); return; }
          const body = new CreatureBody(species.young ? madeYoung(file, species.young) : file, colours, species.capacity, sharedUniforms, species.look);
          body.mesh.name = `creature-${name}`;
          ready.set(name, { species, body });
          root.add(body.mesh);
        }).catch((e) => console.error(`[creatures] ${name}`, e));
      }
      return () => {
        gone = true;
        for (const { body } of ready.values()) { root.remove(body.mesh); body.dispose(); }
        ready.clear();
      };
    };

    const angle = (a: Agent, dx: number, dz: number): number => { const off = Math.atan2(dx, dz) - a.yaw; return Math.atan2(Math.sin(off), Math.cos(off)); };
    // Close by the ground is the one the physics feels, further off the one the land is made from.
    const here: { world?: WildlifeWorld; near: boolean; y: number } = { near: false, y: 0 };
    const ground = (x: number, z: number, about = here.y): number => {
      const world = here.world!;
      if (!here.near || !world.surfaceAt) return world.groundAt(x, z);
      let y = world.surfaceAt(x, z, about) ?? (about === here.y ? null : world.surfaceAt(x, z, here.y));
      // Far below what lies around it: a ray may slip between two triangles of the land and find a cave. A hand's breadth on it does not.
      if (y !== null && y < about - 0.6) y = Math.max(y, world.surfaceAt(x + 0.05, z + 0.03, about) ?? y);
      return y ?? world.groundAt(x, z);
    };
    /** What a bird knows of the ground is its height metre by metre; on a crooked slope it would sit a hand's breadth above the grass. Close by it is drawn on the ground itself. */
    const onGround = (a: Agent, distance: number, dt: number, world: WildlifeWorld): number => {
      const has = settled.get(a) ?? 0, known = a.sat && !a.spot?.high && distance < NEAR ? world.groundAt(a.x, a.z) : null;
      const felt = known === null ? null : world.surfaceAt?.(a.x, a.z, known) ?? null, want = felt === null || Math.abs(felt - known!) > 0.6 ? 0 : felt - known!;
      if (has === 0 && want === 0) return 0;
      const now = has + Math.max(-0.8 * dt, Math.min(0.8 * dt, want - has));
      settled.set(a, now);
      return now;
    };
    const turn = new THREE.Euler();
    /** Who stands nearest to it, whatever it is. */
    const nearestTo = (a: Agent, groups: Drawn[]): typeof other => {
      other.distance = 1e9;
      for (const g of groups) for (const b of g.members) {
        const d = b === a || !b.species ? 1e9 : Math.hypot(b.x - a.x, b.z - a.z);
        if (d < other.distance) { other.distance = d; other.angle = angle(a, b.x - a.x, b.z - a.z); other.up = b.y - a.y; }
      }
      return other;
    };

    const draw = (groups: Drawn[], dt: number, world: WildlifeWorld) => {
      time += dt;
      const rain = Math.max(sharedUniforms.uRain.value, sharedUniforms.uSnowfall.value);
      for (const { body } of ready.values()) body.begin();
      for (const g of groups) for (const a of g.members) {
        const found = a.species ? ready.get(a.species) : undefined;
        if (!found) continue;
        const { species, body } = found;
        let pose = poses.get(a);
        if (!pose) poses.set(a, pose = new Pose(body.file));
        const dx = playerState.x - a.x, dz = playerState.z - a.z, distance = Math.hypot(dx, dz);
        const speed = Math.hypot(a.vx, a.vz), size = species.size[0] + (species.size[1] - species.size[0]) * a.seed;
        let walker: Walker | undefined;
        if (species.frame) {
          walker = walkers.get(a);
          if (!walker) walkers.set(a, walker = new Walker(body.file, species.frame, a.seed));
          here.world = world; here.near = distance < NEAR; here.y = a.y;
          walker.step(a, dt, size, ground);
        }
        watch.distance = distance; watch.angle = angle(a, dx, dz); watch.up = playerState.y - a.y - 0.6;
        species.move(pose, { agent: a, state: a.acts ?? g.state, dt, time, speed, watch, other: walker && nearestTo(a, groups), rain, walker });

        if (species.lives === 'water') body.add(pose, { x: a.x, y: a.y, z: a.z, yaw: a.yaw, size, pitch: a.pitch, afloat: true }, distance, a.seed);
        else if (species.lives === 'air') body.add(pose, { x: a.x, y: a.y + onGround(a, distance, dt, world), z: a.z, yaw: a.yaw, size, pitch: a.pitch, roll: a.roll, afloat: !a.sat || a.spot?.high, bare: 1 - groundAtlas.grass(a.x, a.z) }, distance, a.seed);
        else if (walker) { const stand = walker.carry(pose); stand.bare = 1 - groundAtlas.grass(a.x, a.z); body.add(pose, stand, distance, a.seed); if (a.bites) stands.set(a, { ...stand }); }
      }
      for (const { body } of ready.values()) body.end();
    };

    /** Where the tip of a bird's beak was drawn this frame, in the world. */
    const beakOf = (a: Agent, out: THREE.Vector3): THREE.Vector3 | null => {
      const pose = poses.get(a), head = pose?.place('head'), beak = pose?.place('beak.T'), species = a.species ? ready.get(a.species)?.species : undefined;
      if (!head || !beak || !species) return null;
      const [x, y, z] = beak.map((n, i) => n + (n - head[i]) * 0.35), size = species.size[0] + (species.size[1] - species.size[0]) * a.seed;
      return out.set(x, y, z).multiplyScalar(size).applyEuler(turn.set(-a.pitch, a.yaw, 0, 'YXZ')).add(a as unknown as THREE.Vector3);
    };

    let bones = new Float32Array(0);
    const m4 = new THREE.Matrix4(), size3 = new THREE.Vector3();
    /** Puts a thing between the teeth of whoever carries it, as it was drawn this frame. False: it is not drawn. */
    const inMouth = (a: Agent, thing: THREE.Object3D): boolean => {
      const pose = poses.get(a), stand = stands.get(a), at = a.species ? ready.get(a.species)?.species.mouth : undefined;
      if (!pose || !stand || !at) return false;
      const { file } = pose, i = pose.bone('b_Head') * 12;
      if (bones.length < file.bones.length * 12) bones = new Float32Array(file.bones.length * 12);
      writeBones(file, pose.now, stand, bones, 0);
      m4.set(bones[i], bones[i + 1], bones[i + 2], bones[i + 3], bones[i + 4], bones[i + 5], bones[i + 6], bones[i + 7], bones[i + 8], bones[i + 9], bones[i + 10], bones[i + 11], 0, 0, 0, 1);
      m4.decompose(thing.position, thing.quaternion, size3);
      thing.position.set(...at).applyMatrix4(m4);
      return true;
    };

    return { root, draw, start, beakOf, inMouth };
  }, []);
  useEffect(() => bodies.start(), [bodies]);
  return bodies;
};
