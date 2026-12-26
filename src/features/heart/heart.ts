import { GEN_VERSION } from '@/constants';
import { SavedList } from '@/state/savedList';
import type { HeartPlace } from './heartPlace';
import type { Limb } from './heartShape';

/** Where this world's Heart stands. Kept: what is built near it later never makes it move. Another version of the land may put it elsewhere. */
interface Kept extends HeartPlace { gen: number }
export const heartKey = (seed: number, worldType: string): string => `vc-heart-v1-${seed}:${worldType}`;
export const keptHeart = new SavedList<Kept>(heartKey, (h) => (
  h.gen === GEN_VERSION && [h.x, h.y, h.z].every(Number.isFinite) ? { x: h.x!, y: h.y!, z: h.z!, gen: h.gen } : null), 1);

/** The Heart of the present world, once it is known where it stands (compass, map, field notes); and its wood, from that place, for who goes round it. */
export const heartHere: { at: HeartPlace | null; wood: { limbs: readonly Limb[]; /** Radius of the bole near the ground (m). */ bole: number } | null } = { at: null, wood: null };

/** From the last root lit: the threads gather, then it wakes (s), and how long the waking takes to reach the last twig. */
export const WAKING_TIMES = { gather: 5, wakes: 34 } as const;
/** How long the light given to one root takes from the horizon to the tip of its limb (s), and the share of it on the way to the tree. */
export const CLIMB = { seconds: 11, arrives: 0.35 } as const;
