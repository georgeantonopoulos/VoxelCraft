import type { PieceKind } from '@/state/LogStore';
import { burnsFor } from '@features/kiln/kiln';

/**
 * A hearth of field stones round a fire, with a chimney that goes up through
 * the roof: what makes a hut a home. Pure rules; `hearths.ts` keeps them in the
 * world. It is laid in three rounds, fed with sticks and logs, and never goes
 * out for good: the embers sleep under their ash until wood wakes them.
 */
export const HEARTH = {
  /** Rounds until it is done, and stones in each. */
  rounds: 3, stones: 4,
  /** More of them take the chimney through a roof that was built later. */
  higher: 3,
  /** Seconds a stick burns; a log burns so many times as long as in a kiln; as much as fits in. */
  stick: 90, slower: 3, most: 1500,
  /** Fuel left from the fire it was laid round (s): longer than anybody takes to lay it. */
  first: 420,
  /** The least height of a chimney, how far it stands over the roof, and the most (m). */
  least: 2.6, over: 0.75, tallest: 9,
  /** What each round withstands, in blows as a kiln counts them. */
  round: 9,
} as const;

/** Metres on the thing itself: mouth toward +Z, the fire at the origin, the ground at y = 0. */
export const BODY = {
  /** Half its width, its back and its front. */
  half: 0.76, back: -0.5, front: 0.4,
  /** What its shelf and its back stones really take up, and how deep its foot goes: ground that falls away further than that is too steep. */
  wide: 0.86, behind: -0.57, foot: 0.3,
  /** The mouth: half its width, how high, and where the wall behind the fire stands. */
  mouth: 0.42, lintel: 0.7, inner: -0.26,
  /** The top of the shelf over it, where the shoulders end, and the stack. */
  shelf: 1.28, shoulder: 1.78, stack: 0.33, deep: 0.56,
} as const;

export const hearthsKey = (seed: number, worldType: string): string => `vc-hearths-v1-${seed}:${worldType}`;

export interface HearthState {
  /** Rounds laid, 1..3. */
  built: number;
  /** Seconds of burning left. */
  fuel: number;
  /** How high its chimney ends over the ground (m), once it has one. */
  top: number;
  /** The height over which it stands in the open air: the roof it goes through, 0 when there is none. */
  roof: number;
  /** Stones that went into a higher chimney later. */
  more: number;
}

export const newHearth = (): HearthState => ({ built: 1, fuel: HEARTH.first, top: HEARTH.least, roof: 0, more: 0 });
export const finished = (h: HearthState): boolean => h.built >= HEARTH.rounds;
export const burning = (h: HearthState): boolean => h.fuel > 0;
/** All that comes back when it comes down: the campfire had one stone too. */
export const stonesIn = (h: HearthState): number => h.built * HEARTH.stones + h.more + 1;

/** How high the chimney has to go for a roof at this height (0: none); null when that is too high. */
export const chimneyFor = (roof: number): number | null => {
  // In steps, so that hearths under like roofs share one shape.
  const top = Math.max(HEARTH.least, Math.ceil((roof > 0 ? roof + HEARTH.over : 0) * 4) / 4);
  return top <= HEARTH.tallest ? top : null;
};

/** Seconds a piece of wood keeps it burning; none in what was shaped for a build. */
export const keepsFor = (piece: { kind?: PieceKind; length: number; notches?: string }): number => burnsFor(piece) * HEARTH.slower;
export const roomFor = (h: HearthState, seconds: number): boolean => h.fuel + seconds * 0.6 <= HEARTH.most;
export const stoke = (h: HearthState, seconds: number): void => { h.fuel = Math.min(HEARTH.most, h.fuel + seconds); };

/** Time passes; true when the flames have just gone down. */
export const burnDown = (h: HearthState, dt: number): boolean => {
  if (h.fuel <= 0) return false;
  h.fuel = Math.max(0, h.fuel - dt);
  return h.fuel === 0;
};

/** How much smoke stands over it, 0..1: most over fresh wood, a thin thread over the last of it. */
export const smokeOf = (h: HearthState): number => (!finished(h) || h.fuel <= 0 ? 0 : 0.45 + 0.55 * Math.min(1, h.fuel / 240));

/** What its wall withstands. */
export const wallOf = (h: HearthState): number => h.built * HEARTH.round;

const QUARTER = Math.PI / 2;
/** Its mouth looks at whoever lays it, but square to a wall beside it (`wall`: the way that runs). */
export const facing = (toEye: number, wall: number | null): number => (wall === null ? toEye : wall + Math.round((toEye - wall) / QUARTER) * QUARTER);

/** Is this place on it (metres on the thing itself) its mouth, seen from the front? Wood goes in there, not through the chimney. */
export const atMouth = (x: number, y: number, z: number): boolean => z > BODY.inner - 0.06 && y < BODY.lintel + 0.25 && Math.abs(x) < BODY.half - 0.03;
