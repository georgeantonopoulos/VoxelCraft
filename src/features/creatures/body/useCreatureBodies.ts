import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { playerState } from '@core/player/PlayerState';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import type { Agent, WildlifeWorld } from '../wildlife/wildlifeSim';
import { CreatureBody, loadCreatureFile } from './creatureBody';
import { Pose } from './pose';
import { SPECIES, type Species, type SpeciesName } from './species';

/** Beyond this the ground's shape under an animal is not worth asking the physics for. */
const NEAR = 24;
const { clamp } = THREE.MathUtils;

interface Body { species: Species; body: CreatureBody }
/** Animals drawn together: a group of the simulation, or the guide on its own. */
interface Drawn { state: string; members: Agent[] }
interface Slope { rise: number; lean: number; y: number }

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
    const slopes = new WeakMap<Agent, Slope>();
    let time = 0;

    /** Loads them; the answer takes them away again. (React may do both more than once.) */
    const start = () => {
      let gone = false;
      for (const [name, species] of Object.entries(SPECIES) as [SpeciesName, Species][]) {
        Promise.all([loadCreatureFile(species.file), loadColours(species.colours)]).then(([file, colours]) => {
          if (gone) { colours.dispose(); return; }
          const body = new CreatureBody(file, colours, species.capacity, sharedUniforms, species.look);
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

    /** The ground under its feet, eased: height, rise ahead and lean to its left. */
    const footing = (a: Agent, size: number, speed: number, distance: number, dt: number, world: WildlifeWorld): Slope => {
      const at = (x: number, z: number) => (distance < NEAR ? world.surfaceAt?.(x, z, a.y) : null) ?? world.groundAt(x, z);
      const r = 0.45 * size, fx = Math.sin(a.yaw) * r, fz = Math.cos(a.yaw) * r;
      const front = at(a.x + fx, a.z + fz), back = at(a.x - fx, a.z - fz);
      const left = at(a.x + fz * 0.5, a.z - fx * 0.5), right = at(a.x - fz * 0.5, a.z + fx * 0.5);
      const rise = clamp((front - back) / (2 * r), -0.8, 0.8), lean = clamp((left - right) / r, -0.5, 0.5), y = (front + back) / 2;
      let s = slopes.get(a);
      if (!s) slopes.set(a, s = { rise, lean, y });
      const k = 1 - Math.exp(-dt * (4 + speed * 2));
      s.rise += (rise - s.rise) * k;
      s.lean += (lean - s.lean) * k;
      s.y += (y - s.y) * Math.min(1, k * 2);
      if (s.y < y - 0.02) s.y = y - 0.02; // running uphill, never into the ground
      return s;
    };

    const draw = (groups: Drawn[], dt: number, world: WildlifeWorld) => {
      time += dt;
      for (const { body } of ready.values()) body.begin();
      for (const g of groups) for (const a of g.members) {
        const found = a.species ? ready.get(a.species) : undefined;
        if (!found) continue;
        const { species, body } = found;
        let pose = poses.get(a);
        if (!pose) poses.set(a, pose = new Pose(body.file));
        const dx = playerState.x - a.x, dz = playerState.z - a.z, distance = Math.hypot(dx, dz);
        const off = Math.atan2(dx, dz) - a.yaw;
        const speed = Math.hypot(a.vx, a.vz);
        species.move(pose, { agent: a, state: g.state, dt, time, speed, watch: { distance, angle: Math.atan2(Math.sin(off), Math.cos(off)), up: playerState.y - a.y - 0.6 } });

        const size = species.size[0] + (species.size[1] - species.size[0]) * a.seed;
        if (species.lives === 'water') body.add(pose, { x: a.x, y: a.y, z: a.z, yaw: a.yaw, size, pitch: a.pitch, afloat: true }, distance);
        else if (species.lives === 'air') body.add(pose, { x: a.x, y: a.y, z: a.z, yaw: a.yaw, size, pitch: a.pitch, roll: a.roll, afloat: !a.sat || a.spot?.high }, distance);
        else {
          const s = footing(a, size, speed, distance, dt, world);
          body.add(pose, { x: a.x, y: s.y + (a.air ?? 0), z: a.z, yaw: a.yaw, size, rise: s.rise, lean: s.lean, pitch: a.pitch, afloat: (a.air ?? 0) > 0.05 }, distance);
        }
      }
      for (const { body } of ready.values()) body.end();
    };

    return { root, draw, start };
  }, []);
  useEffect(() => bodies.start(), [bodies]);
  return bodies;
};
