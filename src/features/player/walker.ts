import * as THREE from 'three';
import { underLoad } from '@features/interaction/logic/heldLoad';

/**
 * How the player's body moves: pure rules, no engine. It is stepped once per
 * drawn frame with that frame's own time, so the view advances by exactly what
 * the frame shows. (Driven from the 60 Hz physics steps it stood still in some
 * frames and jumped two steps in others, which read as stutter.)
 */

/** Tries to move the body; says how far it got and what it stands on. `steep`: held by a rope, it may go up any face. */
export type Mover = (dx: number, dy: number, dz: number, stick: boolean, steep?: boolean) => { x: number; y: number; z: number; grounded: boolean };

export interface Wish {
  /** Wanted direction over the ground (length up to 1) and speed (m/s). */
  x: number; z: number; speed: number;
  jump: boolean;
  /** Swimming or flying: the vertical speed wanted, instead of gravity. */
  lift?: number;
  /** Share of all the arms can take that is in them (0..1). */
  heft?: number;
  /** Hanging on a rope from here (for the middle of the body), no further away than `free`. */
  rope?: { x: number; y: number; z: number; free: number; /** The arms haul in slack no faster (m/s). */ haul?: number };
  /** Pulled up with the arms: no face is too steep. */
  steep?: boolean;
  /** A speed given all at once: letting go of a rope with a push. */
  kick?: { x: number; y: number; z: number };
}

export const GRAVITY = 20;
const FALL_LIMIT = 45;
/** Seconds to get most of the way (1 - 1/e) to the wanted speed. */
const EASE = { start: 0.075, stop: 0.055, air: 0.32, glide: 1.6, float: 0.16 };
/** A jump still counts this long after walking off an edge, and this long before landing. */
const COYOTE = 0.1, EARLY = 0.13;
/** Longer frames are walked in parts, so a hitch can't skip over a ridge. */
const LONGEST = 1 / 30;

export class Walker {
  readonly at = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  grounded = false;
  /** Falling speed of a landing in the last step (0: none). */
  landed = 0;
  /** How far the ground lifted or lowered the feet in the last step. */
  stepped = 0;
  private sinceGround = 1;
  private sinceJump = 1;
  /** How long the body has been falling without getting anywhere (s): wedged in a crack too steep to stand on. */
  private wedged = 0;
  /** Hanging with the feet against the rock. */
  against = false;

  constructor(private readonly jumpSpeed: number) {}

  place(x: number, y: number, z: number): void {
    this.at.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.grounded = false;
    this.landed = this.stepped = 0;
    this.sinceGround = this.sinceJump = 1;
  }

  /** `jump` in the wish is the moment of the press, not the key being held. */
  step(dt: number, wish: Wish, move: Mover): void {
    this.landed = this.stepped = 0;
    if (wish.jump) this.sinceJump = 0;
    if (wish.kick) { this.velocity.set(wish.kick.x, wish.kick.y, wish.kick.z); this.grounded = false; }
    const parts = Math.max(1, Math.ceil(dt / LONGEST));
    for (let i = 0; i < parts; i++) {
      if (wish.rope) this.hang(dt / parts, wish, wish.rope, move);
      else this.part(dt / parts, wish, move);
    }
  }

