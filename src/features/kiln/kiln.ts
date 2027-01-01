import { MaterialType } from '@/types';
import type { PieceKind } from '@/state/LogStore';

/**
 * A clay kiln, as they were built for some thousand years: earth packed round a
 * burning fire in three rounds, a mouth left open in front and a hole at the
 * top. Fed with wood it gets hot enough to melt sand, with the ash of the wood
 * to help it. Pure rules; `kilns.ts` keeps them in the world.
 */
export const KILN = {
  /** Rounds of wall until it is closed, and scoops of earth in each. */
  rounds: 3, earth: 2,
  /** Scoops of sand it takes at once. Each becomes one lump of glass. */
  sand: 4,
  /** Seconds a stick burns, a metre of log, and as much as fits in. */
  stick: 40, log: 80, most: 480,
  /** Fuel left from the fire it was built over (s). */
  first: 45,
  /** Seconds from cold to full heat, and back. */
  heats: 45, cools: 140,
  /** One bar of bronze is made of this much, and so many bars fit in. */
  bar: { copper: 3, tinstone: 1 }, bars: 2,
  /** From this heat on sand and metal melt, in this many seconds. */
  melts: 0.8, melting: 35,
  /** Blows until it breaks down. */
  /** What each round of wall withstands: a closed kiln falls to six blows of a pickaxe. */
  round: 6,
  /** The most one blow takes, however many edges a tool has: a closed kiln stands four, the first round one. */
  blow: 4,
} as const;

export const kilnsKey = (seed: number, worldType: string): string => `vc-kilns-v1-${seed}:${worldType}`;

/** How much of the outside each round reaches, and the body one bumps into (m). */
export const ROUND_TOP = [0, 0.4, 0.76, 1.12] as const;
export const KILN_RADIUS = 0.74;

export interface KilnState {
  /** Rounds of wall that stand, 1..3. */
  built: number;
  /** Seconds of burning left. While the wall is still open the fire keeps itself. */
  fuel: number;
  /** 0 cold .. 1 white hot. */
  heat: number;
  /** Scoops of sand lying in it, how far they have melted, and lumps of glass to take out. */
  sand: number;
  melt: number;
  glass: number;
  /** Copper and tinstone for so many bars, and bars to take out. Sand and metal never lie in it together. */
  ore: number;
  bronze: number;
}

export const newKiln = (): KilnState => ({ built: 1, fuel: KILN.first, heat: 0.1, sand: 0, melt: 0, glass: 0, ore: 0, bronze: 0 });
export const closed = (k: KilnState): boolean => k.built >= KILN.rounds;
export const alight = (k: KilnState): boolean => !closed(k) || k.fuel > 0;
export const hot = (k: KilnState): boolean => k.heat >= KILN.melts;

/** What its wall withstands: the more of it stands, the more. */
export const strength = (k: KilnState): number => k.built * KILN.round;
/** What one blow does to it. Clay by the fire is as hard as stone: an edge cuts it, a weight shatters it, and what bites on no stone does nothing. */
export const blowTo = (tool: { stoneDamage: number; shatterForce: number }): number => (tool.stoneDamage > 0 ? Math.min(KILN.blow, tool.stoneDamage + tool.shatterForce) : 0);

/** One round more. Returns whether it is closed with this. */
export const raise = (k: KilnState): boolean => { k.built = Math.min(KILN.rounds, k.built + 1); return closed(k); };

/** Seconds of burning in a piece of wood; none in what somebody has shaped for a build. */
export const burnsFor = (piece: { kind?: PieceKind; length: number; notches?: string }): number => {
  const kind = piece.kind ?? 'log';
  if ((kind !== 'log' && kind !== 'plank') || (piece.notches && piece.notches !== 'none')) return 0;
  return piece.length * KILN.log * (kind === 'log' ? 1 : 0.4);
};
/** Most of it must fit: a whole log is not burnt for the last minute. */
export const roomForWood = (k: KilnState, seconds: number): boolean => k.fuel + seconds * 0.75 <= KILN.most;
export const feed = (k: KilnState, seconds: number): void => { k.fuel = Math.min(KILN.most, k.fuel + seconds); };

/** Takes as much sand as fits, of `has`. Cold sand sets back what was melting. */
export const fill = (k: KilnState, has: number): number => {
  if (k.ore || k.bronze) return 0;
  const n = Math.max(0, Math.min(has, KILN.sand - k.sand - k.glass));
  if (n > 0) { k.melt *= k.sand / (k.sand + n); k.sand += n; }
  return n;
};

/** Bars this much copper and tinstone make, as many as fit. */
export const barsFrom = (k: KilnState, copper: number, tinstone: number): number =>
  (k.sand || k.glass || k.bronze ? 0 : Math.max(0, Math.min(KILN.bars - k.ore, Math.floor(copper / KILN.bar.copper), Math.floor(tinstone / KILN.bar.tinstone))));
export const charge = (k: KilnState, bars: number): void => { if (bars > 0) { k.melt *= k.ore / (k.ore + bars); k.ore += bars; } };

/** Time passes. Says what has just come about. */
export const burn = (k: KilnState, dt: number): 'hot' | 'glass' | 'bronze' | 'out' | null => {
  if (!closed(k)) return null;
  const was = hot(k), fed = k.fuel > 0;
  k.fuel = Math.max(0, k.fuel - dt);
  k.heat = Math.max(0, Math.min(1, k.heat + (fed ? dt / KILN.heats : -dt / KILN.cools)));
  if (hot(k) && (k.sand > 0 || k.ore > 0)) {
    k.melt += dt / KILN.melting;
    if (k.melt >= 1 && k.ore) { k.bronze += k.ore; k.ore = 0; k.melt = 0; return 'bronze'; }
    if (k.melt >= 1) { k.glass += k.sand; k.sand = 0; k.melt = 0; return 'glass'; }
  }
  if (fed && k.fuel === 0) return 'out';
  return !was && hot(k) ? 'hot' : null;
};

// --- The bag ------------------------------------------------------------------

/** Scoops one bag holds, sand and earth together. */
export const BAG_HOLDS = 12;
export type Scoop = 'sand' | 'earth';
/** What a dig leaves in the bag: snow melts, rock is no scoop. */
export const scoopOf = (m: MaterialType): Scoop | null => {
  if (m === MaterialType.SAND || m === MaterialType.RED_SAND) return 'sand';
  return m === MaterialType.DIRT || m === MaterialType.GRASS || m === MaterialType.JUNGLE_GRASS || m === MaterialType.CLAY ? 'earth' : null;
};
/** Which of the two is poured out where the ground is `under`: like to like, else what there is. */
export const pourOf = (under: MaterialType, has: Record<Scoop, number>): Scoop | null => {
  const like: Scoop = scoopOf(under) === 'sand' ? 'sand' : 'earth', other: Scoop = like === 'sand' ? 'earth' : 'sand';
  return has[like] > 0 ? like : has[other] > 0 ? other : null;
};
