import { isTorch } from '@features/making/makings';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useRapier } from '@react-three/rapier';
import { DOUSING_RAIN, useWeatherStore } from '@/state/WeatherStore';
import { usePhysicsItemStore } from '@/state/PhysicsItemStore';
import { liesAt } from '@/state/physicsItemBodies';
import { useWorldStore } from '@/state/WorldStore';
import { useGroveStore } from '@/state/GroveStore';
import { ItemType } from '@/types';
import { isSheltered } from '@features/environment/logic/shelter';
import { emitImpact } from '@features/interaction/components/ImpactFX';
import { terrainRuntime } from '@features/terrain/logic/TerrainRuntime';
import { burners } from '@features/air/burners';
import { audioManager } from '@core/audio/AudioManager';

/**
 * Rain puts out fires and torches that have no cover.
 *
 * Once a second during rain, every campfire and placed torch without a roof
 * of logs/planks or rock above it gathers exposure; after EXPOSURE_TO_DOUSE
 * seconds in the open it goes out with a hiss and a puff of steam. A fire
 * leaves its sticks and stone (rebuild it under a roof); a torch leaves a
 * plain stick. Covered ones keep burning: that is what shelter is for.
 * One that stands in water goes out at once; a torch coated with resin minds
 * only that.
 */
const EXPOSURE_TO_DOUSE = 25;
const RECHECK_COVER_S = 8;
const TELL_RADIUS = 30;

export const DousingDirector: React.FC = () => {
  const { world, rapier } = useRapier();
  const { camera } = useThree();
  const exposure = useRef(new Map<string, number>());
  const cover = useRef(new Map<string, { sheltered: boolean; at: number }>());
  const acc = useRef(0);
  const lastTold = useRef(-1e9);

  useEffect(() => () => { exposure.current.clear(); cover.current.clear(); }, []);

  useFrame((state, delta) => {
    acc.current += delta;
    if (acc.current < 1) return;
    const dt = acc.current;
    acc.current = 0;
    const raining = useWeatherStore.getState().rain >= DOUSING_RAIN;
    const now = state.clock.elapsedTime;

    /** `flame`: where it burns, which is what must stay out of the water. */
    const burning: { id: string; kind: 'fire' | 'torch'; /** Coated with resin: only the river puts it out. */ pitch?: boolean; p: THREE.Vector3; flame: THREE.Vector3 }[] = [];
    for (const it of usePhysicsItemStore.getState().items) {
      if (it.type !== ItemType.FIRE) continue;
      // Where it sits now: it follows the ground it stands on, the record does not.
      const at = liesAt(it);
      const p = new THREE.Vector3(at.x, at.y, at.z);
      burning.push({ id: it.id, kind: 'fire', p, flame: new THREE.Vector3(0, 0.1, 0).add(p) });
    }
    for (const e of useWorldStore.getState().entities.values()) {
      if (!isTorch(e.type) || !e.position) continue;
      const flame = new THREE.Vector3(0, 0.53, 0);
      if (e.rotation) flame.applyQuaternion(e.rotation);
      burning.push({ id: e.id, kind: 'torch', pitch: e.type === ItemType.PITCH, p: e.position.clone(), flame: flame.add(e.position) });
    }

    const alive = new Set(burning.map((b) => b.id));
    for (const id of exposure.current.keys()) if (!alive.has(id)) exposure.current.delete(id);

    for (const b of burning) {
      // Far off, where the land is not there, nobody can say what is over it: it burns on.
      if (!terrainRuntime.knows(b.p.x, b.p.z)) continue;
      let c = cover.current.get(b.id);
      if (!c || now - c.at > RECHECK_COVER_S) {
        c = { sheltered: isSheltered(world, rapier, b.p.x, b.p.y + 0.4, b.p.z, 14), at: now };
        cover.current.set(b.id, c);
      }
      const prev = exposure.current.get(b.id) ?? 0;
      const wet = terrainRuntime.depthOfEye(b.flame.x, b.flame.y, b.flame.z) > 0;
      const next = wet ? EXPOSURE_TO_DOUSE : raining && !c.sheltered && !b.pitch ? prev + dt : Math.max(0, prev - dt * 0.5);
      exposure.current.set(b.id, next);
      // It smokes and steams more, and burns lower, the nearer it is to going out.
      if (b.kind === 'fire') burners.rainOn(b.id, next / EXPOSURE_TO_DOUSE);
      if (next < EXPOSURE_TO_DOUSE) continue;

      // Doused.
      exposure.current.delete(b.id);
      cover.current.delete(b.id);
      const physics = usePhysicsItemStore.getState();
      if (b.kind === 'fire') {
        physics.removeItem(b.id);
        useWorldStore.getState().removeEntity(b.id);
        physics.spawnItem(ItemType.STICK, [b.p.x + 0.2, b.p.y + 0.4, b.p.z], [0, 0, 0]);
        physics.spawnItem(ItemType.STICK, [b.p.x - 0.2, b.p.y + 0.4, b.p.z + 0.1], [0, 0, 0]);
        physics.spawnItem(ItemType.STONE, [b.p.x, b.p.y + 0.5, b.p.z - 0.2], [0, 0, 0]);
      } else {
        useWorldStore.getState().removeEntity(b.id);
        physics.spawnItem(ItemType.STICK, [b.p.x, b.p.y + 0.3, b.p.z], [0, 0, 0]);
      }
      if (b.kind === 'fire') { burners.puff(b.p.x, b.p.y + 0.02, b.p.z, 1.6, 0.5, 5, 0.42); burners.puff(b.p.x, b.p.y - 0.05, b.p.z, 0.12, 0.3, 14, 0.2); }
      else burners.puff(b.flame.x, b.flame.y, b.flame.z, 0.7, 0.35, 2.5, 0.12);
      emitImpact({ position: b.p.clone().add(new THREE.Vector3(0, 0.3, 0)), direction: new THREE.Vector3(0, 1, 0), kind: 'sand', color: '#9a9690', strength: 2.2, floorY: b.p.y });
      const dist = camera.position.distanceTo(b.p);
      if (dist < TELL_RADIUS) {
        audioManager.ambience?.hiss(Math.max(0.3, 1 - dist / TELL_RADIUS));
        if (now - lastTold.current > 20) {
          lastTold.current = now;
          useGroveStore.getState().announce({ kind: 'discovery', title: `The ${wet ? 'water' : 'rain'} put out a ${b.kind}`, detail: wet ? 'Fire wants dry ground' : 'A roof keeps a flame alive' });
        }
      }
    }
  });

  return null;
};