  /** On a rope: falling, but no further from where it hangs than its length, so the body swings. */
  private hang(dt: number, wish: Wish, rope: NonNullable<Wish['rope']>, move: Mover): void {
    const v = this.velocity, { at } = this;
    v.y = Math.max(-FALL_LIMIT, v.y - GRAVITY * dt);
    if (this.against) {
      // Feet on the rock: they walk along it, and stop a swing.
      const k = 1 - Math.exp(-dt / 0.12);
      v.x += (wish.x * wish.speed - v.x) * k;
      v.z += (wish.z * wish.speed - v.z) * k;
    } else {
      const air = Math.exp(-dt * 0.35);
      v.x = v.x * air + wish.x * 2.6 * dt;
      v.z = v.z * air + wish.z * 2.6 * dt;
    }
    let dx = v.x * dt, dy = v.y * dt, dz = v.z * dt;
    const rx = at.x + dx - rope.x, ry = at.y + dy - rope.y, rz = at.z + dz - rope.z, far = Math.hypot(rx, ry, rz);
    if (far > rope.free) {
      const nx = rx / far, ny = ry / far, nz = rz / far;
      // Hauled in no faster than arms can.
      const back = Math.min(far - rope.free, (rope.haul ?? 4) * dt + Math.max(0, v.x * nx + v.y * ny + v.z * nz) * dt);
      dx -= nx * back; dy -= ny * back; dz -= nz * back;
      const away = v.x * nx + v.y * ny + v.z * nz;
      if (away > 0) { v.x -= nx * away; v.y -= ny * away; v.z -= nz * away; }
    }
    const got = move(dx, dy, dz, false, true);
    at.x += got.x; at.y += got.y; at.z += got.z;
    this.against = Math.hypot(got.x - dx, got.y - dy, got.z - dz) > 2e-4;
    // Hauled against a bulge it cannot slide past: the feet push off, out and up.
    const pull = dx * (rope.x - at.x) + dy * (rope.y - at.y) + dz * (rope.z - at.z), want = Math.hypot(dx, dy, dz), away = Math.hypot(rope.x - at.x, rope.z - at.z);
    if (this.against && pull > 0 && rope.y > at.y && want > 1e-4 && Math.hypot(got.x, got.y, got.z) < want * 0.35) {
      const off = away > 0.05 ? (want * 0.6) / away : 0;
      const free = move((at.x - rope.x) * off, want * 0.8, (at.z - rope.z) * off, false, true);
      at.x += free.x; at.y += free.y; at.z += free.z;
    }
    if (this.against) {
      // What the rock stopped is gone.
      if (Math.abs(got.x) < Math.abs(dx)) v.x = got.x / dt;
      if (Math.abs(got.z) < Math.abs(dz)) v.z = got.z / dt;
      if (dy < 0 && got.y > dy) v.y = Math.min(0, got.y / dt);
    }
    this.grounded = got.grounded && v.y <= 0.01;
    if (this.grounded) v.y = 0;
    this.sinceGround = this.sinceJump = 1;
    this.wedged = 0;
  }

  private part(dt: number, wish: Wish, move: Mover): void {
    const v = this.velocity, free = wish.lift !== undefined;
    const tx = wish.x * wish.speed, tz = wish.z * wish.speed, idle = tx * tx + tz * tz < 1e-4;
    const ease = free ? EASE.float : this.grounded ? (idle ? EASE.stop : EASE.start) : idle ? EASE.glide : EASE.air;
    const heft = wish.heft ?? 0;
    const k = 1 - Math.exp(-dt / (this.grounded ? ease * underLoad.inertia(heft) : ease));
    v.x += (tx - v.x) * k;
    v.z += (tz - v.z) * k;
    if (this.grounded && idle && v.x * v.x + v.z * v.z < 0.0025) v.x = v.z = 0;

    this.sinceGround = this.grounded ? 0 : this.sinceGround + dt;
    let fall: number;
    if (free) {
      v.y += (wish.lift! - v.y) * k;
      fall = v.y * dt;
      this.sinceJump = 1;
    } else {
      if (this.sinceJump < EARLY && this.sinceGround < COYOTE) {
        v.y = this.jumpSpeed * underLoad.jump(heft);
        this.sinceJump = this.sinceGround = 1;
        this.grounded = false;
      }
      this.sinceJump += dt;
      // The exact arc, whatever the frame rate.
      fall = v.y * dt - 0.5 * GRAVITY * dt * dt;
      v.y = Math.max(-FALL_LIMIT, v.y - GRAVITY * dt);
    }

    const rising = v.y > 0.01, was = this.grounded;
    const wantX = v.x * dt, wantZ = v.z * dt;
    const got = move(wantX, fall, wantZ, was && !rising && !free, wish.steep);
    this.at.x += got.x; this.at.y += got.y; this.at.z += got.z;
    this.wedged = !free && !rising && fall < -1e-4 && got.y > fall * 0.1 ? this.wedged + dt : 0;
    this.grounded = (got.grounded || this.wedged > 0.12) && !rising && !free;
    if (this.grounded) {
      if (!was) this.landed = Math.max(this.landed, -v.y);
      else this.stepped += got.y;
      v.y = 0;
    } else if (rising && got.y < fall * 0.5) v.y = 0; // a ceiling
    // Walking into a wall leaves no speed stored up behind it.
    const want = Math.hypot(wantX, wantZ), went = Math.hypot(got.x, got.z);
    if (want > 1e-5 && went < want * 0.5) { v.x = got.x / dt; v.z = got.z / dt; }
  }
}

