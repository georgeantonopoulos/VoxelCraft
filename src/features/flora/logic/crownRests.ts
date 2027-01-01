import * as THREE from 'three';
import type { RigidBody } from '@dimforge/rapier3d-compat';

/**
 * What a felled tree comes down on is mostly its crown: hundreds of branches that bend, spring back and
 * catch in the ground. The physics knows only trunk and thickest limbs, and on those alone it rolled away
 * like a bare log. Here the ends of the branches bear their share: each gives under the weight like a
 * spring that soon tires, and drags on the ground.
 */

/** Of the weight, so much is borne when `BEARS` ends are bent by `BENT` metres. */
const BENT = 0.7, BEARS = 4;
/** How soon a bent branch comes to rest (1: without swinging). */
const TIRED = 0.8;
/** How hard twigs hold on to the ground they are pressed into, and how much of that is needed to start sliding (share of the pressure). */
const HOLDS = 1.3;
/** The outermost twigs bear nothing: a branch begins to hold at this share of its reach. */
const STOUT = 0.72;
/** Never further than this does an end count as bent (m): beyond it the branch lies flat. */
const FLAT = 1.4;
/** Twigs tangle and break as the tree settles: so much of its movement they take a second, at the first touch and more with every second it lies. */
const TANGLES = 1, MORE = 3, MOST = 10;
/** The ends lean on one another through the trunk: how often their shares are weighed against each other. */
const ROUNDS = 5;

/** The ends of a crown, in the space of its leaves: the outermost of each direction and height, a little inside the last leaf. */
export const crownTips = (leaves: THREE.BufferGeometry, from: number): THREE.Vector3[] => {
  const pos = leaves.getAttribute('position');
  if (!pos?.count) return [];
  let top = -Infinity, foot = Infinity;
  for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y > top) top = y; if (y < foot) foot = y; }
  foot = Math.max(foot, from);
  const AROUND = 10, UP = 4, cells = Array.from({ length: AROUND * UP }, () => [] as { r: number; i: number }[]);
  for (let i = 0; i < pos.count; i += 3) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (y < foot) continue;
    const a = Math.floor(((Math.atan2(z, x) / (2 * Math.PI) + 1) % 1) * AROUND) % AROUND, u = Math.min(UP - 1, Math.floor(((y - foot) / Math.max(0.01, top - foot)) * UP));
    cells[u * AROUND + a].push({ r: Math.hypot(x, z), i });
  }
  const tips: THREE.Vector3[] = [];
  for (const cell of cells) {
    if (cell.length < 3) continue;
    cell.sort((p, q) => p.r - q.r);
    const { i } = cell[Math.floor(cell.length * 0.9)];
    tips.push(new THREE.Vector3(pos.getX(i) * STOUT, pos.getY(i), pos.getZ(i) * STOUT));
  }
  return tips;
};

const R = new THREE.Vector3(), P = new THREE.Vector3(), V = new THREE.Vector3(), A = new THREE.Vector3(), C = new THREE.Vector3(), W = new THREE.Vector3(), L = new THREE.Vector3();
const Q = new THREE.Quaternion(), F = new THREE.Quaternion(), BACK = new THREE.Quaternion();

interface Touch { r: THREE.Vector3; deep: number; up: number; x: number; z: number }
const touches: Touch[] = [];

type Turn = { x: number; y: number; z: number; w: number };
type Spot = { x: number; y: number; z: number };
/** The ground under each end that is bent by it; null for those in the air. */
export const groundUnder = (tips: readonly THREE.Vector3[], ground: (at: THREE.Vector3) => number | null, turn: Turn, spot: Spot): (number | null)[] => tips.map((tip) => {
  R.copy(tip).applyQuaternion(turn as THREE.Quaternion).add(spot as THREE.Vector3);
  const y = ground(R);
  return y !== null && y > R.y ? y : null;
});
/** Whether ground an end lay on when the tree came to rest (`was`) has been taken away since. Land that is not `solid` just now (the player is far off) is still there. */
export const groundLost = (tips: readonly THREE.Vector3[], was: readonly (number | null)[] | null, ground: (at: THREE.Vector3) => number | null, solid: (at: THREE.Vector3) => boolean, turn: Turn, spot: Spot): boolean => !!was && tips.some((tip, i) => {
  const before = was[i];
  if (before === null) return false;
  R.copy(tip).applyQuaternion(turn as THREE.Quaternion).add(spot as THREE.Vector3);
  if (!solid(R)) return false;
  const y = ground(R);
  return y === null || y < before - 0.2;
});

