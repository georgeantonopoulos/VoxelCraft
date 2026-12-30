import * as THREE from 'three';
import { pieceHalfDepth, type LogData } from '@/state/LogStore';
import { BENCH_SIZE, furnitureOf, type Furniture } from './pieces';
import { doorFrame, frameOf, isFlatFace, lyingQuat, type PieceFrame } from './pieceFrame';
import type { Placement, SnapInput } from './buildSnap';

/**
 * What stands on legs of its own: the workbench, the bed (pure; sizes in
 * pieces.ts, `furniture`). Each leg is as long as the ground under its own
 * foot asks (`feet`), so the top is level on a slope.
 */

/** The longest a leg may reach below the highest foot (m). */
const LONGEST_REACH = 0.55;
/** How deep the feet press into the ground (m). */
const FOOT_SINK = 0.03;
/** Free floor kept between the player's middle and the thing (m). */
const ELBOW_ROOM = 0.55;
/** Where the place aimed at is taken, the nearest free one within this is used (m). */
const GIVE_WAY = 0.6;

const footAt = (f: Pick<PieceFrame, 'center' | 'width' | 'axis'>, { foot }: Furniture['legs'][number]): THREE.Vector3 =>
  f.center.clone().addScaledVector(f.width, foot[0]).addScaledVector(f.axis, foot[1]);

const shapeOf = (l: Pick<LogData, 'kind'>): Furniture => furnitureOf(l.kind) ?? BENCH_SIZE;

/** The undersides of the four feet, in the world. */
export const feetOf = (l: LogData): THREE.Vector3[] => {
  const f = frameOf(l);
  const { legs, height } = shapeOf(l);
  return legs.map((leg, k) => footAt(f, leg).addScaledVector(f.normal, -height / 2 - (l.feet?.[k] ?? 0)));
};

/** A board laid flat: a floor, where it lies, and its top. */
interface Laid { f: PieceFrame; top: number; half: number; radius: number }
const laidIn = (placed: readonly LogData[]): Laid[] => placed.flatMap((l) => {
  if (l.kind !== 'plank' || l.onBench) return [];
  const f = frameOf(l);
  return isFlatFace(f) ? [{ f, top: f.center.y + 0.03, half: l.length / 2, radius: l.radius }] : [];
});

/** The ground, or the floor laid over it, near the height aimed at. */
const floorAt = (i: Pick<SnapInput, 'groundAt' | 'point'>, floor: readonly Laid[], x: number, z: number): number => {
  let y = i.groundAt(x, z);
  for (const { f, top, half, radius } of floor) {
    if (top < y || top > i.point.y + 0.3) continue;
    const dx = x - f.center.x, dz = z - f.center.z;
    if (Math.abs(dx * f.axis.x + dz * f.axis.z) <= half && Math.abs(dx * f.width.x + dz * f.width.z) <= radius + 0.01) y = top;
  }
  return y;
};

/** A piece as the box it fills: its middle, its three directions, half its size along each. */
export interface Box { center: THREE.Vector3; axes: [THREE.Vector3, THREE.Vector3, THREE.Vector3]; half: [number, number, number] }
export const boxOf = (l: LogData): Box => {
  const f = l.kind === 'door' ? doorFrame(l) : frameOf(l);
  if (l.rise) {
    // Only the flight itself: there is room under it.
    const up = f.axis.clone().multiplyScalar(l.length).addScaledVector(f.normal, l.rise), half = up.length() / 2;
    up.normalize();
    return { center: f.center.clone().addScaledVector(f.normal, -0.12), axes: [f.width, up, new THREE.Vector3().crossVectors(f.width, up)], half: [l.radius, half, 0.1] };
  }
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
export const overlap = (a: Box, b: Box): boolean => {
  if (a.center.distanceTo(b.center) > Math.hypot(...a.half) + Math.hypot(...b.half)) return false;
  const between = b.center.clone().sub(a.center);
  const reach = (x: Box, dir: THREE.Vector3) => x.axes.reduce((sum, axis, k) => sum + Math.abs(axis.dot(dir)) * x.half[k], 0);
  const dirs = [...a.axes, ...b.axes, ...a.axes.flatMap((x) => b.axes.map((y) => x.clone().cross(y)))];
  return dirs.every((dir) => dir.lengthSq() < 1e-6 || Math.abs(between.dot(dir)) < reach(a, dir) + reach(b, dir));
};

/** Does anything built stand where it would, or between it and the player? */
const isBlocked = (f: PieceFrame, size: Furniture, boxes: readonly Box[], eye: THREE.Vector3 | undefined): boolean => {
  // From a hand above the feet: an uneven floor board passes between the legs.
  const own: Box = { center: f.center.clone().setY(f.center.y + 0.04), axes: [f.width, f.axis, f.normal], half: [size.halfWidth, size.length / 2, size.height / 2 - 0.06] };
  if (boxes.some((box) => overlap(own, box))) return true;
  if (!eye) return false;
  // Pushed clear of the player it must not end up behind a wall.
  const way = f.center.clone().setY(f.center.y + size.height / 2).sub(eye);
  return boxes.some((box) => {
    const cut = throughBox(eye, way, box);
    return !!cut && cut[0] < 1;
  });
};

/** The heights it stands at over these grounds: its underside, and how far each leg reaches below it. */
const standOn = (grounds: number[]): { bottom: number; feet: [number, number, number, number] } => {
  const bottom = Math.min(Math.max(...grounds), Math.min(...grounds) + LONGEST_REACH);
  return { bottom, feet: grounds.map((g) => Math.max(0, bottom - g) + FOOT_SINK) as [number, number, number, number] };
};

/** Furniture of an old save set on its feet again where the land has changed under it. */
export const reseat = (piece: LogData, placed: LogData[], groundAt: (x: number, z: number) => number): LogData => {
  const f = frameOf(piece), { legs, height } = shapeOf(piece);
  const point = f.center.clone().setY(f.center.y - height / 2);
  const floor = laidIn(placed);
  const { bottom, feet } = standOn(legs.map((leg) => {
    const p = footAt(f, leg);
    return floorAt({ groundAt, point }, floor, p.x, p.z);
  }));
  return { ...piece, position: [piece.position[0], bottom + height / 2, piece.position[2]], feet };
};

/** Steps to the side to try when the place aimed at is taken, the nearest first: along the long side, along the depth. */
const STEPS: readonly (readonly [number, number])[] = (() => {
  const all: [number, number][] = [];
  for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) all.push([a * GIVE_WAY / 4, b * GIVE_WAY / 4]);
  return all.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
})();

