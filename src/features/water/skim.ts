import type { SprayDrop } from './splash';

/**
 * A stone thrown low and flat over water does not go in: it skips. Pure rules, as measured on real stones: the water
 * throws back what comes in flat enough and fast enough, takes a share of its way each time, and gives back less of
 * the fall at each touch, so the hops get shorter and shorter until it patters out and sinks.
 */

export const SKIM = {
  /** Steeper than this against the water (radians) it goes in. */
  steepest: 0.5,
  /** Slower than this over the water (m/s) it sinks. */
  slowest: 6,
  /** Share of its way it keeps at a touch, coming in all but level; less the steeper it comes. */
  keeps: 0.95, steep: 0.85,
  /** Share of its fall that is given back as height, and the least hop there is (m/s). */
  back: 0.62, least: 0.8,
  /** How much the wave it meets gives or takes. */
  luck: 0.24,
  /** Water shallower than this (m) is only wet ground. */
  depth: 0.25,
  /** Turns about its upright axis (rad/s) as it goes, as a stone sent off a finger does. */
  spin: 17,
} as const;

/** What is flat and hard enough. */
const SKIMS: ReadonlySet<string> = new Set(['stone', 'shard']);
export const canSkim = (type: string | undefined): boolean => !!type && SKIMS.has(type);

export interface Speed { x: number; y: number; z: number }

/** How it leaves the water it has just touched; null: it goes in. `luck` (0..1) is the wave it happens to meet. */
export function skim(v: Speed, luck = 0.5): Speed | null {
  const along = Math.hypot(v.x, v.z), falls = -v.y;
  if (falls <= 0 || along < SKIM.slowest) return null;
  const angle = Math.atan2(falls, along);
  if (angle > SKIM.steepest) return null;
  const k = Math.min(0.97, SKIM.keeps - SKIM.steep * angle + (luck - 0.5) * SKIM.luck);
  return { x: v.x * k, y: Math.max(SKIM.least, falls * SKIM.back), z: v.z * k };
}

/** What a touch throws up: a low white fan ahead of the stone, open to both sides. `v` is how the stone came in. */
export const fanOf = (x: number, y: number, z: number, v: Speed, now: number, random: () => number = Math.random): SprayDrop[] => {
  const along = Math.hypot(v.x, v.z) || 1, might = Math.min(1, 0.25 + -v.y / 9), ahead = Math.atan2(v.z, v.x), out: SprayDrop[] = [];
  const throws = (n: number, size: () => number, froth: boolean) => {
    for (let i = 0; i < n; i++) {
      const a = ahead + (random() + random() - 1) * 1.5, fast = (0.5 + 1.9 * random()) * (0.5 + might) * Math.min(1.4, along / 12), up = (0.6 + 1.7 * random()) * (0.45 + 0.75 * might);
      out.push({ x: x + Math.cos(a) * 0.08, y, z: z + Math.sin(a) * 0.08, vx: Math.cos(a) * fast, vy: up, vz: Math.sin(a) * fast, size: size(), at: now + random() * 0.03, ...(froth ? { froth } : {}) });
    }
  };
  throws(Math.round(30 + 90 * might), () => 0.003 + 0.009 * random() ** 3, false);
  throws(Math.round(9 + 15 * might), () => 0.02 + 0.045 * random() * might, true);
  return out;
};

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
/** What is said of a throw when it is over; null: nothing. Only the first and the ones that go further than any before. */
export function told(skips: number, best: number): string | null {
  if (skips < 1 || skips <= best) return null;
  const n = WORDS[skips] ?? String(skips), said = `${n[0].toUpperCase()}${n.slice(1)} skip${skips === 1 ? '' : 's'}`;
  return best < 1 ? `${said}. From low down by the edge it goes further` : `${said}, your best yet`;
}
