import * as THREE from 'three';
import type { LogData } from '@/state/LogStore';
import { furnitureOf, isBoard, isFitted, pieceHalfDepth, SHELF_THICKNESS } from './pieces';
import { UP, frameOf, isUpright, lyingQuat } from './pieceFrame';
import { boxOf, overlap } from './furniture';
import type { Placement, SnapInput } from './buildSnap';

/**
 * A shelf hangs on the side of a wall, a post or a standing board (pure). In
 * its own frame it runs along +Y, stands out from the wall along +X, and its
 * top is +Z. Nothing of a build rests on it; things are set down on it.
 */

/** Longest shelf, its depth at most, and the shortest worth hanging (m). */
export const SHELF = { longest: 1.2, halfDepth: 0.13, least: 0.45 } as const;
/** Aimed so near the height of a shelf beside it, it hangs level with that one (m). */
const LEVEL = 0.12, BESIDE = 2.2;
/** Its brackets reach so far below it (m). */
export const BRACKET = 0.15;

/** The upright face of a piece that was met: the way it faces, and how far it stands out from the piece's middle. */
const faceOf = (t: LogData, normal: THREE.Vector3): { out: THREE.Vector3; stands: number } | null => {
  const f = frameOf(t), met = normal.clone().setY(0);
  if (met.lengthSq() < 0.25) return null;
  if (isBoard(t.kind)) {
    // Only its broad side holds anything.
    const out = f.normal.clone().setY(0);
    if (out.lengthSq() < 0.9 || Math.abs(out.normalize().dot(met.normalize())) < 0.7) return null;
    return { out: out.multiplyScalar(Math.sign(out.dot(met))), stands: pieceHalfDepth(t) };
  }
  if (isUpright(f)) {
    // A post has four sides; round a standing log it goes where it is held.
    if (t.kind !== 'post') return { out: met.normalize(), stands: t.radius };
    const side = Math.abs(f.width.dot(met)) > Math.abs(f.normal.dot(met)) ? f.width : f.normal;
    return { out: side.clone().setY(0).normalize().multiplyScalar(Math.sign(side.dot(met))), stands: t.radius };
  }
  const out = new THREE.Vector3().crossVectors(UP, f.axis);
  // Not on the sawn end of a log.
  if (out.lengthSq() < 0.8 || Math.abs(out.normalize().dot(met.normalize())) < 0.7) return null;
  return { out: out.multiplyScalar(Math.sign(out.dot(met))), stands: t.radius };
};

const like = (c: LogData, position: THREE.Vector3, q: THREE.Quaternion): LogData => ({ ...c, state: 'placed', position: [position.x, position.y, position.z], rotation: [q.x, q.y, q.z, q.w] });

export const placeShelf = (i: SnapInput): Placement => {
  const c = i.carried, t = i.target;
  const face = t && !isFitted(t.kind) && !furnitureOf(t.kind) ? faceOf(t, i.normal) : null;
  if (!t || !face) return { position: i.point.clone().addScaledVector(UP, 0.1), rotation: lyingQuat(new THREE.Vector3().crossVectors(UP, i.view.clone().setY(0).negate().normalize())), valid: false };
  const { out, stands } = face, along = new THREE.Vector3().crossVectors(UP, out);
  const f = frameOf(t), rotation = lyingQuat(along);
  const at = i.point.clone();
  // On a post it is held in its middle; along a log it does not stand out over the end.
  const from = at.clone().sub(f.center).dot(along);
  const room = isUpright(f) && !isBoard(t.kind) ? 0 : isUpright(f) ? Infinity : Math.max(0, t.length / 2 - c.length / 2);
  at.addScaledVector(along, THREE.MathUtils.clamp(from, -room, room) - from);
  at.addScaledVector(out, f.center.clone().sub(at).dot(out) + stands + c.radius);
  for (const o of i.placed) {
    if (o.kind !== 'shelf' || Math.abs(o.position[1] - at.y) > LEVEL || Math.hypot(o.position[0] - at.x, o.position[2] - at.z) > BESIDE) continue;
    at.y = o.position[1];
    break;
  }
  // Clear of everything but the wall it hangs on, its brackets too.
  const own = boxOf(like(c, at.clone().addScaledVector(out, 0.02).addScaledVector(UP, -BRACKET / 2), rotation));
  own.half[0] -= 0.015;
  own.half[2] = (BRACKET + SHELF_THICKNESS) / 2 - 0.005;
  const free = !i.placed.some((o) => overlap(own, boxOf(o)));
  return { position: at, rotation, valid: free };
};

/** How far along it, from its middle, a shelf is looked at for a hold (share of its length). */
const HOLDS = [-0.38, 0, 0.38];

/** Is there wood behind it: in its middle, or on both sides of it? */
export const hangsOn = (shelf: LogData, wood: readonly LogData[]): boolean => {
  const f = frameOf(shelf);
  const held = HOLDS.filter((k) => {
    const back = f.center.clone().addScaledVector(f.axis, k * shelf.length).addScaledVector(f.width, -shelf.radius - 0.03);
    return wood.some((o) => {
      const s = frameOf(o), d = back.clone().sub(s.center);
      // Between two courses of round logs there is still the wall.
      return Math.abs(d.dot(s.axis)) <= o.length / 2 + 0.02 && Math.abs(d.dot(s.width)) <= o.radius + 0.02 && Math.abs(d.dot(s.normal)) <= pieceHalfDepth(o) + 0.03;
    });
  });
  return held.includes(0) || held.length === 2;
};
