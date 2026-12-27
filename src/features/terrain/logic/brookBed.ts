import { hash01 } from '@core/math/noise';
import { brooks, STRIDE, trunksNear, type Brook } from './brooks';
import { findLedges, type Ledge, type LedgeLand } from './ledges';
import { TerrainService } from './terrainService';

/**
 * How a brook runs over its bed: still pools between quick, stony stretches, and
 * the cobbles that stand in it. Pure: a function of the brook alone. The water's
 * picture bends its ripples round these very stones, what drifts goes round
 * them, and `BrookStones` draws them, so all three always agree.
 */
export interface Cobble {
  /** Metres down the brook, and across from its middle. */
  along: number; across: number;
  /** Half its length, lying (m). */
  r: number;
  /** How much of it reaches the surface: 0 deep under it .. 1 stands out of it. */
  proud: number;
  /** Where it lies. */
  x: number; z: number;
  own: number;
}
/** Room for stones in one metre of a brook. */
export const PER_METRE = 3;
/** Height of a stone against its half length, and how far its middle lies above the ground (shares of its height). */
export const SQUAT = 0.62, SITS = 0.3;

export interface BrookBed {
  /** Per point: how steeply it falls, and how still it stands (0 quick .. 1 a pool). */
  steep: Float32Array; calm: Float32Array;
  stones: Cobble[];
  /** Where it falls from a shelf of rock (`ledges.ts`), from its spring down. */
  ledges: Ledge[];
}

const ease = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Depth of the water over the middle of its bed (m); again in WATER_VERTEX. */
export const depthAt = (half: number, calm: number): number => (0.07 + 0.05 * half) * (1 + 0.8 * calm);
/** Speed of the water (m/s); again in brookSlope. */
export const speedAt = (steep: number, calm: number): number => (0.55 + 0.95 * ease(0.1, 0.55, steep)) * (1 - 0.72 * calm);

/** `land`: as it was made. */
export function bedOf({ points, flat, gone }: Brook, land: LedgeLand): BrookBed {
  const n = points.length / STRIDE, sx = Math.round(points[0]), sz = Math.round(points[1]);
  const at = (i: number) => { const k = Math.min(n - 1, Math.max(0, i)) * STRIDE; return { x: points[k], z: points[k + 1], half: points[k + 2] }; };
  const high = Array.from({ length: n }, (_, i) => land.height(at(i).x, at(i).z));
  const steep = new Float32Array(n), calm = new Float32Array(n), stones: Cobble[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 2);
    steep[i] = Math.max(0, (high[a] - high[b]) / Math.max(1, b - a));
    // A pool and a riffle every seven metres or so, as brooks have them; none where it falls.
    const w = i / 7, c = Math.floor(w), t = ease(0, 1, w - c);
    calm[i] = ease(0.45, 0.75, hash01(sx + c, 5, sz, 821) * (1 - t) + hash01(sx + c + 1, 5, sz, 821) * t) * (1 - ease(0.10, 0.28, steep[i])) * ease(3, 12, i);
  }
  const ledges = flat ? [] : findLedges(n, at, high, (i) => depthAt(at(i).half, calm[i]), land).filter((l) => !gone?.includes(l.lip));
  for (const l of ledges) for (let i = l.from; i <= l.lip; i++) { steep[i] = i === l.lip ? 0.2 : 0.06; calm[i] = Math.min(calm[i], 0.3); }
  for (let i = 2; i < n - 2; i++) {
    // Swept clean: the shelf, and where the water comes down.
    if (ledges.some((l) => i >= l.from - 1 && i <= l.lip)) continue;
    const p = at(i), q = at(i + 1), long = Math.hypot(q.x - p.x, q.z - p.z) || 1, dx = (q.x - p.x) / long, dz = (q.z - p.z) / long;
    for (let k = 0; k < PER_METRE; k++) {
      const h = (salt: number) => hash01(sx + i, k * 8 + salt, sz, 822);
      if (h(0) > (0.85 - 0.5 * calm[i]) * Math.min(1, p.half / 0.45)) continue;
      const big = h(1), r = Math.min(p.half * 0.5, 0.06 + 0.12 * big + 0.16 * ease(0.8, 1, big));
      const across = (h(2) * 2 - 1) * (p.half + 0.08), along = i + h(3) * 0.999;
      if (stones.some((s) => along - s.along < 2 && Math.hypot(along - s.along, across - s.across) < (r + s.r) * 1.05)) continue;
      const side = Math.min(1, Math.abs(across) / p.half), deep = depthAt(p.half, calm[i]) * (1 - side * side * 0.7);
      stones.push({ along, across, r, proud: ease(-0.03, 0.02, r * SQUAT * (1 + SITS) - deep), x: p.x + dx * (along - i) - dz * across, z: p.z + dz * (along - i) + dx * across, own: h(4) });
    }
  }
  return { steep, calm, stones, ledges };
}

const LAND: LedgeLand = {
  // The ground as it is, not the formula it begins from: that lies up to 0.7 m over it, and a shelf stood in the air.
  height: (x, z) => TerrainService.getHeightAt(x, z),
  taken: (x, z, r) => trunksNear(x, z, r + 2).some((t) => Math.hypot(t.x - x, t.z - z) < t.r * 0.6 + r),
};
const beds = new WeakMap<Brook, BrookBed>();
/** A bed worked out elsewhere (`brooks.worker.ts`): it takes tens of ms, too long for the page. */
export const knowBed = (brook: Brook, bed: BrookBed): void => { beds.set(brook, bed); };
/** The bed of a brook on its own land, worked out once. */
export const bedOfBrook = (brook: Brook): BrookBed => {
  let bed = beds.get(brook);
  if (!bed) beds.set(brook, bed = bedOf(brook, LAND));
  return bed;
};

if (typeof window !== 'undefined') (window as unknown as { __falls?: () => Ledge[] }).__falls = () => brooks.all.flatMap((b) => bedOfBrook(b).ledges);
