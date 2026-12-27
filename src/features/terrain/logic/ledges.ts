import { hash01 } from '@core/math/noise';

/**
 * Small falls in a brook: where the land drops quickly, a shelf of rock stands
 * out level from the slope, the water runs over it and falls from its lip into
 * the bed below. A thing on the land, never a change of it (no GEN_VERSION).
 * Pure: a function of the brook and the land alone.
 */
export const LEDGE = {
  /** The least and the most the water falls (m). */
  low: 0.34, high: 1.05,
  /** Metres of brook from one lip to the next, at least. */
  apart: 9,
  /** Half the width of water it takes to fall and not to trickle (m). */
  half: 0.34,
  /** How fast the water leaves the lip (m/s). */
  leaves: 0.95,
} as const;
const GRAVITY = 9.81;

/** A rock beside a fall: its middle, half its length, its own number. */
export interface Boulder { x: number; y: number; z: number; r: number; own: number }
export interface Ledge {
  /** Points of the brook where the shelf leaves the ground, and where its lip is. */
  from: number; lip: number;
  /** Height of the water on the shelf, of the ground it falls to, and what lies between (m). */
  level: number; foot: number; drop: number;
  /** Half the width of the water at the lip, where the rocks draw it together; the lip's middle; the way it falls. */
  half: number; /** Half its width at the back of the shelf, as wide as the brook comes. */ back: number; x: number; z: number; dx: number; dz: number;
  own: number;
  boulders: Boulder[];
  /** The ground it was built for, at its back, under its lip and before it: where that has changed, it stands no more. */
  stood: { x: number; y: number; z: number }[];
}

/** What the rules ask about the world: the land, and whether a rock of this size would stand in a tree. */
export interface LedgeLand { height(x: number, z: number): number; taken(x: number, z: number, r: number): boolean }

/** Seconds a drop is in the air, and how far out from the lip it lands (m). */
export const airTime = (drop: number): number => Math.sqrt((2 * drop) / GRAVITY);
export const thrown = (drop: number): number => LEDGE.leaves * airTime(drop);

/** How far the lip stands out at a place across it, -1..1 (m): worn back here, standing out there. */
export const lipAt = (l: Pick<Ledge, 'own'>, u: number): number => {
  const a = l.own * 40;
  return 0.10 * Math.sin(u * 2.3 + a) + 0.055 * Math.sin(u * 5.9 + a * 1.7) + 0.02 * Math.sin(u * 13 + a * 2.9);
};
/** Half the width of the water on the shelf, `t` 0 at its back .. 1 at the lip. */
export const widthOn = (l: Pick<Ledge, 'back' | 'half'>, t: number): number => l.back + (l.half - l.back) * Math.sqrt(Math.min(1, Math.max(0, t)));

