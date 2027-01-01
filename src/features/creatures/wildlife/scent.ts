import type { PlayerInfo, WildlifeWorld } from './wildlifeSim';

/**
 * How an animal with a nose finds somebody out (`docs/ANIMALS.md`, 11). Downwind of them it smells them long before it sees them, whatever they do;
 * from the other side it has only its eyes, and those miss one who goes low. Pure, like the rest of the behaviour.
 */
export const SCENT = {
  /** Share of the usual distances: in the middle of the scent, and coming up against the wind. */
  smelt: 1.45, against: 0.75,
  /** The scent goes off downwind in a cone: full within the one angle, gone beyond the other (cosines: 25 and 45 degrees). */
  full: 0.906, gone: 0.707,
  /** One who goes crouched. (Whoever stands still has their due in the rules of each kind.) */
  low: 0.6,
} as const;

const ease = (lo: number, hi: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo))); return t * t * (3 - 2 * t); };
/** 1: straight downwind of them; -1: they come with the wind in their face. 0 where there is none. */
const along = (x: number, z: number, from: PlayerInfo, world: WildlifeWorld): number => {
  const wind = world.wind, dx = x - from.x, dz = z - from.z, d = Math.hypot(dx, dz);
  return wind && d > 0.5 ? (dx * wind.x + dz * wind.z) / d : 0;
};

/** How much of their scent comes to (x, z), 0..1. Animals live with each other's; and food in the hand, or a stag under one, smells stronger. */
export const scentAt = (x: number, z: number, from: PlayerInfo, world: WildlifeWorld): number =>
  (from.beast || from.masked ? 0 : ease(SCENT.gone, SCENT.full, along(x, z, from, world)));

/** What eyes and nose together make of the usual distance: whichever finds them out first. */
export const senses = (x: number, z: number, from: PlayerInfo, world: WildlifeWorld): number => {
  if (from.beast) return 1;
  const runs = (from.speed ?? 0) > 6.5, on = along(x, z, from, world), smelt = scentAt(x, z, from, world);
  const seen = runs ? 1 : (1 - (1 - SCENT.against) * ease(0.2, 0.7, -on)) * (from.low ? SCENT.low : 1);
  return Math.max(seen, smelt * SCENT.smelt);
};
