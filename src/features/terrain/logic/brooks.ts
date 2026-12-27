import { WATER_LEVEL } from '@/constants';
import { hash01 } from '@core/math/noise';
import { BiomeManager } from './BiomeManager';
import { BARREN, BIOME_IDS } from './biomeIds';
import { awayFrom, mouthsAt } from './caveMouths';
import { columnInfo } from './terrainShape';
import { rollTreeCell, TREE_CELL } from './treePlacement';
import { TreeType } from './VegetationConfig';

/**
 * Brooks: they spring on a slope and run down to the river or the sea, where the
 * rain that falls on the land gathers. The land already has the furrows for them
 * (`gullies` in terrainShape.ts); a brook is a thing on the land, never a change
 * of it (no GEN_VERSION). Pure: a function of the world's seed and type alone.
 */
export const BROOK = {
  /** Mouths are looked for in squares of this side, and the land this far round them is rained on (m). */
  cell: 384, round: 128,
  /** Metres between the points the rain runs over. */
  step: 4,
  /** Land (m2) that has to drain through a place before water stands in the grass there. */
  gathers: 2600,
  /** What it falls and how long it is, at least and at most (m). */
  fall: 6, least: 55, most: 300,
  /** The deepest hollow on its way (m): it runs through, but not uphill. */
  hollow: 0.45,
  /** Mouths of two brooks are this far apart (m), and a square has so many. */
  apart: 75, share: 3,
  /** Half its width at the spring, and lower down (m). */
  narrow: 0.32, wide: 1.6,
} as const;

export const brooksKey = (seed: number, worldType: string): string => `vc-brooks-v1-${seed}:${worldType}`;

/** A brook from its spring down: a point every metre or so, x, z and half its width there. */
export interface Brook {
  id: string; points: Float32Array;
  /** Without falls: somebody lived by it before there were any. */
  flat?: boolean;
  /** Lips of falls that lost their ground to digging, or were buried. */
  gone?: readonly number[];
}
export const STRIDE = 3;

const heightAt = (x: number, z: number): number => columnInfo(x, z).height;

/** The way every drop takes from a field of heights to its water or rim: filled hollows, next cell, land drained. */
export const drain = (H: Float32Array, n: number, area: number): { filled: Float32Array; next: Int32Array; land: Float32Array } => {
  const filled = new Float32Array(n * n).fill(Infinity), next = new Int32Array(n * n).fill(-1), order: number[] = [], done = new Uint8Array(n * n), heap: number[] = [];
  const push = (k: number) => {
    heap.push(k);
    for (let i = heap.length - 1; i > 0;) { const p = (i - 1) >> 1; if (filled[heap[p]] <= filled[heap[i]]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
  };
  const pop = (): number => {
    const top = heap[0], last = heap.pop() as number;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) { let m = i; for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && filled[heap[c]] < filled[heap[m]]) m = c; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; }
    }
    return top;
  };
  const round = (k: number, visit: (q: number, far: number) => void) => {
    const i = k % n, j = (k / n) | 0;
    for (let b = Math.max(0, j - 1); b <= Math.min(n - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(n - 1, i + 1); a++) if (a !== i || b !== j) visit(a + b * n, a !== i && b !== j ? Math.SQRT2 : 1);
  };
  for (let k = 0; k < n * n; k++) { const i = k % n, j = (k / n) | 0; if (H[k] < WATER_LEVEL || !i || !j || i === n - 1 || j === n - 1) { filled[k] = H[k]; push(k); } }
  while (heap.length) {
    const k = pop();
    if (done[k]) continue;
    done[k] = 1; order.push(k);
    round(k, (q) => { if (!done[q] && filled[q] === Infinity) { filled[q] = Math.max(H[q], filled[k] + 1e-4); next[q] = k; push(q); } });
  }
  for (let k = 0; k < n * n; k++) { if (next[k] < 0) continue; let best = 0; round(k, (q, far) => { const down = (filled[k] - filled[q]) / far; if (down > best) { best = down; next[k] = q; } }); }
  const land = new Float32Array(n * n).fill(area);
  order.sort((a, b) => filled[b] - filled[a]);
  for (const k of order) if (next[k] >= 0 && H[k] >= WATER_LEVEL) land[next[k]] += land[k];
  return { filled, next, land };
};

type P = { x: number; z: number; land: number };

