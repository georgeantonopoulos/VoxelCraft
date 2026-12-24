import * as THREE from 'three';
import { BENCH_SIZE, pieceHalfDepth, type LogData } from '@/state/LogStore';
import { doorFrame, frameOf, isFlatFace, lyingQuat, type PieceFrame } from './pieceFrame';
import type { Placement, SnapInput } from './buildSnap';

/**
 * The workbench built in one go from the boards in the arms (pure). It is a
 * piece like any other (kind 'bench'): long axis +Y, width +X, top +Z, its
 * middle half a bench height under the top. Each leg is as long as the ground
 * under its own foot asks (`feet`), so the top is level on a slope.
 */

/** Length of board a bench takes (m): two boards split from any trunk, or three halves. */
export const BENCH_BOARDS = 4.4;
/** The longest a leg may reach below the highest foot (m). */
const LONGEST_REACH = 0.55;
/** How deep the feet press into the ground (m). */
const FOOT_SINK = 0.03;
/** Free floor kept between the player's middle and the bench (m). */
const ELBOW_ROOM = 0.55;

const { length: L, halfWidth: W, height: H } = BENCH_SIZE;

/** Where the legs join the top and where they stand, in the bench's own frame. */
export const LEGS = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => ({
  top: [x * (W - 0.12), y * (L / 2 - 0.27)] as const,
  foot: [x * (W - 0.04), y * (L / 2 - 0.2)] as const,
}));

const isBenchBoard = (l: LogData): boolean => l.kind === 'plank' && l.radius >= 0.09;

/** The boards of a load that a bench would use up (the last taken up first), or null when there are too few. */
export const boardsForBench = (load: (LogData | undefined)[]): LogData[] | null => {
  const used: LogData[] = [];
  let sum = 0;
  for (let i = load.length - 1; i >= 0; i--) {
    const l = load[i];
    if (!l || !isBenchBoard(l)) continue;
    used.push(l);
    sum += l.length;
    if (sum >= BENCH_BOARDS - 1e-6) return used;
  }
  return null;
};

const footAt = (f: Pick<PieceFrame, 'center' | 'width' | 'axis'>, k: number): THREE.Vector3 =>
  f.center.clone().addScaledVector(f.width, LEGS[k].foot[0]).addScaledVector(f.axis, LEGS[k].foot[1]);

/** The undersides of the four feet, in the world. */
export const feetOf = (l: LogData): THREE.Vector3[] => {
  const f = frameOf(l);
  return LEGS.map((_, k) => footAt(f, k).addScaledVector(f.normal, -H / 2 - (l.feet?.[k] ?? 0)));
};

/** The ground, or the floor laid over it, near the height aimed at. */
const floorAt = (i: Pick<SnapInput, 'placed' | 'groundAt' | 'point'>, x: number, z: number): number => {
  let y = i.groundAt(x, z);
  for (const l of i.placed) {
    if (l.kind !== 'plank' || l.onBench) continue;
    const f = frameOf(l);
    const top = f.center.y + 0.03;
    if (!isFlatFace(f) || top < y || top > i.point.y + 0.3) continue;
    const d = new THREE.Vector3(x - f.center.x, 0, z - f.center.z);
    if (Math.abs(d.dot(f.axis)) <= l.length / 2 && Math.abs(d.dot(f.width)) <= l.radius + 0.01) y = top;
  }
  return y;
};

/** A piece as the box it fills: its middle, its three directions, half its size along each. */
interface Box { center: THREE.Vector3; axes: [THREE.Vector3, THREE.Vector3, THREE.Vector3]; half: [number, number, number] }
const boxOf = (l: LogData): Box => {
  const f = l.kind === 'door' ? doorFrame(l) : frameOf(l);
  return { center: f.center, axes: [f.width, f.axis, f.normal], half: [l.radius, l.length / 2, pieceHalfDepth(l)] };
};

/** Where a line goes into a box and comes out of it, as a share of `dir` (null: it misses). */
const throughBox = (origin: THREE.Vector3, dir: THREE.Vector3, box: Box): [number, number] | null => {
  const o = origin.clone().sub(box.center);
  let enter = 0, leave = Infinity;
  for (let k = 0; k < 3; k++) {
    const from = o.dot(box.axes[k]), step = dir.dot(box.axes[k]), half = box.half[k];
    if (Math.abs(step) < 1e-6) { if (Math.abs(from) > half) return null; continue; }
    const a = (-half - from) / step, b = (half - from) / step;
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
  }
  return enter <= leave ? [enter, leave] : null;
};

