import * as THREE from 'three';
import type { LogData } from '@/state/LogStore';
import type { Placement, SnapInput } from './buildSnap';
import { furnitureOf, isBoard, isFitted, pieceHalfDepth, STAIRS } from './pieces';
import { frameOf, isFlatFace, isUpright, lyingQuat, type PieceFrame } from './pieceFrame';

/**
 * Stairs lead from the edge of a floor, a sill or a wall top down to the
 * ground or a lower floor (pure). Made to measure: as steep as `STAIRS.run`
 * says, and as long as it takes to get down. In their own frame they climb
 * along +Y, +X is across and +Z up; `length` is how far they reach out,
 * `rise` how high they go.
 */

/** Steps of a flight: how many risers, how high each is, and how deep its tread (m). */
export const stepsOf = (run: number, rise: number): { count: number; high: number; deep: number } => {
  const count = Math.max(2, Math.round(rise / STAIRS.step));
  return { count, high: rise / count, deep: run / count };
};

/** Points of its walk, in its own frame: half a step under the front edges of the treads, so that feet are neither in them nor above. */
export const walkOf = (run: number, rise: number): { foot: [y: number, z: number]; head: [y: number, z: number] } => {
  const { high } = stepsOf(run, rise);
  return { foot: [-run / 2, -rise / 2 - high / 2], head: [run / 2, rise / 2 - high / 2] };
};

/** Pieces whose tops are this close are one floor; a gap this wide between two of them is no edge (m). */
const LEVEL = 0.1, JOINT = 0.1;
/** How far from the place aimed at the edge is looked for (m). */
const EDGE = 2.5;
const FINE = 0.02;

interface Wood { l: LogData; f: PieceFrame; top: number; low: number }

/** What one can stand on: upright pieces, lying logs, flat boards. */
const woodIn = (placed: readonly LogData[]): Wood[] => placed.flatMap((l) => {
  if (l.onBench || isFitted(l.kind) || furnitureOf(l.kind)) return [];
  const f = frameOf(l), up = isUpright(f), half = up ? l.length / 2 : pieceHalfDepth(l);
  if (isBoard(l.kind) && !up && !isFlatFace(f)) return [];
  return [{ l, f, top: f.center.y + half, low: f.center.y - half }];
});

/** Is this point over the piece, seen from above? */
const covers = ({ l, f }: Wood, x: number, z: number, more = 0): boolean => {
  const dx = x - f.center.x, dz = z - f.center.z, on = (a: THREE.Vector3, half: number) => Math.abs(dx * a.x + dz * a.z) <= half + more;
  return isUpright(f) ? on(f.width, l.radius) && on(f.normal, pieceHalfDepth(l)) : on(f.axis, l.length / 2) && on(f.width, l.radius);
};

/** The top of whatever is stacked on this piece here: a wall is climbed to its top, a beam to the floor over it. */
const topOver = (wood: readonly Wood[], from: Wood, x: number, z: number): number => {
  let top = from.top;
  for (let k = 0; k < 40; k++) {
    const next = wood.find((w) => w.top > top + 0.01 && w.low < top + LEVEL && covers(w, x, z, 0.03));
    if (!next) return top;
    top = next.top;
  }
  return top;
};

/** Down from the edge at `x`, `z` along `out`: how far until it meets the ground or a floor. Null: too low, or too far down. */
const reachOf = (i: SnapInput, wood: readonly Wood[], top: number, x: number, z: number, out: THREE.Vector3): number | null => {
  let over = 0;
  for (let s = STAIRS.least * STAIRS.run; s <= STAIRS.most * STAIRS.run; s += 0.05) {
    const px = x + out.x * s, pz = z + out.z * s, y = top - s / STAIRS.run;
    let floor = i.groundAt(px, pz);
    for (const w of wood) if (w.top > floor && w.top < top - STAIRS.least / 2 && covers(w, px, pz)) floor = w.top;
    // Between this step and the last it met the ground.
    if (y <= floor) return y < floor - 0.3 ? null : s - 0.05 * (over > 0 ? (floor - y) / (floor - y + over) : 0);
    over = y - floor;
  }
  return null;
};

/** A point inside a placed piece? A door is left out: it swings. */
const inside = (l: LogData, p: THREE.Vector3): boolean => {
  if (l.kind === 'door' || l.onBench) return false;
  const f = frameOf(l), d = p.clone().sub(f.center), slope = l.rise ? d.dot(f.axis) * (l.rise / l.length) : 0;
  return Math.abs(d.dot(f.axis)) < l.length / 2 && Math.abs(d.dot(f.width)) < l.radius && Math.abs(d.dot(f.normal) - slope) < (l.rise ? 0.15 : pieceHalfDepth(l));
};

