import * as THREE from 'three';
import type { LogData } from '@/state/LogStore';
import { furnitureOf, isFitted, pieceHalfDepth } from './pieces';
import { UP, frameOf } from './pieceFrame';
import { lineOf, patchesIn } from './window';

/**
 * The boards that close the end of a house between the top of its wall and
 * its roof (pure). Made to measure: aimed at that wall, a gable takes the
 * outline of what is open over it, a triangle with its lower corners cut off,
 * or half of one beside a post.
 */

/** How far along from its middle the highest point is, and how high it is at its left and right end (m over its foot). */
export type Peak = [x: number, left: number, right: number];

export const GABLE = {
  /** As it leaves the bench: height, half its width, and its outline. */
  height: 0.7, halfWidth: 0.55, peak: [0, 0.14, 0.14] as Peak,
  /** The smallest and the widest opening it closes (m), and the shortest log. */
  least: 0.4, low: 0.22, wide: 6, log: 1.2,
  /** Width of one of its boards (m). */
  board: 0.21,
} as const;

/** The samples of the roof's line are this far apart (m). */
const STEP = 0.02;
/** A roof that ends this near the wall still goes over it, and a gap this wide between two boards is roof too (m). */
const NEAR = 0.16, GAP = 0.36;
/** Let in under the roof and into the wood below (m). */
const LET_IN = 0.012;

/** A board that leans: roof only, never part of a wall. */
const leans = (l: LogData): boolean => { const y = Math.abs(frameOf(l).normal.y); return l.kind === 'roof' || (l.kind === 'plank' && y > 0.25 && y < 0.97); };

/** Tops this close to each other are one wall top, and pieces this close side by side are one wall (m). */
const LEVEL = 0.04, JOINT = 0.08;

/** The undersides of all boards over or under a point of the wall, from `at.y`; `inside` is the side of the wall (along x up) the house is on. */
const roofOver = (placed: readonly LogData[], at: THREE.Vector3, along: THREE.Vector3): { boardsAt: (s: number) => number[]; inside: number } => {
  const out = new THREE.Vector3().crossVectors(along, UP), boards = placed.filter((l) => !l.onBench && (l.kind === 'roof' || l.kind === 'plank')).flatMap((l) => {
    const f = frameOf(l), n = f.normal.clone().multiplyScalar(f.normal.y < 0 ? -1 : 1);
    if (n.y < 0.25) return [];
    const d = f.center.clone().sub(at).addScaledVector(n, -pieceHalfDepth(l));
    if (Math.abs(d.dot(out)) > l.length / 2 + l.radius + NEAR) return [];
    return [{ l, f, n, d }];
  });
  const p = new THREE.Vector3();
  const boardsAt = (s: number): number[] => {
    const all: number[] = [];
    for (const { l, f, n, d } of boards) {
      p.copy(along).multiplyScalar(s);
      p.y = n.dot(d.clone().sub(p)) / n.y;
      const y = p.y, from = p.sub(d);
      if (Math.abs(from.dot(f.axis)) > l.length / 2 + 0.02 || Math.abs(from.dot(f.width)) > l.radius + NEAR) continue;
      all.push(y);
    }
    return all;
  };
  return { boardsAt, inside: Math.sign(placed.reduce((sum, l) => (leans(l) && !l.onBench && Math.hypot(l.position[0] - at.x, l.position[2] - at.z) < GABLE.wide ? sum + out.x * (l.position[0] - at.x) + out.z * (l.position[2] - at.z) : sum), 0)) };
};

export interface Gap { center: THREE.Vector3; along: THREE.Vector3; halfWidth: number; height: number; peak: Peak }

