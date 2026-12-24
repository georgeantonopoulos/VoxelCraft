import type { StoneRing } from '@features/terrain/logic/stoneRings';
import { hash01 } from '@core/math/noise';
import { FIND_PAGES, journal } from './journal';

/**
 * Small old things lying at the feet of the standing stones. Taken up, they go
 * into the field notes, not into the pack: one page each. What lies at a place
 * is always something not found yet, so that every new ring is worth the walk.
 * Pure rules; `FindsLying.tsx` shows them, `useItemPickup` takes them up.
 */
export type FindKind = keyof typeof FIND_PAGES;
export const FIND_KINDS = Object.keys(FIND_PAGES) as FindKind[];

export interface FindSpot { id: string; x: number; z: number; /** The foot of its stone. */ y: number; /** Which way it lies. */ turn: number }

/** Where things lie in a ring: before two of its stones, on the side of the middle. */
export const spotsOf = (ring: StoneRing): FindSpot[] => {
  const standing = ring.stones.filter((s) => !s.fallen).sort((a, b) => b.tall - a.tall);
  if (standing.length < 2) return [];
  const other = 1 + Math.floor(hash01(ring.x, 1, ring.z, 9201) * (standing.length - 1));
  return [standing[0], standing[other]].map((s, i) => {
    const dx = ring.x - s.x, dz = ring.z - s.z, l = Math.hypot(dx, dz) || 1;
    const out = 1.15 + hash01(s.x, i, s.z, 9202) * 0.5, side = (hash01(s.x, i, s.z, 9203) - 0.5) * 0.9;
    return { id: `${ring.id}:${s.n}`, y: s.y, x: s.x + (dx * out - dz * side) / l, z: s.z + (dz * out + dx * side) / l, turn: hash01(s.x, i, s.z, 9204) * Math.PI * 2 };
  });
};

/**
 * What lies where. Every place has its own order of liking for the kinds and holds the first that is not found yet,
 * so taking one up never changes what lies at the other places of the ring.
 */
export const layOut = (spots: readonly FindSpot[]): { spot: FindSpot; kind: FindKind }[] => {
  const taken = new Set(journal.kept.all.map((n) => n.spot)), lying = new Set<FindKind>();
  return spots.filter((s) => !taken.has(s.id)).flatMap((spot) => {
    const kind = FIND_KINDS.map((k, i) => ({ k, like: hash01(spot.x, i, spot.z, 9210) }))
      .filter(({ k }) => !journal.met(k) && !lying.has(k)).sort((a, b) => b.like - a.like)[0]?.k;
    if (!kind) return [];
    lying.add(kind);
    return [{ spot, kind }];
  });
};