const smoothed = (p: P[], times: number): P[] => {
  for (let t = 0; t < times; t++) p = p.map((q, i) => (i === 0 || i === p.length - 1 ? q : { x: (p[i - 1].x + q.x * 2 + p[i + 1].x) / 4, z: (p[i - 1].z + q.z * 2 + p[i + 1].z) / 4, land: q.land }));
  return p;
};
/** The same way with a point every `gap` metres. */
const paced = (p: P[], gap: number): P[] => {
  const out = [p[0]];
  let left = gap;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], long = Math.hypot(b.x - a.x, b.z - a.z);
    let at = left;
    for (; at <= long; at += gap) { const t = at / long; out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, land: a.land + (b.land - a.land) * t }); }
    left = at - long;
  }
  return out;
};

const halfAt = (land: number): number => Math.min(BROOK.wide, BROOK.narrow + 1.15 * Math.sqrt(Math.max(0, land - BROOK.gathers) / 60000));

/** Trees whose foot is within `reach` of a place: where, and how much room they take. */
export const trunksNear = (x: number, z: number, reach: number): { x: number; z: number; r: number }[] => {
  const from = (v: number) => Math.floor((v + 2) / TREE_CELL) * TREE_CELL - 2, out: { x: number; z: number; r: number }[] = [];
  for (let tz = from(z - reach); tz <= z + reach; tz += TREE_CELL) for (let tx = from(x - reach); tx <= x + reach; tx += TREE_CELL) {
    const tree = rollTreeCell(tx, tz);
    if (tree) out.push({ x: tx + tree.offX, z: tz + tree.offZ, r: (tree.kind === TreeType.JUNGLE ? 1.9 : 0.75) * tree.size });
  }
  return out;
};

/** Land where no water runs above the ground: sand and snow, and the drained ground of a grove. */
const dry = (x: number, z: number): boolean => {
  const biome = BIOME_IDS[BiomeManager.getBiomeAt(x, z)];
  return (BARREN.has(biome) && biome !== BIOME_IDS.BEACH) || columnInfo(x, z).groveMod.useBarrenMaterial;
};

/** From the cells of the lattice to a way water would take: down the middle of its furrow, round the trees, in easy bends. */
const course = (cells: P[]): P[] | null => {
  let p = paced(smoothed(cells, 2), 1.5);
  // Into the deepest line of the furrow.
  for (let round = 0; round < 2; round++) {
    p = p.map((q, i) => {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], long = Math.hypot(b.x - a.x, b.z - a.z) || 1, sx = -(b.z - a.z) / long, sz = (b.x - a.x) / long;
      let low = heightAt(q.x, q.z) - 0.01, at = 0;
      for (const s of [-1.8, -1.2, -0.6, 0.6, 1.2, 1.8]) { const h = heightAt(q.x + sx * s, q.z + sz * s) + Math.abs(s) * 0.02; if (h < low) { low = h; at = s; } }
      return { x: q.x + sx * at, z: q.z + sz * at, land: q.land };
    });
    p = smoothed(p, 3);
  }
  // Round the trees.
  const trunks = new Map<string, { x: number; z: number; r: number }>();
  for (let i = 0; i < p.length; i += 3) for (const t of trunksNear(p[i].x, p[i].z, 6)) trunks.set(`${t.x},${t.z}`, t);
  for (let round = 0; round < 6; round++) {
    p = p.map((q) => {
      let { x, z } = q;
      for (const t of trunks.values()) {
        const dx = x - t.x, dz = z - t.z, far = Math.hypot(dx, dz), room = t.r + halfAt(q.land) + 0.25;
        if (far < room) { const k = far > 0.01 ? (room - far) / far : 0; x += dx * k + (far > 0.01 ? 0 : room); z += dz * k; }
      }
      return { x, z, land: q.land };
    });
    if (round < 5) p = smoothed(p, 1);
  }
  p = paced(p, 1);
  // Water does not climb.
  let least = Infinity;
  for (const q of p) { const h = heightAt(q.x, q.z); if (h > least + BROOK.hollow) return null; least = Math.min(least, h); }
  return p;
};

/** Never on the doorstep of a cave (a worker that asks has to look for mouths itself: `seekMouths`). */
const atCave = (x: number, z: number): boolean => mouthsAt(x, z).some((m) => awayFrom(m, x, z) < 8);

