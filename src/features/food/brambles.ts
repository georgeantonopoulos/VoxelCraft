import * as THREE from 'three';
import { FLOWERS, type FlowerKind } from '@features/flora/flowers/flowerKinds';
import { meadowFlowers, type Flower } from '@features/flora/flowers/meadowFlowers';
import { taken } from '@features/making/forage';

/** Bushes that bear fruit: where they stand is `meadowFlowers`, which are picked is kept with the other places the player emptied. */
export const bears = (f: Flower): boolean => !!(FLOWERS[f.kind] as FlowerKind).fruit;
const keyOf = (f: Flower): string => `berries:${f.x.toFixed(1)},${f.z.toFixed(1)}`;
/** Ripe again after a while. */
export const isPicked = (f: Flower, now = Date.now()): boolean => taken.bare(keyOf(f), now);
export const pick = (f: Flower): void => taken.take(keyOf(f), Date.now());

/** How wide a bush is to the hand (m). */
const WIDE = 0.5;
const to = new THREE.Vector3();
/** The bush with fruit on it that is looked at. */
export const fruitAhead = (eye: THREE.Vector3, dir: THREE.Vector3, reach: number): { bush: Flower; t: number; off: number; at: THREE.Vector3 } | null => {
  let best: ReturnType<typeof fruitAhead> = null, least = WIDE;
  for (const bush of meadowFlowers.near(eye.x, eye.z, reach)) {
    if (!bears(bush) || bush.age < 1) continue;
    const at = new THREE.Vector3(bush.x, bush.y + bush.tall * 0.6, bush.z), t = to.copy(at).sub(eye).dot(dir);
    if (t < 0 || t > reach) continue;
    const off = to.addScaledVector(dir, -t).length();
    if (off < least && !isPicked(bush) && meadowFlowers.stands(bush)) { best = { bush, t, off, at }; least = off; }
  }
  return best;
};
