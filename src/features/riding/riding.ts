/**
 * On the back of a stag that is a friend. The rider's own body does the moving, with all it
 * knows of steps, slopes and walls; `Mount` only says where a body like the stag's would go:
 * it gathers way, needs room to turn, leaps far and does not go into deep water. The stag is
 * then drawn under the rider (`bond.ts`, mood `ridden`). Pure rules, and the one mount there is.
 */
export const RIDE = {
  /** Metres per second: a walk to look about by, a trot, and flat out. */
  trot: 5.6, gallop: 12.5,
  /** Way gathered and lost in a second (m/s). */
  gains: 5.5, slows: 9,
  /** How fast it comes round, standing and flat out (radians per second). */
  turns: [3.4, 1.5] as readonly [number, number],
  /** Up, and a push on, in a leap (m/s). */
  up: 10, on: 1.5,
  /** The rider's eye over a walker's (m), and the stag's middle ahead of the rider's (m). */
  seat: 0.74, ahead: 0.42,
  /** It looks this far ahead for what it could run into, plus this many seconds of its way. */
  sees: 2.6, foresees: 0.5,
  /** It is never faster than what it can stop from in the room it sees, losing this much in a second (m/s). */
  stops: 11,
  /** Room it keeps before it (its head goes first), and half its width (m). */
  short: 1.9, half: 0.42,
  /** How far it swerves round what stands in its way (radians), the least first. */
  swerves: [0.22, 0.42, 0.65, 0.9] as readonly number[],
  /** Water it goes through (m). */
  wades: 1.05,
  /** From how near one gets on (m). */
  reach: 2.7,
};

const turned = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export interface Ridden { x: number; y: number; z: number; yaw: number; vx: number; vy: number; vz: number; air: number }

/**
 * How far the way is shallow enough: `depth` tells how deep somebody would stand so many metres on.
 * `now` is how deep it stands already: landed deeper than it would wade, it goes anywhere that is no deeper.
 */
export const shallowFor = (sees: number, depth: (far: number) => number, now = 0): number => {
  for (let far = 1.5; ; far = Math.min(sees, far + 1.5)) {
    if (depth(far) > Math.max(RIDE.wades, now)) return far;
    if (far >= sees) return Infinity;
  }
};

/**
 * Which way round: `free` tells how many metres are open that way (a heading). Straight on when that is open; else the
 * least swerve that is, on the side it already leans to when both are. No way: straight on, and it stops.
 */
export const wayRound = (heading: number, sees: number, leans: number, free: (heading: number) => number): { by: number; clear: number } => {
  const ahead = free(heading);
  if (ahead >= sees) return { by: 0, clear: 99 };
  const first = leans < 0 ? -1 : 1;
  for (const s of RIDE.swerves) for (const side of [first, -first]) if (free(heading + s * side) >= sees) return { by: s * side, clear: 99 };
  return { by: 0, clear: ahead };
};

export class Mount {
  /** Who carries the player; null on foot. */
  id: string | null = null;
  yaw = 0; speed = 0;
  /** 0 on foot .. 1 in the seat, eased; and how far through its stride it is (whole numbers: a bound). */
  up = 0; phase = 0;
  /** Seconds a leap that was asked for is still remembered. */
  asked = 0;
  /** How far it swerves just now (radians), and the metres free before it. */
  swerve = 0; clear = 0;
  /** Where the stag stands, for whoever draws it. */
  readonly at: Ridden = { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, air: 0 };
  /** Where it last had dry ground under it: there it goes when its rider leaves it over deep water. */
  readonly dry = { x: 0, z: 0, known: false };
  /** Set for one frame: down again, and why. */
  off: 'asked' | 'water' | 'gone' | null = null;

  /** Somebody has only just asked to get up: from deep water they climb to where it stands (Player). */
  fresh = false;

  get on(): boolean { return this.id !== null; }

  begin(id: string, yaw: number): void { this.id = id; this.fresh = true; this.yaw = yaw; this.speed = 0; this.asked = this.swerve = 0; this.off = null; this.at.yaw = yaw; }
  /** What came of it: it is no faster than its body got on, and a row of leaps does not add up. */
  went(speed: number, grounded: boolean): void { this.speed = Math.min(this.speed, RIDE.gallop + RIDE.on, grounded ? speed + 1.5 : Infinity); }
  end(why: NonNullable<Mount['off']>): void { if (!this.id) return; this.id = null; this.speed = 0; this.off = why; }

  /**
   * One frame. `x`, `z`: where the rider wants to go (length up to 1); `clear`: metres free before it;
   * `by`: how far it swerves round something.
   * Answers with the way it goes and how fast.
   */
  step(dt: number, x: number, z: number, fast: boolean, clear: number, grounded: boolean, by = 0): { x: number; z: number; speed: number } {
    const want = Math.min(1, Math.hypot(x, z)), k = Math.min(1, this.speed / RIDE.gallop);
    this.swerve = by; this.clear = clear;
    let goal = 0;
    if (want > 0.1) {
      const off = turned(Math.atan2(x, z) + by - this.yaw), most = (RIDE.turns[0] + (RIDE.turns[1] - RIDE.turns[0]) * k) * (by ? 1.7 : 1) * dt * (grounded ? 1 : 0.35);
      this.yaw = turned(this.yaw + Math.max(-most, Math.min(most, off)));
      // Round first and then on: it does not run where it is not facing.
      const facing = Math.max(0, Math.cos(off));
      goal = (fast ? RIDE.gallop : RIDE.trot) * want * (0.25 + 0.75 * facing) * (Math.abs(off) > 2 && this.speed < 1 ? 0.2 : 1);
    }
    // What stands in its way brings it to a stop before it, not against it.
    if (grounded) goal = Math.min(goal, Math.sqrt(2 * RIDE.stops * Math.max(0, clear - RIDE.short)));
    if (grounded || goal < this.speed) this.speed = goal > this.speed ? Math.min(goal, this.speed + RIDE.gains * dt) : Math.max(goal, this.speed - RIDE.slows * (clear < 90 ? 3 : 1) * (grounded ? 1 : 0.1) * dt);
    // Few pictures a second: never further in one than there is room.
    if (grounded && clear < 90) this.speed = Math.min(this.speed, Math.max(0, clear - RIDE.short * 0.7) / Math.max(dt, 1 / 60) * 0.5);
    this.phase += (this.speed * dt) / (1.3 + 0.17 * this.speed);
    return { x: Math.sin(this.yaw), z: Math.cos(this.yaw), speed: this.speed };
  }

  /** Into the seat and out of it; returns how much higher the eye is, with the going of the back under it. */
  seat(dt: number, grounded: boolean): number {
    this.up += ((this.on ? 1 : 0) - this.up) * (1 - Math.exp(-dt / 0.16));
    if (!this.on && this.up < 0.003) this.up = 0;
    const k = Math.min(1, this.speed / RIDE.gallop);
    return this.up * RIDE.seat + (grounded ? this.up * Math.sin(this.phase * Math.PI * 2) * (0.006 + 0.045 * k) * Math.min(1, this.speed) : 0);
  }
}

export const mount = new Mount();
if (import.meta.env?.DEV && typeof window !== 'undefined') (window as unknown as { __mount: Mount }).__mount = mount;