/** Across the view on level feet, never on top of the player; along a wall when it is held into one. `across`: the heading its long side takes. */
export const placeFurniture = (i: SnapInput, size: Furniture, across: THREE.Vector3): Placement => {
  const rotation = lyingQuat(across);
  const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(rotation);
  const width = new THREE.Vector3(1, 0, 0).applyQuaternion(rotation);
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(rotation);
  const ahead = i.view.clone().setY(0);
  if (ahead.lengthSq() > 1e-6) ahead.normalize();
  const need = Math.abs(ahead.dot(axis)) * size.length / 2 + Math.abs(ahead.dot(width)) * size.halfWidth + ELBOW_ROOM;
  /** How far short of clear of the player a place is. */
  const short = (p: THREE.Vector3) => (i.eye && ahead.lengthSq() > 0 ? need - (p.x - i.eye.x) * ahead.x - (p.z - i.eye.z) * ahead.z : 0);
  const aim = i.point.clone();
  if (short(aim) > 0) aim.addScaledVector(ahead, short(aim));

  const far = size.length + 1;
  const boxes = i.placed.map(boxOf).filter((b) => b.center.distanceTo(aim) < far + Math.hypot(...b.half));
  const floor = laidIn(i.placed);
  const blockedAt = (position: THREE.Vector3) => isBlocked({ center: position, q: rotation, axis, width, normal }, size, boxes, i.eye);
  const standAt = (at: THREE.Vector3): Placement & { ground: boolean } => {
    const grounds = size.legs.map((leg) => {
      const p = footAt({ center: at, axis, width }, leg);
      return floorAt(i, floor, p.x, p.z);
    });
    const high = Math.max(...grounds);
    const position = at.clone().setY(high + size.height / 2);
    const ground = high - Math.min(...grounds) <= LONGEST_REACH
      // Not across a hump that would reach the top.
      && floorAt(i, floor, at.x, at.z) < high + size.height * 0.5
      && Math.abs(high - i.point.y) < 1.2;
    return { position, rotation, ground, valid: ground && !blockedAt(position), feet: standOn(grounds).feet };
  };
  const first = standAt(aim);
  // Only something built can be stepped clear of; where the ground is wrong the player aims elsewhere.
  if (first.valid || !first.ground) return first;
  for (const [a, b] of STEPS) {
    const at = aim.clone().addScaledVector(axis, a).addScaledVector(width, b);
    if (short(at) > 0.01) continue;
    // Asked every frame: the ground, the dear part, only where nothing built is in the way at this height.
    if (blockedAt(at.clone().setY(first.position.y))) continue;
    const p = standAt(at);
    if (p.valid) return p;
  }
  return first;
};

/**
 * The furniture a look goes into, open legs and all: where it enters and
 * leaves the space it takes up. Looks between the legs would miss it.
 */
export const furnitureInSight = (logs: Iterable<LogData>, origin: THREE.Vector3, dir: THREE.Vector3, reach: number): { piece: LogData; enter: number; leave: number } | null => {
  let best: { piece: LogData; enter: number; leave: number } | null = null;
  for (const l of logs) {
    if (!furnitureOf(l.kind) || l.state !== 'placed') continue;
    const cut = throughBox(origin, dir, boxOf(l));
    if (cut && cut[0] <= reach && (!best || cut[0] < best.enter)) best = { piece: l, enter: cut[0], leave: cut[1] };
  }
  return best;
};
