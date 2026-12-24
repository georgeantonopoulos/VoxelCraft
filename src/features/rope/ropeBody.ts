import * as THREE from 'three';
import { ISO_LEVEL } from '@/constants';
import { outward, ROPE, type Land } from './rope';

/**
 * The rope itself, as it hangs and lies: a chain of points that fall, keep
 * their distance and stay out of the ground. Pure: no engine, no drawing.
 */

/** Pieces of a third of a metre. */
const PIECES = 48, PIECE = ROPE.length / PIECES;
const STEP = 1 / 90, MOST_STEPS = 4, TIGHTEN = 14;
const GRAVITY = 9.8, FASTEST = 14;
/** The middle of the rope lies this far out of the ground (m). */
const CLEAR = 0.05;
/** Moving less than this in a step (m) for `REST` seconds, it is left alone. */
const STILL = 0.001, REST = 0.8;

/** How the rope is held this frame. */
export interface Held {
  /** Where it is tied to the hook. */
  tail: THREE.Vector3;
  /** Its other end or the place it is gripped; null: it hangs by itself. */
  hand: THREE.Vector3 | null;
  /** Tight over these corners from the hook to the hand, `out` metres of it; the rest hangs below. */
  tight?: { bends: readonly THREE.Vector3[]; out: number };
  /** Thrown or lying: this much is paid out between the hook and the hand. */
  paid?: number;
}

export class RopeBody {
  readonly count = PIECES + 1;
  readonly at = Array.from({ length: PIECES + 1 }, () => new THREE.Vector3());
  private readonly was = Array.from({ length: PIECES + 1 }, () => new THREE.Vector3());
  private readonly rests = new Uint8Array(PIECES + 1);
  /** The ground's density under each point when it came to rest. */
  private readonly ground = new Float32Array(PIECES + 1);
  /** Lies or hangs still: nothing to work out. */
  still = false;
  private quiet = 0;
  private left = 0;
  private readonly v = new THREE.Vector3();
  private readonly n = new THREE.Vector3();

  /** All of it in one place: made up in the hand. */
  gather(p: THREE.Vector3): void { for (const list of [this.at, this.was]) for (const q of list) q.copy(p); this.wake(); }

  /** Laid along these corners, what is left over at the last of them. */
  lay(corners: readonly THREE.Vector3[]): void {
    for (let i = 0; i <= PIECES; i++) {
      this.along(corners, i * PIECE, this.at[i]);
      // Not all in one spot, or it could not find its way out of itself.
      if (i > 0 && this.at[i].distanceToSquared(this.at[i - 1]) < 1e-6) this.at[i].add(this.v.set(Math.sin(i * 2.1) * 0.12, 0.02, Math.cos(i * 1.7) * 0.12));
      this.was[i].copy(this.at[i]);
    }
    this.wake();
  }

  wake(): void { this.still = false; this.quiet = 0; }

  /** The lowest point: where its foot hangs. */
  get foot(): THREE.Vector3 { return this.at.reduce((a, b) => (b.y < a.y ? b : a)); }

  step(dt: number, held: Held, land: Pick<Land, 'density'>): void {
    if (this.still) {
      if (held.hand || this.at[0].distanceToSquared(held.tail) > 1e-4) this.wake();
      else return;
    }
    this.left = Math.min(this.left + dt, STEP * MOST_STEPS);
    if (this.left < STEP) return;
    let moved = 0;
    while (this.left >= STEP) {
      this.left -= STEP;
      moved = Math.max(moved, this.part(held, land));
    }
    this.quiet = !held.hand && moved < STILL ? this.quiet + dt : 0;
    if (this.quiet > REST) {
      this.still = true;
      this.at.forEach((p, i) => { this.ground[i] = this.rests[i] ? land.density(p.x, p.y - 0.1, p.z) : 0; });
    }
  }

  /** Looks whether what it lies on is still there. */
  feel(land: Pick<Land, 'density'>): void {
    if (this.still && this.at.some((p, i) => this.rests[i] && land.density(p.x, p.y - 0.1, p.z) < this.ground[i] - 0.12)) this.wake();
  }