/** Do two boxes overlap? They are apart when some direction separates them. */
const overlap = (a: Box, b: Box): boolean => {
  const between = b.center.clone().sub(a.center);
  const reach = (x: Box, dir: THREE.Vector3) => x.axes.reduce((sum, axis, k) => sum + Math.abs(axis.dot(dir)) * x.half[k], 0);
  const dirs = [...a.axes, ...b.axes, ...a.axes.flatMap((x) => b.axes.map((y) => x.clone().cross(y)))];
  return dirs.every((dir) => dir.lengthSq() < 1e-6 || Math.abs(between.dot(dir)) < reach(a, dir) + reach(b, dir));
};

/** Does anything built stand where the bench would, or between it and the player? */
const isBlocked = (f: PieceFrame, i: SnapInput): boolean => {
  // From a hand above the feet: an uneven floor board passes between the legs.
  const bench: Box = { center: f.center.clone().setY(f.center.y + 0.04), axes: [f.width, f.axis, f.normal], half: [W, L / 2, H / 2 - 0.06] };
  const boxes = i.placed.map(boxOf);
  if (boxes.some((box) => overlap(bench, box))) return true;
  if (!i.eye) return false;
  // Pushed clear of the player it must not end up behind a wall.
  const way = f.center.clone().setY(f.center.y + H / 2).sub(i.eye);
  return boxes.some((box) => {
    const cut = throughBox(i.eye!, way, box);
    return !!cut && cut[0] < 1;
  });
};

/** The heights a bench stands at over these grounds: its underside, and how far each leg reaches below it. */
const standOn = (grounds: number[]): { bottom: number; feet: [number, number, number, number] } => {
  const bottom = Math.min(Math.max(...grounds), Math.min(...grounds) + LONGEST_REACH);
  return { bottom, feet: grounds.map((g) => Math.max(0, bottom - g) + FOOT_SINK) as [number, number, number, number] };
};

/** A bench of an old save set on its feet again where the land has changed under it. */
export const reseatBench = (bench: LogData, placed: LogData[], groundAt: (x: number, z: number) => number): LogData => {
  const f = frameOf(bench);
  const point = f.center.clone().setY(f.center.y - H / 2);
  const { bottom, feet } = standOn(LEGS.map((_, k) => {
    const p = footAt(f, k);
    return floorAt({ placed, groundAt, point }, p.x, p.z);
  }));
  return { ...bench, position: [bench.position[0], bottom + H / 2, bench.position[2]], feet };
};

/** Across the view on level feet, never on top of the player. `across`: the heading its long side takes. */
export const placeWorkbench = (i: SnapInput, across: THREE.Vector3): Placement => {
  const rotation = lyingQuat(across);
  const at = i.point.clone();
  const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(rotation);
  const width = new THREE.Vector3(1, 0, 0).applyQuaternion(rotation);
  if (i.eye) {
    const ahead = i.view.clone().setY(0);
    if (ahead.lengthSq() > 1e-6) {
      ahead.normalize();
      const need = Math.abs(ahead.dot(axis)) * L / 2 + Math.abs(ahead.dot(width)) * W + ELBOW_ROOM;
      const have = (at.x - i.eye.x) * ahead.x + (at.z - i.eye.z) * ahead.z;
      if (have < need) at.addScaledVector(ahead, need - have);
    }
  }
  const grounds = LEGS.map((_, k) => {
    const p = footAt({ center: at, axis, width }, k);
    return floorAt(i, p.x, p.z);
  });
  const high = Math.max(...grounds);
  const position = at.clone().setY(high + H / 2);
  const { feet } = standOn(grounds);
  const frame: PieceFrame = { center: position, q: rotation, axis, width, normal: new THREE.Vector3(0, 0, 1).applyQuaternion(rotation) };
  const valid = high - Math.min(...grounds) <= LONGEST_REACH
    // Not across a hump that would reach the top.
    && floorAt(i, at.x, at.z) < high + H * 0.5
    && Math.abs(high - i.point.y) < 1
    && !isBlocked(frame, i);
  return { position, rotation, valid, feet };
};

/**
 * The placed bench a look goes into, open legs and all: where it enters and
 * leaves the space the bench takes up. Looks between the legs would miss it.
 */
export const benchInSight = (logs: Iterable<LogData>, origin: THREE.Vector3, dir: THREE.Vector3, reach: number): { bench: LogData; enter: number; leave: number } | null => {
  let best: { bench: LogData; enter: number; leave: number } | null = null;
  for (const l of logs) {
    if (l.kind !== 'bench' || l.state !== 'placed') continue;
    const cut = throughBox(origin, dir, boxOf(l));
    if (cut && cut[0] <= reach && (!best || cut[0] < best.enter)) best = { bench: l, enter: cut[0], leave: cut[1] };
  }
  return best;
};
