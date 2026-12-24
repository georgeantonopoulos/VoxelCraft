import { isEdge } from '@features/crafting/CraftingData';
import * as THREE from 'three';
import { ISO_LEVEL } from '@/constants';
import { ItemType, type CustomTool } from '@/types';

/**
 * The rope and its hook: pure rules, no engine. A rope is twisted from plant
 * fibre and tied to the foot of a stick with flints; thrown, the flints are
 * dragged back over the ground until they catch on something (`tug`). What
 * holds follows from the place: a trunk, the edge of a ledge, soil the flint
 * bites into. Smooth rock, sand and snow let it go.
 */
export const ROPE = {
  /** Metres. */
  length: 16,
  /** Handfuls of fibre in one. */
  fibre: 8,
  /** The hands, above the middle of the body. */
  grip: 0.45,
  /** Speeds along it, hand over hand (m/s). */
  up: 1.7, down: 2.8, side: 1.6,
  /** How the hook leaves the hand, and how fast it falls: about 12 m up at best. */
  throwSpeed: 18.5, gravity: 14,
  /** How far away a hanging rope can be taken hold of. */
  reach: 2.4,
} as const;

/** A rope at the foot of the stick and a flint to hook with. */
export const isHook = (tool: Pick<CustomTool, 'attachments'> | null | undefined): boolean => {
  const a = tool?.attachments;
  return !!a && a.tail === ItemType.ROPE && (isEdge(a.side_left) || isEdge(a.side_right));
};

/** What the rules ask of the world. */
export interface Land {
  /** Solid over ISO_LEVEL. */
  density: (x: number, y: number, z: number) => number;
  /** Earth a flint bites into (not rock, sand, snow or ice). */
  soft: (x: number, y: number, z: number) => boolean;
  /** Sand and snow: nothing holds in it, not even an edge. */
  loose: (x: number, y: number, z: number) => boolean;
  /** Something upright stands here for the rope to go round: a trunk, a standing stone, a post. */
  upright: (x: number, y: number, z: number) => boolean;
  /** Something lies or stands right here that is not the land: a boulder, a roof, a wall. `fixed` if it cannot give way. */
  thing: (x: number, y: number, z: number) => 'fixed' | 'loose' | null;
}

/** Out of the ground, from the way the density falls off. */
export const outward = (land: Pick<Land, 'density'>, p: THREE.Vector3, into = new THREE.Vector3()): THREE.Vector3 => {
  const d = land.density, e = 0.5;
  into.set(d(p.x - e, p.y, p.z) - d(p.x + e, p.y, p.z), d(p.x, p.y - e, p.z) - d(p.x, p.y + e, p.z), d(p.x, p.y, p.z - e) - d(p.x, p.y, p.z + e));
  return into.lengthSq() > 1e-10 ? into.normalize() : into.set(0, 1, 0);
};

/** The first solid place on the way from a to b (0..1 of the way), or null. */
export const meets = (land: Pick<Land, 'density'>, a: THREE.Vector3, b: THREE.Vector3, step = 0.12): number | null => {
  const far = a.distanceTo(b), n = Math.max(1, Math.ceil(far / step));
  let before = 0;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const d = land.density(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t) - ISO_LEVEL;
    if (d > 0) return i === 0 ? 0 : t - (1 / n) * (d / Math.max(1e-6, d - before));
    before = d;
  }
  return null;
};

export type HoldKind = 'upright' | 'edge' | 'earth';
export interface Tug { hold: HoldKind | null; /** The way it is dragged, from where it lay. */ path: THREE.Vector3[] }

const STEP = 0.1, LONGEST_DRAG = 13;
/** Flatter than this is a ledge, steeper than that is a face (up part of the normal). */
const FLAT = 0.74, FACE = 0.6;
/** Metres of earth the flint is dragged through before it bites. */
const BITE = 0.7;

/**
 * Pulls a hook lying at `from` towards the hand: it slides over the ground
 * until something holds it, or comes off the edge.
 */
