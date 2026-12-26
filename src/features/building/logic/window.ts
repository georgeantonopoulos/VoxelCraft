import * as THREE from 'three';
import type { LogData } from '@/state/LogStore';
import { furnitureOf, isFitted, pieceHalfDepth } from './pieces';
import { UP, frameOf, isUpright } from './pieceFrame';

/**
 * A window is made to measure (pure). Leave a hole in a wall (short logs with a gap between them, a long one across the top), aim
 * at any side of the hole, and the frame takes the size of the hole. Where there is no hole it stands on what is aimed at, at the
 * size it left the bench with.
 */

export const WINDOW = {
  /** As it leaves the bench: height and half its width (m). */
  height: 0.8, halfWidth: 0.45,
  /** The smallest and largest hole it fits, across and up (m). */
  least: 0.36, wide: 1.7, tall: 1.5,
  /** Lumps of glass it takes, and the shortest board. */
  glass: 2, board: 1.2,
} as const;

/** How far in from the edge of a hole its middle is looked for. */
const STEP = 0.22;
/** How far its frame is let into the wood round it: logs are round. */
const LET_IN = 0.012;

/** What a piece fills in the plane of a wall: along it and up. */
interface Patch { from: number; to: number; low: number; high: number }

export interface Hole { center: THREE.Vector3; /** Along the wall. */ along: THREE.Vector3; halfWidth: number; height: number }

/** Along the wall a piece belongs to. */
export const lineOf = (l: LogData): THREE.Vector3 | null => {
  const f = frameOf(l), a = (isUpright(f) ? f.width : f.axis).clone().setY(0);
  return a.lengthSq() < 0.25 ? null : a.normalize();
};

/** Every piece that crosses the plane through `at` along `along`, seen in that plane. */
export const patchesIn = (placed: readonly LogData[], at: THREE.Vector3, along: THREE.Vector3): Patch[] => {
  const out = new THREE.Vector3().crossVectors(along, UP), patches: Patch[] = [];
  for (const l of placed) {
    if (l.onBench || furnitureOf(l.kind)) continue;
    const f = frameOf(l), half = pieceHalfDepth(l), d = f.center.clone().sub(at);
    const size = (dir: THREE.Vector3) => Math.abs(f.axis.dot(dir)) * l.length / 2 + Math.abs(f.width.dot(dir)) * l.radius + Math.abs(f.normal.dot(dir)) * half;
    if (Math.abs(d.dot(out)) > size(out)) continue;
    const x = d.dot(along), w = size(along), h = size(UP);
    patches.push({ from: x - w, to: x + w, low: d.y - h, high: d.y + h });
  }
  return patches;
};

/** The hole in the wall round one point of it: something under it, something on both sides, and over it if there is anything within reach. */
const holeRound = (patches: readonly Patch[], x: number, y: number): Patch | null => {
  if (patches.some((p) => x > p.from && x < p.to && y > p.low && y < p.high)) return null;
  const under = patches.filter((p) => x > p.from && x < p.to && p.high <= y);
  if (!under.length) return null;
  const low = Math.max(...under.map((p) => p.high));
  if (y - low > WINDOW.tall) return null;
  const beside = patches.filter((p) => y > p.low && y < p.high);
  const from = Math.max(-Infinity, ...beside.filter((p) => p.to <= x).map((p) => p.to)), to = Math.min(Infinity, ...beside.filter((p) => p.from >= x).map((p) => p.from));
  if (!(to - from >= WINDOW.least && to - from <= WINDOW.wide)) return null;
  // Whatever hangs into the hole anywhere across it, not only over its middle.
  const over = patches.filter((p) => p.to > from + 0.03 && p.from < to - 0.03 && p.low >= y).map((p) => p.low);
  const high = Math.min(low + WINDOW.tall, ...over);
  return high - low < WINDOW.least ? null : { from, to, low, high: over.length && high < low + WINDOW.tall ? high : low + Math.min(WINDOW.height, high - low) };
};

/** The hole the player looks at: over the wood they aim at, past its end, or under it. */
export const holeAt = (placed: readonly LogData[], target: LogData | undefined, point: THREE.Vector3): Hole | null => {
  if (!target || isFitted(target.kind) || furnitureOf(target.kind)) return null;
  const along = lineOf(target);
  if (!along) return null;
  const f = frameOf(target), aim = point.clone().sub(f.center), at = f.center.clone();
  const x = aim.dot(along), y = aim.y, end = isUpright(f) ? target.radius : target.length / 2, top = isUpright(f) ? target.length / 2 : pieceHalfDepth(target);
  const patches = patchesIn(placed, at, along), side = Math.sign(x) || 1;
  const tries: [number, number][] = [[x, top + STEP], [side * (end + STEP), y], [side * (end + STEP), 0], [x, -top - STEP], [-side * (end + STEP), 0]];
  for (const [tx, ty] of tries) {
    const hole = holeRound(patches, tx, ty);
    if (!hole) continue;
    return {
      center: at.addScaledVector(along, (hole.from + hole.to) / 2).setY(f.center.y + (hole.low + hole.high) / 2),
      along, halfWidth: (hole.to - hole.from) / 2 + LET_IN, height: hole.high - hole.low + LET_IN * 2,
    };
  }
  return null;
};

/** How its panes are parted: as many across and up as keep each near the size of a hand's glass. */
export const panesOf = (height: number, halfWidth: number): { across: number; up: number } => ({
  across: Math.max(1, Math.min(4, Math.round((halfWidth * 2) / 0.42))), up: Math.max(1, Math.min(4, Math.round(height / 0.42))),
});
