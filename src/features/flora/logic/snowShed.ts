import * as THREE from 'three';
import { winterAt } from '@features/terrain/logic/winterMap';
import { emitImpact } from '@features/interaction/components/ImpactFX';

/**
 * Snow that comes down from the boughs when a tree is struck, falls, or is
 * pushed past. A tree gives half of what it still has loose each time, and has
 * gathered as much again after some minutes. Nothing of it is saved.
 */
export const SHED = { share: 0.5, again: 240, least: 0.12 } as const;

const given = new Map<string, { left: number; at: number }>();

/** How much comes loose (0..1) of the tree standing there. `now` in seconds. */
export const looseSnow = (x: number, z: number, now: number): number => {
  const key = `${Math.round(x)},${Math.round(z)}`, was = given.get(key);
  const has = was ? Math.min(1, was.left + (now - was.at) / SHED.again) : 1, comes = has * SHED.share;
  if (comes < SHED.least) return 0;
  if (given.size > 200) given.delete(given.keys().next().value!);
  given.set(key, { left: has - comes, at: now });
  return comes;
};

/** `wide`: how far from there it comes down (m), `tufts`: from how many places at most. */
export const shedSnow = (x: number, y: number, z: number, floorY: number, wide: number, tufts: number): void => {
  const winter = winterAt(x, z);
  if (winter < 0.15) return;
  const much = looseSnow(x, z, performance.now() / 1000) * winter;
  for (let n = Math.ceil(tufts * much * 2); much > 0 && n > 0; n--) {
    const a = Math.random() * Math.PI * 2, r = wide * Math.sqrt(Math.random());
    emitImpact({
      position: new THREE.Vector3(x + Math.cos(a) * r, y + (Math.random() - 0.3) * 1.2, z + Math.sin(a) * r),
      direction: new THREE.Vector3(0, -1, 0), kind: 'shed', color: '#dfe6ee', strength: 0.7 + much, floorY,
    });
  }
};