/** Takes the edges off what the eye does: steps in the ground, crouching, the weight of a landing, the walk itself. */
export class Eye {
  /** Where the eye still is, relative to where the body has already gone. */
  private lag = 0;
  private dip = 0;
  private dipSpeed = 0;
  private stride = 0;
  private walk = 0;
  /** The same in every direction, while climbing. */
  private readonly trail = new THREE.Vector3();
  private readonly drag = new THREE.Vector3();
  readonly offset = new THREE.Vector3();

  /** What the body did this frame, not yet taken in: it is spread over the frame, or uneven frames would shake the view. */
  private readonly back = new THREE.Vector3();
  private down = 0;

  /** The body moved by `dy` without the eye having had time to follow. */
  shift(dy: number): void { this.down -= dy; }

  /** The body went by `-back` by fits and starts: the eye comes after it smoothly. */
  follow(back: THREE.Vector3): void { this.back.add(back); }

  /** `heft`: the load in the arms (0..1); the knees give more under it. */
  land(speed: number, heft = 0): void { if (speed > 3) this.dipSpeed -= Math.min(2.2, speed * 0.13) * (1 + 0.5 * heft); }

  /** Bending a little for something low (0..1). */
  stoop(depth: number): void { this.dipSpeed -= depth * 1.5; }

  /** `phase` counts strides: the eye is lowest as each foot comes down (whole numbers). */
  step(dt: number, speed: number, grounded: boolean, phase: number, sideX: number, sideZ: number, heft = 0): THREE.Vector3 {
    const parts = Math.max(1, Math.ceil(dt / 0.004)), slow = Math.exp(-dt / parts / 0.065), ease = Math.exp(-dt / parts / 0.07);
    for (let i = 0; i < parts; i++) {
      this.lag = THREE.MathUtils.clamp(this.lag + this.down / parts, -0.6, 0.6) * slow;
      // Eased twice, so that not even the speed jumps.
      this.trail.addScaledVector(this.back, 1 / parts).clampLength(0, 0.45);
      this.drag.multiplyScalar(ease).addScaledVector(this.trail, 1 - ease);
      this.trail.multiplyScalar(ease);
    }
    this.down = 0;
    this.back.set(0, 0, 0);
    // A stiff, well damped spring, solved in small parts.
    for (let left = dt; left > 0; left -= 0.008) {
      const h = Math.min(left, 0.008);
      this.dipSpeed += (-190 * this.dip - 24 * this.dipSpeed) * h;
      this.dip += this.dipSpeed * h;
    }
    this.walk += ((grounded ? Math.min(1, speed / 5) * underLoad.tread(heft) : 0) - this.walk) * (1 - Math.exp(-dt / 0.14));
    this.stride = phase;
    const up = -0.017 * Math.cos(this.stride * Math.PI * 2) * this.walk;
    const side = 0.011 * Math.sin(this.stride * Math.PI) * this.walk;
    return this.offset.set(sideX * side, this.lag + this.dip + up, sideZ * side).add(this.trail).add(this.drag);
  }
}
