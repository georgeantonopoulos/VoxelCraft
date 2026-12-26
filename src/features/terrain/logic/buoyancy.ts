import { MADE, MADE_ITEMS, type MadeItem } from '@features/making/makings';
import { RAFT } from '@features/raft/raft';
import type { Collider, RigidBody } from '@dimforge/rapier3d-compat';

/**
 * Water carrying loose things. A body is cut into a few pieces (from its own
 * colliders), and each piece is lifted by the water it pushes away and dragged by
 * the water going past it. Trim, rolling, bobbing, a log swinging round in the
 * current and a stone going down all follow from that; nothing is steered.
 */

/** Weight for the same room taken up, against water (1). Below: it floats, with that share of it under. */
export const AGAINST_WATER = {
  log: 0.62, raft: 0.62, fallen_tree: 0.7,
  stick: 0.6, flora: 0.7,
  stone: 2.5, shard: 2.5, blade: 8.9,
  /** Stone heads on wooden handles: they would go down, but a tool lost for good is no fun. */
  axe: 0.55, pickaxe: 0.55,
  ...(Object.fromEntries(MADE_ITEMS.map((i) => [i, MADE[i].water])) as Record<MadeItem, number>),
} satisfies Record<string, number>;

/** What is made to go along its own length (+Y in the body): the share of the drag it feels that way. */
export const GLIDES: Readonly<Record<string, number>> = { raft: RAFT.glide };

/** Collider density of stone where wood has rapier's own 1. */
export const STONE_WEIGHT = AGAINST_WATER.stone / AGAINST_WATER.log;

export interface Piece {
  /** Its middle, in the body. */
  x: number; y: number; z: number;
  /** Half its size along the collider's axes, as vectors in the body. */
  half: [number[], number[], number[]];
  /** Its share of the body's mass. */
  share: number;
}

interface Q { x: number; y: number; z: number; w: number }
const turned = (q: Q, x: number, y: number, z: number): [number, number, number] => {
  const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
  return [x + q.w * tx + q.y * tz - q.z * ty, y + q.w * ty + q.z * tx - q.x * tz, z + q.w * tz + q.x * ty - q.y * tx];
};

/** Half size of a ball, box, capsule or cylinder; a hull; rapier numbers the shapes 0, 1, 2, 10 and 9. */
const halfSize = (c: Collider): number[] | null => {
  switch (c.shapeType() as number) {
    case 0: return [c.radius(), c.radius(), c.radius()];
    case 1: { const h = c.halfExtents(); return [h.x, h.y, h.z]; }
    case 2: return [c.radius(), c.halfHeight() + c.radius(), c.radius()];
    case 9: { // a hull: the box round it, less its corners
      const v = c.vertices(), h = [0, 0, 0];
      for (let i = 0; i < v.length; i++) h[i % 3] = Math.max(h[i % 3], Math.abs(v[i]));
      return h.map((n) => n * 0.85);
    }
    case 10: return [c.radius(), c.halfHeight(), c.radius()];
    default: return null;
  }
};

/** Cuts a body up: long and wide parts in three, middling ones in two. */
export function cutUp(body: RigidBody): Piece[] {
  const pieces: Piece[] = [];
  // Added up here: the body's own figure lags a step behind a weight just given to its parts.
  let whole = 0;
  for (let i = 0; i < body.numColliders(); i++) if (halfSize(body.collider(i))) whole += body.collider(i).mass();
  for (let i = 0; i < body.numColliders(); i++) {
    const c = body.collider(i), h = halfSize(c);
    if (!h || !(whole > 0)) continue;
    const at = c.translationWrtParent() ?? { x: 0, y: 0, z: 0 }, q = c.rotationWrtParent() ?? { x: 0, y: 0, z: 0, w: 1 };
    const thin = Math.min(...h), n = h.map((v) => (v > thin * 3 ? 3 : v > thin * 1.5 ? 2 : 1)), share = c.mass() / whole / (n[0] * n[1] * n[2]);
    const half = [turned(q, h[0] / n[0], 0, 0), turned(q, 0, h[1] / n[1], 0), turned(q, 0, 0, h[2] / n[2])] as Piece['half'];
    for (let a = 0; a < n[0]; a++) for (let b = 0; b < n[1]; b++) for (let d = 0; d < n[2]; d++) {
      const p = turned(q, h[0] * ((2 * a + 1) / n[0] - 1), h[1] * ((2 * b + 1) / n[1] - 1), h[2] * ((2 * d + 1) / n[2] - 1));
      pieces.push({ x: at.x + p[0], y: at.y + p[1], z: at.z + p[2], half, share });
    }
  }
  return pieces;
}

/** The water at a place: its surface (null: none there) and how fast it runs. */
export interface Water { surface: number | null; vx: number; vz: number }

/** One step of water on a body. Returns how much of it is under, 0..1. */
export function floatStep(body: RigidBody, pieces: readonly Piece[], against: number, gravity: number, dt: number, water: (x: number, z: number) => Water): number {
  const o = body.translation(), q = body.rotation(), mass = body.mass();
  const glide = GLIDES[(body.userData as { type?: string } | undefined)?.type ?? ''] ?? 1, [kx, , kz] = turned(q, 0, 1, 0);
  // All pieces are felt first and pushed after: each push changes the speed the next would read.
  const pushes: [number, number, number, { x: number; y: number; z: number }][] = [];
  let under = 0;
  for (const p of pieces) {
    const r = turned(q, p.x, p.y, p.z), at = { x: o.x + r[0], y: o.y + r[1], z: o.z + r[2] };
    const w = water(at.x, at.z);
    if (w.surface === null) continue;
    let tall = 0.01;
    for (const h of p.half) tall += Math.abs(turned(q, h[0], h[1], h[2])[1]);
    const wet = Math.min(1, Math.max(0, (w.surface - at.y + tall) / (2 * tall)));
    if (wet <= 0) continue;
    under += wet * p.share;
    const m = mass * p.share, v = body.velocityAtPoint(at), vx = v.x - w.vx, vy = v.y, vz = v.z - w.vz;
    // Thin and light things are stopped sooner by the same water.
    const slow = Math.min(0.7, (1.1 + 0.45 * Math.hypot(vx, vy, vz) / (against * Math.max(tall, 0.05))) * wet * dt);
    const along = (vx * kx + vz * kz) * (1 - glide);
    pushes.push([-(vx - kx * along) * slow * m, (gravity * dt * wet / against - vy * slow) * m, -(vz - kz * along) * slow * m, at]);
  }
  for (const [x, y, z, at] of pushes) body.applyImpulseAtPoint({ x, y, z }, at, true);
  return under;
}