/** Room for the flight and for whoever walks on it? */
const isFree = (i: SnapInput, at: { x: number; z: number }, top: number, out: THREE.Vector3, run: number): boolean => {
  const across = new THREE.Vector3(-out.z, 0, out.x), p = new THREE.Vector3();
  for (let s = 0.08; s < run - 0.3; s += 0.12) for (const side of [-0.95, 0, 0.95]) for (const up of [-0.05, 0.4, 1, 1.5]) {
    p.set(at.x, top - s / STAIRS.run + up, at.z).addScaledVector(out, s).addScaledVector(across, side * STAIRS.halfWidth);
    // Along the wall it goes up to, a round log bulges a little further than its top.
    if (up < 0 && s < 0.25) continue;
    if (i.placed.some((l) => inside(l, p))) return false;
  }
  return true;
};

export const placeStairs = (i: SnapInput): Placement => {
  const own = { length: STAIRS.own * STAIRS.run, radius: STAIRS.halfWidth, rise: STAIRS.own };
  const nowhere = (): Placement => {
    const way = i.view.clone().setY(0);
    return { position: i.point.clone().setY(i.point.y + own.rise / 2), rotation: lyingQuat(way.lengthSq() < 1e-4 ? new THREE.Vector3(0, 0, 1) : way), valid: false, size: own };
  };
  const wood = woodIn(i.placed), from = wood.find((w) => w.l.id === i.target?.id);
  if (!from) return nowhere();
  // A little into the wood from where it was met.
  const { x, z } = i.point.clone().addScaledVector(i.normal, -0.04);
  const top = topOver(wood, from, x, z), level = wood.filter((w) => Math.abs(w.top - top) < LEVEL);
  // Out of the side that was met; seen from above away from who stands on it, from below towards them.
  const met = i.normal.clone().setY(0), eye = i.eye ?? i.point.clone().sub(i.view);
  const above = eye.y > top + 0.5 && level.some((w) => covers(w, eye.x, eye.z, 0.2));
  const want = met.length() > 0.7 ? met : above ? i.view.clone().setY(0) : eye.clone().sub(i.point).setY(0);
  const along = (isUpright(from.f) ? from.f.width : from.f.axis).clone().setY(0).normalize(), over = new THREE.Vector3(-along.z, 0, along.x);
  const ways = [along, along.clone().negate(), over, over.clone().negate()].sort((a, b) => b.dot(want) - a.dot(want));
  let first: Placement | null = null;
  // Only the sides that are looked at, never one behind.
  for (const out of ways.filter((w) => w.dot(want) > 0.4 * want.length())) {
    const on = (s: number, side = 0): boolean => level.some((w) => covers(w, x + out.x * s - out.z * side, z + out.z * s + out.x * side));
    let edge = 0;
    for (let s = 0; s <= EDGE && s - edge < JOINT; s += FINE) if (on(s)) edge = s;
    if (edge > EDGE - JOINT) continue;
    // Not half over the end of the floor, if it is wide enough.
    let side = 0;
    const holds = (k: number): boolean => on(edge - 0.02, k + STAIRS.halfWidth * 0.9) && on(edge - 0.02, k - STAIRS.halfWidth * 0.9);
    for (let k = 0; k <= STAIRS.halfWidth; k += 0.03) { const s = [k, -k].find(holds); if (s !== undefined) { side = s; break; } }
    const at = { x: x + out.x * edge - out.z * side, z: z + out.z * edge + out.x * side };
    const run = reachOf(i, wood, top, at.x, at.z, out);
    if (run === null) continue;
    const rise = run / STAIRS.run;
    const place: Placement = {
      position: new THREE.Vector3(at.x + out.x * run / 2, top - rise / 2, at.z + out.z * run / 2), rotation: lyingQuat(out.clone().negate()),
      valid: isFree(i, at, top, out, run), size: { length: run, radius: STAIRS.halfWidth, rise },
    };
    if (place.valid) return place;
    first ??= place;
  }
  return first ?? nowhere();
};

/** Held when its foot stands on something and its head leans on wood. */
export const leansOn = (stairs: LogData, wood: readonly LogData[], onGround: (p: THREE.Vector3) => boolean): boolean => {
  const f = frameOf(stairs), rise = stairs.rise ?? STAIRS.own;
  const at = (x: number, y: number, z: number) => f.center.clone().addScaledVector(f.width, x).addScaledVector(f.axis, y).addScaledVector(f.normal, z);
  const touches = (p: THREE.Vector3): boolean => wood.some((l) => {
    const o = frameOf(l), d = p.clone().sub(o.center), near = 0.12;
    return Math.abs(d.dot(o.axis)) <= l.length / 2 + near && Math.abs(d.dot(o.width)) <= l.radius + near && Math.abs(d.dot(o.normal)) <= pieceHalfDepth(l) + near;
  });
  const sides = [-0.7, 0, 0.7].map((k) => k * stairs.radius);
  return sides.some((x) => { const p = at(x, -stairs.length / 2, -rise / 2); return onGround(p) || touches(p); })
    && sides.some((x) => touches(at(x, stairs.length / 2 + 0.04, rise / 2 - 0.05)));
};
