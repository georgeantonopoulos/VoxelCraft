import { isFree } from './going';
import type { Rounds } from './ways';
import type { WildlifeWorld } from './wildlifeSim';

/**
 * A round: the same few places along the edge of the wood, one after another, again and again. Whoever has seen it pass
 * once knows where it will pass. Pure.
 */
type Rand = () => number;
type Spot = { x: number; z: number };
type Way = (x: number, z: number, tx: number, tz: number, world: WildlifeWorld) => boolean;

export interface Round {
  at: Spot[];
  /** The place it makes for: only getting there, or giving it up, moves this on. */
  next: number;
  /** Which places it has been to on this time round, and how often it set out for each in vain. */
  been: boolean[]; missed: number[];
  /** How many places in a row that makes, since it was last all the way round. */
  legs: number;
  /** How often it has been all the way round, and how often there was nowhere to go, one time after another. */
  laps: number; vain: number;
}
/** So often in vain, and a place is given up. */
const GIVES_UP = 2;

/** Best where the wood ends: neither under the crowns nor far out. */
const edge = (woods: number): number => Math.max(0, 1 - Math.abs(woods - 0.4) / 0.4);

/** A ring of places that begins where it stands, each with a dry way to the next, and home again. Null: no room for one here. */
export const layRound = (r: Rounds, x: number, z: number, free: (p: Spot) => boolean, world: WildlifeWorld, dry: Way, rand: Rand): Round | null => {
  if (!free({ x, z })) return null;
  const [near, far] = r.wide, out = rand() * Math.PI * 2, turn = rand() < 0.5 ? 1 : -1, mid = (near + far) / 2;
  const cx = x + Math.cos(out) * mid, cz = z + Math.sin(out) * mid, at: Spot[] = [{ x, z }];
  for (let k = 1; k < r.places; k++) {
    const way = out + Math.PI + turn * (k / r.places) * Math.PI * 2, last = at[at.length - 1];
    let best: Spot | null = null, most = -1;
    for (let d = near; d <= far; d += 4) {
      const p = { x: cx + Math.cos(way) * d, z: cz + Math.sin(way) * d }, worth = edge(world.wooded?.(p.x, p.z) ?? 0.4) + rand() * 0.2;
      if (worth > most && free(p) && world.waterAt(p.x, p.z) === null && isFree(world, p.x, p.z) && dry(last.x, last.z, p.x, p.z, world)) { most = worth; best = p; }
    }
    if (best) at.push(best);
  }
  const end = at[at.length - 1];
  return at.length >= 4 && dry(end.x, end.z, x, z, world) ? { at, next: 1, been: at.map((_, k) => !k), missed: at.map(() => 0), legs: 1, laps: 0, vain: 0 } : null;
};

/** The next place of its round, from where it is; those it cannot go to now are left out. Null: too few are left to call it a round (somebody stands there, or it is too far off). */
export const nextOnRound = (o: Round, r: Rounds, x: number, z: number, free: (p: Spot) => boolean, world: WildlifeWorld, dry: Way): Spot | null => {
  const open = o.at.map((p, k) => o.missed[k] < GIVES_UP && free(p) && isFree(world, p.x, p.z));
  if (open.filter(Boolean).length >= Math.max(3, o.at.length / 2)) for (let i = 0; i < o.at.length; i++) {
    const k = (o.next + i) % o.at.length, p = o.at[k], d = Math.hypot(p.x - x, p.z - z);
    if (!open[k] || d < 3 || d > r.wide[1] * 2.5 || !dry(x, z, p.x, p.z, world)) continue;
    o.next = k; o.vain = 0;
    return p;
  }
  o.vain++;
  return null;
};

/** It has got to the place it made for, or has found no way there. Round it is once it has been everywhere but for one place, and those it has given up. */
export const endLeg = (o: Round, came: boolean): void => {
  if (came) { o.been[o.next] = true; o.missed[o.next] = 0; o.legs++; } else o.missed[o.next]++;
  const usable = o.missed.filter((n) => n < GIVES_UP).length;
  if (came && o.legs >= usable && o.been.filter((b, k) => !b && o.missed[k] < GIVES_UP).length <= 1) { o.laps++; o.legs = 0; o.been.fill(false); }
  o.next = (o.next + 1) % o.at.length;
};