/** The brooks whose mouths lie in one square. */
export const findBrooks = (cx: number, cz: number): Brook[] => {
  const { cell, round, step } = BROOK, n = (cell + round * 2) / step, x0 = cx * cell - round, z0 = cz * cell - round;
  const H = new Float32Array(n * n);
  let top = -Infinity, low = Infinity;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const h = H[i + j * n] = heightAt(x0 + i * step, z0 + j * step); top = Math.max(top, h); low = Math.min(low, h); }
  if (low >= WATER_LEVEL || top < WATER_LEVEL + BROOK.fall) return [];
  const { next, land } = drain(H, n, step * step);
  const from = new Map<number, number[]>();
  for (let k = 0; k < n * n; k++) if (next[k] >= 0 && land[k] >= BROOK.gathers) { const l = from.get(next[k]); if (l) l.push(k); else from.set(next[k], [k]); }
  const at = (k: number): P => ({ x: x0 + (k % n) * step, z: z0 + ((k / n) | 0) * step, land: land[k] });

  const ways: { cells: P[]; fall: number }[] = [];
  for (let k = 0; k < n * n; k++) {
    if (H[k] < WATER_LEVEL || next[k] < 0 || H[next[k]] >= WATER_LEVEL || land[k] < BROOK.gathers) continue;
    const m = at(k);
    if (m.x < cx * cell || m.z < cz * cell || m.x >= (cx + 1) * cell || m.z >= (cz + 1) * cell) continue;
    // Up along the larger water, a little out into the river first.
    const cells = [at(next[k]), m];
    for (let c = k, long = 0; long < BROOK.most;) {
      const up = (from.get(c) ?? []).reduce((best, q) => (best < 0 || land[q] > land[best] ? q : best), -1);
      if (up < 0) break;
      const a = at(up), b = cells[cells.length - 1];
      long += Math.hypot(a.x - b.x, a.z - b.z);
      cells.push(a); c = up;
    }
    const last = cells[cells.length - 1];
    ways.push({ cells, fall: heightAt(last.x, last.z) - WATER_LEVEL });
  }
  const out: Brook[] = [], mouths: P[] = [];
  // The ones that fall most first, with a little chance.
  ways.sort((a, b) => b.fall * (0.6 + 0.8 * hash01(b.cells[1].x, 0, b.cells[1].z, 811)) - a.fall * (0.6 + 0.8 * hash01(a.cells[1].x, 0, a.cells[1].z, 811)));
  for (const { cells, fall } of ways) {
    if (out.length >= BROOK.share) break;
    if (fall < BROOK.fall || mouths.some((m) => Math.hypot(m.x - cells[1].x, m.z - cells[1].z) < BROOK.apart)) continue;
    let way: P[] = cells.slice();
    // It springs below the snow, and runs through no desert.
    const stop = way.findIndex((p, i) => i > 1 && dry(p.x, p.z));
    if (stop >= 0) way = way.slice(0, stop);
    if (way.length * step < BROOK.least) continue;
    const p = course(way.reverse());
    if (!p || p.length < BROOK.least || heightAt(p[0].x, p[0].z) - WATER_LEVEL < BROOK.fall * 0.6 || p.some((q) => atCave(q.x, q.z))) continue;
    mouths.push(cells[1]);
    const points = new Float32Array(p.length * STRIDE);
    p.forEach((q, i) => {
      // It begins as a wet place in the grass, and breathes a little on its way.
      const half = halfAt(q.land) * Math.min(1, 0.35 + i / 12) * (0.52 + 0.88 * hash01(Math.floor(q.x / 4), 0, Math.floor(q.z / 4), 812));
      points.set([q.x, q.z, half], i * STRIDE);
    });
    // Widths follow one another.
    for (let t = 0; t < 3; t++) for (let i = 1; i < p.length - 1; i++) points[i * STRIDE + 2] = (points[(i - 1) * STRIDE + 2] + points[i * STRIDE + 2] * 2 + points[(i + 1) * STRIDE + 2]) / 4;
    out.push({ id: `${cx},${cz}:${Math.round(cells[1].x)},${Math.round(cells[1].z)}`, points });
  }
  return out;
};

/** How far from the water's edge a brook is still felt by the ground (m). */
export const BANK = 2;