/** What is open between the wall that is looked at and the roof over it. */
export const gableAt = (placed: readonly LogData[], target: LogData | undefined, point: THREE.Vector3): Gap | null => {
  if (!target || target.kind === 'roof' || isFitted(target.kind) || furnitureOf(target.kind)) return null;
  const along = lineOf(target);
  if (!along) return null;
  const at = frameOf(target).center, { boardsAt, inside } = roofOver(placed, at, along), patches = patchesIn(placed.filter((l) => !leans(l)), at, along);
  const x = point.clone().sub(at).dot(along), highest = Math.max(...boardsAt(x));
  // The top of the wall there: aimed at from any height.
  const under = patches.filter((p) => x > p.from && x < p.to && (p.low + p.high) / 2 < highest).sort((a, b) => b.high - a.high)[0];
  if (!under) return null;
  // The wall goes on in whatever ends level beside it: standing boards, a course of two logs.
  const wall = { from: under.from, to: under.to, high: under.high };
  for (let grown = true; grown;) {
    grown = false;
    for (const p of patches) {
      if (Math.abs(p.high - under.high) > LEVEL || p.from > wall.to + JOINT || p.to < wall.from - JOINT || (p.from >= wall.from && p.to <= wall.to)) continue;
      wall.from = Math.min(wall.from, p.from); wall.to = Math.max(wall.to, p.to); wall.high = Math.max(wall.high, p.high); grown = true;
    }
  }
  const base = wall.high;
  // What lies lower than the top of the wall is a floor.
  const roof = (s: number): number | null => { const over = boardsAt(s).filter((y) => y > base + 0.03); return over.length ? Math.min(...over) : null; };
  const over = roof(x);
  if (over === null || over - base < 0.05) return null;
  const beside = patches.filter((p) => p.low < base + 0.05 && p.high > base + 0.05);
  const ends = [Math.max(wall.from, ...beside.filter((p) => p.to <= x).map((p) => p.to)), Math.min(wall.to, ...beside.filter((p) => p.from >= x).map((p) => p.from))];
  // As far to both sides as there is roof over it.
  const reach = (way: 1 | -1): { s: number; y: number }[] => {
    const line: { s: number; y: number }[] = [], far = Math.abs(ends[way < 0 ? 0 : 1] - x), steps = Math.ceil(far / STEP);
    for (let k = 1, missed = 0; k <= steps; k++) {
      const s = x + way * Math.min(far, k * STEP), y = roof(s);
      if (y === null) { missed += STEP; if (missed > GAP) break; continue; }
      missed = 0; line.push({ s, y });
    }
    return line;
  };
  const line = [...reach(-1).reverse(), { s: x, y: over }, ...reach(1)];
  const from = line[0].s, to = line[line.length - 1].s, top = line.reduce((a, b) => (b.y > a.y ? b : a));
  const height = top.y - base + LET_IN * 2;
  if (to - from < GABLE.least || to - from > GABLE.wide || height < GABLE.low) return null;
  const middle = (from + to) / 2, halfWidth = (to - from) / 2 + LET_IN, foot = base - LET_IN;
  const center = at.clone().addScaledVector(along, middle).setY(at.y + foot + height / 2);
  const x0 = THREE.MathUtils.clamp(top.s - middle, -halfWidth, halfWidth), left = line[0].y - foot + LET_IN, right = line[line.length - 1].y - foot + LET_IN;
  // Its face looks out, its back into the house.
  return inside > 0 ? { center, along: along.clone().negate(), halfWidth, height, peak: [-x0, right, left] } : { center, along, halfWidth, height, peak: [x0, left, right] };
};

/** Its outline from the left foot round to the right one, the middle of its height at 0. */
export const outlineOf = (height: number, halfWidth: number, [x, left, right]: Peak, from = -halfWidth, to = halfWidth): [number, number][] => {
  const h = (s: number) => (s < x ? left + (height - left) * ((s + halfWidth) / Math.max(1e-6, x + halfWidth)) : right + (height - right) * ((halfWidth - s) / Math.max(1e-6, halfWidth - x)));
  const low = -height / 2, at = (s: number): [number, number] => [s, low + Math.max(0.01, s === x ? height : h(s))];
  return [[from, low], [to, low], at(to), ...(x > from + 0.004 && x < to - 0.004 ? [at(x)] : []), at(from)];
};