  private part(held: Held, land: Pick<Land, 'density'>): number {
    const { at, was, v } = this;
    // How far down the points are given their places, and how long each piece is.
    let fixed = 0, piece = PIECE;
    at[0].copy(held.tail); was[0].copy(held.tail);
    if (held.hand && held.tight) {
      const corners = [held.tail, ...held.tight.bends, held.hand];
      let whole = 0;
      for (let i = 1; i < corners.length; i++) whole += corners[i].distanceTo(corners[i - 1]);
      fixed = THREE.MathUtils.clamp(Math.round(held.tight.out / PIECE), 1, PIECES);
      const soft = 1 - Math.exp(-STEP / 0.05);
      for (let i = 1; i <= fixed; i++) {
        this.along(corners, (i / fixed) * whole, v);
        if (i === fixed) at[i].copy(held.hand); else at[i].lerp(v, soft);
        was[i].copy(at[i]);
      }
    } else if (held.hand) {
      piece = Math.max(held.paid ?? 0, held.tail.distanceTo(held.hand)) / PIECES;
      at[PIECES].copy(held.hand); was[PIECES].copy(held.hand);
    }
    const last = held.hand && !held.tight ? PIECES - 1 : PIECES;
    let moved = 0;
    for (let i = fixed + 1; i <= last; i++) {
      const p = at[i];
      v.copy(p).sub(was[i]).multiplyScalar(this.rests[i] ? 0.82 : 0.992);
      const fast = v.length();
      if (fast > FASTEST * STEP) v.multiplyScalar((FASTEST * STEP) / fast);
      was[i].copy(p);
      p.add(v);
      p.y -= GRAVITY * STEP * STEP;
    }
    for (let pass = 0; pass < TIGHTEN; pass++) {
      // To and fro, or the weight of the lower part never reaches the top.
      const down = pass % 2 === 0;
      for (let k = fixed; k < PIECES; k++) {
        const i = down ? k : PIECES - 1 - (k - fixed), a = at[i], b = at[i + 1];
        v.copy(b).sub(a);
        const far = v.length();
        if (far <= piece || far < 1e-6) continue; // it folds, but does not stretch
        const over = (far - piece) / far, aFree = i > fixed, bFree = i + 1 <= last;
        if (aFree && bFree) { a.addScaledVector(v, over * 0.5); b.addScaledVector(v, -over * 0.5); }
        else if (bFree) b.addScaledVector(v, -over);
        else if (aFree) a.addScaledVector(v, over);
      }
    }
    for (let i = fixed + 1; i <= last; i++) this.rests[i] = 0;
    for (let i = fixed + 1; i <= last; i++) {
      const p = at[i], b = at[i - 1];
      const deep = this.sunk(p, land);
      if (deep > 0) { p.addScaledVector(this.n, deep); this.rests[i] = 1; }
      // The piece between two points must not cut through a bulge either.
      const mid = this.sunk(v.copy(p).lerp(b, 0.5), land);
      if (mid > 0) {
        p.addScaledVector(this.n, mid * 0.7); this.rests[i] = 1;
        if (i - 1 > fixed) { b.addScaledVector(this.n, mid * 0.7); this.rests[i - 1] = 1; }
      }
    }
    for (let i = fixed + 1; i <= last; i++) moved = Math.max(moved, at[i].distanceTo(was[i]));
    return moved;
  }

  /** How far this place has to come out of the ground, along `n`. */
  private sunk(p: THREE.Vector3, land: Pick<Land, 'density'>): number {
    const d = land.density(p.x, p.y, p.z);
    if (d < ISO_LEVEL - 0.2) return 0;
    const n = outward(land, p, this.n), e = 0.2;
    const rise = (d - land.density(p.x + n.x * e, p.y + n.y * e, p.z + n.z * e)) / e;
    return Math.min(0.25, Math.max(0, (d - ISO_LEVEL) / Math.max(rise, 0.15) + CLEAR));
  }

  /** The place `s` metres along a line of corners. */
  private along(corners: readonly THREE.Vector3[], s: number, out: THREE.Vector3): THREE.Vector3 {
    for (let i = 1; i < corners.length; i++) {
      const far = corners[i].distanceTo(corners[i - 1]);
      if (s <= far) return out.copy(corners[i - 1]).lerp(corners[i], far > 1e-6 ? s / far : 0);
      s -= far;
    }
    return out.copy(corners[corners.length - 1]);
  }
}