/** Wider than a piece of a brook and half its width together (m). */
const LONGEST = 3.4;
/** Where somebody lives none springs up: this far from what is built or was set down (m). */
const CLEAR = 4;

/** Whether somebody lives by this brook: `spots` is all that stands on the land. */
export const livedBy = (brook: Brook, spots: readonly { x: number; z: number }[]): boolean => {
  const one = new Brooks();
  one.set([brook]);
  return spots.some((s) => one.near(s.x, s.z, CLEAR) !== null);
};

/** The same brook as slim as brooks once were, for one that somebody already lives by. */
export const slimmed = (brook: Brook): Brook => ({ ...brook, points: brook.points.map((v, i) => (i % STRIDE === 2 ? Math.min(0.9, v * 0.6) : v)) });

/** The brooks of a world as everything that lives beside them asks for them. */
export class Brooks {
  /** Pieces of about a metre, from one point to the next, by the square they begin in. */
  private readonly squares = new Map<string, { x: number; z: number; half: number; dx: number; dz: number; wider: number; brook: Brook; i: number }[]>();
  private list: readonly Brook[] = [];
  /** What was found in each square that was looked at, `x,z`; the map asks for it. And the brooks that stay away because somebody lives there. */
  readonly found = new Map<string, readonly Brook[]>();
  shut: ReadonlySet<string> = new Set();
  /** Those that were found before and run, whatever was built beside them since. */
  runs: ReadonlySet<string> = new Set();
  /** Grows with every brook that is found. */
  version = 0;
  get all(): readonly Brook[] { return this.list; }

  set(list: readonly Brook[]): void {
    this.list = list; this.version++; this.squares.clear();
    for (const brook of list) for (let i = 0; i < brook.points.length / STRIDE; i++) {
      const at = (k: number) => { const o = Math.min(k, brook.points.length / STRIDE - 1) * STRIDE; return [brook.points[o], brook.points[o + 1], brook.points[o + 2]]; };
      const [x, z, half] = at(i), [nx, nz, next] = at(i + 1), key = `${Math.floor(x / 8)},${Math.floor(z / 8)}`, one = { x, z, half, dx: nx - x, dz: nz - z, wider: next - half, brook, i };
      const there = this.squares.get(key);
      if (there) there.push(one); else this.squares.set(key, [one]);
    }
  }

  /** The nearest point of any brook within `reach`: metres to its water's edge (negative in it). */
  near(x: number, z: number, reach = 4): { edge: number; x: number; z: number; brook: Brook; i: number } | null {
    let least = reach, found: { dx: number; dz: number; x: number; z: number; brook: Brook; i: number } | null = null, along = 0;
    for (let b = Math.floor((z - reach - LONGEST) / 8); b <= Math.floor((z + reach + LONGEST) / 8); b++) for (let a = Math.floor((x - reach - LONGEST) / 8); a <= Math.floor((x + reach + LONGEST) / 8); a++) {
      const pieces = this.squares.get(`${a},${b}`);
      if (pieces) for (const p of pieces) {
        // To the line between two points, not to the points: a narrow brook had gaps between them.
        const long = p.dx * p.dx + p.dz * p.dz, t = long > 0 ? Math.min(1, Math.max(0, ((x - p.x) * p.dx + (z - p.z) * p.dz) / long)) : 0;
        const d = Math.hypot(p.x + p.dx * t - x, p.z + p.dz * t - z) - p.half - p.wider * t;
        if (d < least) { least = d; found = p; along = t; }
      }
    }
    return found && { edge: least, x: found.x + found.dx * along, z: found.z + found.dz * along, brook: found.brook, i: found.i };
  }

  /** 0 away from it, 0.5 at the water's edge, up to 1 in it: what the ground, the grass and the plants read. */
  at(x: number, z: number): number {
    const n = this.list.length ? this.near(x, z, BANK) : null;
    return n ? Math.min(1, 0.5 - n.edge / (BANK * 2)) : 0;
  }

  /** How damp the bank is, 0..1: ferns stand there, not in the water. */
  damp(x: number, z: number): number {
    const v = this.at(x, z);
    return v > 0.47 ? 0 : Math.min(1, v * 3);
  }
}
export const brooks = new Brooks();
if (typeof window !== 'undefined') (window as unknown as { __brooks?: Brooks }).__brooks = brooks;
