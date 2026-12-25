import { hash01 } from '@core/math/noise';
import { BATS, type Perch } from './bats';
import { settle } from './caveGrowth';
import type { CaveChunk, CaveSpot } from './caveSpots';

/** Share of chunks whose caves bats have chosen, if there is a good roof in them. */
export const ROOST_SHARE = 0.34;

const liking = (cx: number, cz: number): number => hash01(cx, 5, cz, 970);
/** Never two side by side: their ways out would meet. */
export const chosenByBats = (cx: number, cz: number): boolean => {
  const own = liking(cx, cz);
  return own < ROOST_SHARE && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([i, j]) => liking(cx + i, cz + j) > own);
};

/**
 * Where the bats of a chunk hang: under a high roof with a little daylight on
 * it, for that is near a way out. Close together, in bunches.
 */
export function roostIn(c: CaveChunk, spots: readonly CaveSpot[], natural: (x: number, y: number, z: number) => boolean): Perch[] {
  let best: CaveSpot | null = null, most = -Infinity;
  for (const s of spots) {
    const high = s.roof - s.floor;
    if (high < 3.2 || s.dayUp < 0.03 || s.dayUp > 0.5 || s.cover < 2) continue;
    const score = Math.min(high, 8) * 0.25 - Math.abs(s.dayUp - 0.16) * 3 + hash01(s.x, s.roof, s.z, 971) * 0.8;
    if (score > most && natural(s.x, s.roof - 1, s.z)) { most = score; best = s; }
  }
  if (!best) return [];
  const { x, z, roof } = best, h = (i: number, n: number) => hash01(x + i, roof, z - i, 980 + n);
  const want = Math.round(BATS.many[0] + (BATS.many[1] - BATS.many[0]) * h(0, 0)), out: Perch[] = [];
  for (let i = 1; i < 420 && out.length < want; i++) {
    // In a few tight bunches, and here and there one by itself.
    const bunch = Math.floor(h(i, 3) * 5), b = h(bunch, 4) * 6.283, off = bunch === 4 ? 0 : BATS.wide * (0.15 + 0.5 * h(bunch, 5));
    const a = h(i, 1) * 6.283, r = (bunch === 4 ? BATS.wide : 0.34) * h(i, 2) ** 0.7, at = settle(c, x + Math.cos(b) * off + Math.cos(a) * r, roof - 0.7, z + Math.sin(b) * off + Math.sin(a) * r, 1);
    if (at && at.ny < -0.6 && Math.abs(at.y - roof) < 1.3 && out.every((p) => Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z) > BATS.apart)) out.push(at);
  }
  return out.length < 14 ? [] : out;
}