/** `at`: point of the brook; `depth`: of the water over the ground there. */
export function findLedges(n: number, at: (i: number) => { x: number; z: number; half: number }, high: readonly number[], depth: (i: number) => number, land: LedgeLand): Ledge[] {
  const could: { from: number; lip: number; drop: number; worth: number }[] = [];
  const beside = (i: number, across: number) => { const a = at(i - 1), b = at(i + 1), long = Math.hypot(b.x - a.x, b.z - a.z) || 1; return land.height(at(i).x - ((b.z - a.z) / long) * across, at(i).z + ((b.x - a.x) / long) * across); };
  for (let lip = 9; lip < n - 5; lip++) {
    let best: { from: number; lip: number; drop: number } | null = null;
    for (const long of [1, 2, 3]) {
      const from = lip - long, drop = high[from] + depth(from) - high[lip];
      if (drop < LEDGE.low || drop > LEDGE.high || at(lip).half < LEDGE.half) continue;
      // The ground lies under all of the shelf, and does not rise again before it.
      let under = high[lip + 1] < high[lip] + 0.05;
      for (let i = from + 1; i <= lip; i++) under &&= high[i] < high[from] + 0.03;
      // A short shelf for the same fall looks the more like rock.
      if (under && (!best || drop - 0.12 * long > best.drop - 0.12 * (best.lip - best.from))) best = { from, lip, drop };
    }
    if (!best) continue;
    // Best where banks hold it on both sides; in open grass it would stand there like a table.
    const { half } = at(lip), level = high[best.from] + depth(best.from), bare = Math.max(level - beside(lip, half + 0.7), level - beside(lip, -half - 0.7));
    if (bare < 0.62) could.push({ ...best, worth: best.drop - 0.9 * Math.max(0, bare) });
  }
  could.sort((a, b) => b.worth - a.worth || a.lip - b.lip);
  const out: Ledge[] = [];
  for (const { from, lip } of could) {
    if (out.some((l) => Math.abs(l.lip - lip) < LEDGE.apart)) continue;
    const a = at(from), b = at(lip), long = Math.hypot(b.x - a.x, b.z - a.z) || 1, dx = (b.x - a.x) / long, dz = (b.z - a.z) / long, level = high[from] + depth(from);
    const side = (across: number, along: number) => ({ x: b.x + dx * along - dz * across, z: b.z + dz * along + dx * across });
    // Not where the brook bends off the shelf.
    const next = at(lip + 1), ahead = Math.hypot(next.x - b.x, next.z - b.z) || 1;
    if (((next.x - b.x) * dx + (next.z - b.z) * dz) / ahead < 0.8) continue;
    const far = side(0, 0.35), foot = Math.min(high[lip], land.height(far.x, far.z)), drop = level - foot;
    if (drop > LEDGE.high + 0.15) continue;
    const own = hash01(Math.round(b.x * 4), 7, Math.round(b.z * 4), 831), roll = (k: number) => hash01(Math.round(b.x * 4) + k * 13, 9, Math.round(b.z * 4), 832);
    const half = Math.min(0.85, b.half * (0.52 + 0.2 * roll(30))), boulders: Boulder[] = [];
    let holds = true;
    const put = (across: number, along: number, r: number, over: number | null, k: number) => {
      const p = side(across, along), g = land.height(p.x, p.z);
      let y = g + r * 0.12;
      if (over !== null) {
        // It holds the water in: its crown stands over it, its foot is in the ground.
        r = Math.max(r, (over - g + 0.18) / 0.95); y = Math.max(y, over - r * 0.42);
        if (r > 0.95) { holds = false; return; }
      }
      if (!land.taken(p.x, p.z, r)) boulders.push({ ...p, y, r, own: roll(k + 40) });
    };
    for (const s of [-1, 1]) {
      const k = s > 0 ? 0 : 16, beside = (t: number) => widthOn({ back: a.half, half }, t);
      // The two that pinch it at the lip; behind them others up to the bank; and those that have come down before it.
      const r = 0.38 + 0.26 * roll(k);
      put(s * (half + r * 0.66), -0.1 - 0.25 * roll(k + 1), r, level, k);
      const r2 = 0.32 + 0.22 * roll(k + 2);
      put(s * (beside(0.45) + r2 * 0.75), -long * 0.5 - 0.2 * roll(k + 3), r2, level - 0.03, k + 3);
      const r5 = 0.24 + 0.16 * roll(k + 10);
      put(s * (beside(0.05) + r5 * 0.7), -long * 0.95 - 0.2 * roll(k + 11), r5, level - 0.04, k + 11);
      const r4 = 0.3 + 0.25 * roll(k + 7);
      put(s * (half + r * 1.1 + r4 * 0.6), 0.05 + 0.3 * roll(k + 8), r4, level - drop * (0.35 + 0.3 * roll(k + 9)), k + 7);
      const r3 = 0.18 + 0.2 * roll(k + 4);
      put(s * (half * (0.75 + 0.5 * roll(k + 5)) + r3 * 0.6), 0.32 + 0.6 * roll(k + 6), r3, null, k + 6);
    }
    // One in the way of what comes down.
    if (roll(33) < 0.7) put((roll(34) - 0.5) * half, thrown(drop) + 0.05, 0.13 + 0.12 * roll(35), null, 36);
    if (holds) out.push({ from, lip, level, foot, drop, half, back: a.half, x: b.x, z: b.z, dx, dz, own, boulders, stood: [{ x: a.x, y: high[from], z: a.z }, { x: b.x, y: high[lip], z: b.z }, { ...far, y: land.height(far.x, far.z) }] });
  }
  return out.sort((a, b) => a.lip - b.lip);
}

/** Whether it still has its ground: not dug away or heaped up where the shelf stands, and no rock of it left in the air. `ground`: as it is now, null where that is not known. */
export const stands = (l: Ledge, ground: (x: number, z: number) => number | null, most = 0.45): boolean =>
  l.stood.every((p) => { const g = ground(p.x, p.z); return g === null || Math.abs(g - p.y) <= most; })
  && l.boulders.every((b) => { const g = ground(b.x, b.z); return g === null || g > b.y - b.r * 0.86 - 0.2; });

/** The falls whose rock is solid by now. */
export const laid = new Set<Ledge>();
/** How high something has to be lifted that is found inside the rock of a fall (it lay on it, or stood there, before the rock was); null where there is none. */
export const topOver = (l: Ledge, x: number, y: number, z: number): number | null => {
  const px = x - l.x, pz = z - l.z, along = px * l.dx + pz * l.dz, across = Math.abs(px * l.dz - pz * l.dx), long = l.lip - l.from;
  let top: number | null = null;
  if (along < 0.02 && along > -long - 0.35 && across < widthOn(l, 1 + along / long) + 0.1 && y < l.level - 0.12 && y > l.foot - 0.8) top = l.level;
  for (const b of l.boulders) if (b.r > 0.22 && Math.hypot(x - b.x, z - b.z) < b.r * 0.75 && Math.abs(y - b.y) < b.r * 0.6) top = Math.max(top ?? -Infinity, b.y + b.r * 0.86);
  return top;
};

/** Height of the water of a fall for something that rides on it, `along` metres down the brook; null away from every fall. */
export const levelOn = (ledges: readonly Ledge[], along: number): number | null => {
  for (const l of ledges) {
    if (along < l.from || along > l.lip + thrown(l.drop)) continue;
    if (along <= l.lip) return l.level;
    const t = (along - l.lip) / LEDGE.leaves;
    return Math.max(l.foot, l.level - (GRAVITY / 2) * t * t);
  }
  return null;
};
