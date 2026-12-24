import * as THREE from 'three';
import { BENCH_SIZE, type LogData } from '@/state/LogStore';
import { frameOf, isFlatFace, lyingQuat, type PieceFrame } from './pieceFrame';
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
const floorAt = (i: SnapInput, x: number, z: number): number => {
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

/** Does anything built stand where the bench would? */
const isBlocked = (f: PieceFrame, placed: LogData[]): boolean => placed.some((l) => {
  const o = frameOf(l);
  const r = l.kind === 'bench' ? W : l.kind === 'plank' || l.kind === 'roof' || l.kind === 'door' ? 0.04 : l.radius;
  const steps = Math.max(2, Math.ceil(l.length / 0.2));
  for (let k = 0; k <= steps; k++) {
    const d = o.center.clone().addScaledVector(o.axis, (k / steps - 0.5) * l.length).sub(f.center);
    if (Math.abs(d.dot(f.width)) < W + r && Math.abs(d.dot(f.axis)) < L / 2 + r && Math.abs(d.dot(f.normal)) < H / 2 - 0.02) return true;
  }
  return false;
});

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
  const feet = grounds.map((g) => high - g + FOOT_SINK) as [number, number, number, number];
  const frame: PieceFrame = { center: position, q: rotation, axis, width, normal: new THREE.Vector3(0, 0, 1).applyQuaternion(rotation) };
  const valid = high - Math.min(...grounds) <= LONGEST_REACH
    // Not across a hump that would reach the top.
    && floorAt(i, at.x, at.z) < high + H * 0.5
    && Math.abs(high - i.point.y) < 1
    && !isBlocked(frame, i.placed);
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
    const f = frameOf(l);
    const o = origin.clone().sub(f.center);
    let enter = 0, leave = Infinity;
    for (const [axis, half] of [[f.width, W], [f.axis, L / 2], [f.normal, H / 2]] as const) {
      const from = o.dot(axis), step = dir.dot(axis);
      if (Math.abs(step) < 1e-6) { if (Math.abs(from) > half) leave = -1; continue; }
      const a = (-half - from) / step, b = (half - from) / step;
      enter = Math.max(enter, Math.min(a, b));
      leave = Math.min(leave, Math.max(a, b));
    }
    if (enter <= leave && enter <= reach && (!best || enter < best.enter)) best = { bench: l, enter, leave };
  }
  return best;
};