export const tug = (from: THREE.Vector3, hand: THREE.Vector3, land: Land): Tug => {
  const p = from.clone(), path = [p.clone()], n = new THREE.Vector3(), pull = new THREE.Vector3(), way = new THREE.Vector3(), probe = new THREE.Vector3();
  let bitten = 0;
  // On a boulder or a roof, no ground under it: caught on that, unless it rolls away.
  if (land.density(p.x, p.y - 0.12, p.z) < ISO_LEVEL && land.density(p.x, p.y - 0.35, p.z) < ISO_LEVEL) {
    const on = land.thing(p.x, p.y, p.z);
    if (on) return { hold: on === 'fixed' ? 'upright' : null, path };
  }
  for (let gone = 0; gone < LONGEST_DRAG; gone += STEP) {
    if (land.upright(p.x, p.y, p.z)) return { hold: 'upright', path };
    outward(land, p, n);
    probe.copy(p).addScaledVector(n, -0.25);
    const loose = land.loose(probe.x, probe.y, probe.z);
    pull.copy(hand).sub(p);
    if (pull.length() < 1.6) return { hold: null, path };
    pull.normalize();
    // An edge: flat here, and nothing under it half a metre on towards the hand.
    const flat = Math.hypot(pull.x, pull.z);
    if (!loose && n.y > FLAT && flat > 0.05 && hand.y < p.y - 0.8) {
      const x = p.x + (pull.x / flat) * 0.5, z = p.z + (pull.z / flat) * 0.5;
      if (land.density(x, p.y - 0.55, z) < ISO_LEVEL) return { hold: 'edge', path };
    }
    if (land.soft(probe.x, probe.y, probe.z)) { if ((bitten += STEP) >= BITE) return { hold: 'earth', path }; }
    // Over the ground, not through it; on a face its weight takes it down as well.
    way.copy(pull);
    if (n.y < FLAT) way.y -= 0.5;
    way.addScaledVector(n, -way.dot(n));
    // Wedged: the pull goes straight into the ground.
    if (way.length() < 0.12) return { hold: loose || n.y < FACE ? null : 'edge', path };
    p.addScaledVector(way.normalize(), STEP);
    // Back onto the ground.
    const start = probe.copy(p).addScaledVector(n, 0.3).clone(), end = p.clone().addScaledVector(n, -0.45);
    const t = meets(land, start, end, 0.08);
    if (t === null) return { hold: null, path };
    p.copy(start).lerp(end, t);
    path.push(p.clone());
  }
  return { hold: null, path };
};

/** Bends of a rope nearer to each other than this are one. */
const BEND_APART = 0.35, MOST_BENDS = 10;

/**
 * The rope from its hook to a pair of hands: it goes straight where it can and
 * bends over what stands in its way. `out` is how much of it is paid out,
 * bends included; the rest hangs below the hands.
 */
export class RopeLine {
  readonly bends: THREE.Vector3[] = [];
  out = 0;
  private readonly tip = new THREE.Vector3();

  constructor(readonly anchor: THREE.Vector3) {}

  /** Where the last straight part hangs from. */
  get pivot(): THREE.Vector3 { return this.bends[this.bends.length - 1] ?? this.anchor; }
  /** Rope lying between the hook and the pivot. */
  get above(): number {
    let sum = 0, from = this.anchor;
    for (const b of this.bends) { sum += from.distanceTo(b); from = b; }
    return sum;
  }
  /** How long the last part is allowed to be. */
  get free(): number { return Math.max(0.05, this.out - this.above); }

  /** The hands take hold here, with the rope tight. */
  take(hand: THREE.Vector3, land: Pick<Land, 'density'>): void {
    this.bends.length = 0;
    for (let i = 0; i < MOST_BENDS; i++) if (!this.bend(hand, land)) break;
    this.out = Math.min(ROPE.length, this.above + this.pivot.distanceTo(hand));
  }

  /** The hands have moved: the rope finds its way round what is between. */
  follow(hand: THREE.Vector3, land: Pick<Land, 'density'>): void {
    this.bend(hand, land);
    if (this.bends.length) {
      const before = this.bends[this.bends.length - 2] ?? this.anchor;
      // Clear of the ground all the way, and of the corner it lay on: it comes off.
      if (!this.blocked(hand, before, land) && !this.blocked(hand.clone().lerp(before, 0.5), this.pivot, land)) this.bends.pop();
    }
  }

  /** Nothing solid between, leaving out the last bit at the corner itself. */
  private blocked(hand: THREE.Vector3, to: THREE.Vector3, land: Pick<Land, 'density'>): number | null {
    const far = hand.distanceTo(to);
    if (far < 0.5) return null;
    this.tip.copy(to).lerp(hand, 0.22 / far);
    return meets(land, hand, this.tip);
  }

  private bend(hand: THREE.Vector3, land: Pick<Land, 'density'>): boolean {
    if (this.bends.length >= MOST_BENDS) return false;
    const pivot = this.pivot, near = this.blocked(hand, pivot, land);
    if (near === null) return false;
    // Where the straight line enters and leaves the ground; the corner is outside of the middle of that.
    const far = meets(land, this.tip.clone(), hand) ?? 0;
    const a = hand.clone().lerp(this.tip, near), b = this.tip.clone().lerp(hand, far), at = a.clone().lerp(b, 0.5);
    const out = outward(land, a).add(outward(land, b));
    if (out.lengthSq() < 0.01) out.set(0, 1, 0);
    out.normalize();
    for (let i = 0; i < 40 && land.density(at.x, at.y, at.z) > ISO_LEVEL; i++) at.addScaledVector(out, 0.08);
    if (at.distanceTo(pivot) < BEND_APART || at.distanceTo(hand) < BEND_APART) return false;
    // Another corner may stand between this one and the last.
    this.bend(at, land);
    if (this.bends.length < MOST_BENDS) this.bends.push(at);
    return true;
  }
}

/** Steeper than this the rope is for climbing, flatter for walking along (up part of its direction). */
const CLIMBS = Math.sin(THREE.MathUtils.degToRad(36));

/** Does forward mean up the rope here, or just walking? `hands`: where they are. */
export const climbs = (hands: THREE.Vector3, pivot: THREE.Vector3): boolean => {
  const far = hands.distanceTo(pivot);
  return far < 0.05 || (pivot.y - hands.y) / far > CLIMBS;
};