/** One step of the crown on the ground, `lain` seconds after it came down. `ground` says how high it lies under a point, or null. True while any end is bent. */
export const pressCrown = (body: RigidBody, tips: readonly THREE.Vector3[], ground: (at: THREE.Vector3) => number | null, dt: number, gravity: number, lain = 0): boolean => {
  if (!tips.length || dt <= 0 || body.isSleeping()) return false;
  const m = body.mass(), own = body.principalInertia();
  if (!(m > 0) || !(own.x > 0)) return false;
  Q.copy(body.rotation() as THREE.Quaternion); P.copy(body.translation() as THREE.Vector3); C.copy(body.worldCom() as THREE.Vector3);
  F.copy(body.principalInertiaLocalFrame() as THREE.Quaternion).premultiply(Q); BACK.copy(F).invert();
  W.copy(body.angvel() as THREE.Vector3); L.copy(body.linvel() as THREE.Vector3);
  /** How little the body gives at arm `R` when pushed along `n`. */
  const gives = (n: THREE.Vector3): number => { A.crossVectors(R, n).applyQuaternion(BACK); return 1 / m + (A.x * A.x) / own.x + (A.y * A.y) / own.y + (A.z * A.z) / own.z; };
  const push = (n: THREE.Vector3, j: number): void => {
    L.addScaledVector(n, j / m);
    A.crossVectors(R, n).applyQuaternion(BACK); A.set(A.x / own.x, A.y / own.y, A.z / own.z).applyQuaternion(F); W.addScaledVector(A, j);
  };
  const k = (m * gravity) / (BEARS * BENT), c = 2 * TIRED * Math.sqrt((k * m) / BEARS), soft = 1 / (dt * (c + dt * k));
  let n = 0;
  for (const tip of tips) {
    R.copy(tip).applyQuaternion(Q).add(P);
    const y = ground(R);
    if (y === null || R.y >= y) continue;
    const t = (touches[n] ??= { r: new THREE.Vector3(), deep: 0, up: 0, x: 0, z: 0 });
    t.deep = Math.min(FLAT, y - R.y); t.r.copy(R).sub(C); t.up = t.x = t.z = 0; n++;
  }
  if (!n) return false;
  const tangled = Math.exp(-dt * Math.min(MOST, TANGLES + MORE * lain));
  L.multiplyScalar(tangled); W.multiplyScalar(tangled);
  L.y -= gravity * dt; // what the coming step adds: borne now, or it would never count as lying still
  for (let round = 0; round < ROUNDS; round++) for (let i = 0; i < n; i++) {
    const t = touches[i];
    R.copy(t.r);
    V.crossVectors(W, R).add(L);
    const up = Math.max(0, t.up + (-V.y + t.deep * dt * k * soft - soft * t.up) / (gives(UP) + soft));
    push(UP, up - t.up); t.up = up;
    // Along the ground it holds until pulled harder than it is pressed.
    V.crossVectors(W, R).add(L);
    let x = t.x - V.x / gives(EAST), z = t.z - V.z / gives(SOUTH);
    const pull = Math.hypot(x, z), most = HOLDS * up;
    if (pull > most) { x *= most / pull; z *= most / pull; }
    push(EAST, x - t.x); push(SOUTH, z - t.z); t.x = x; t.z = z;
  }
  L.y += gravity * dt;
  body.setLinvel(L, false); body.setAngvel(W, false);
  return true;
};
const UP = new THREE.Vector3(0, 1, 0), EAST = new THREE.Vector3(1, 0, 0), SOUTH = new THREE.Vector3(0, 0, 1);
