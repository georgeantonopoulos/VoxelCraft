/**
 * How a load rides in the arms. The arms are a damped spring between the body and
 * the load: turn, and the load is still where it was; set off, and it presses back;
 * stop, and it goes on; put a foot down, and it sinks. A door plank answers at once,
 * a wall log takes its time. Pure: no engine, the view's own movement goes in.
 */

export interface Weight {
  /** Share of all the arms can take, 0..1. */
  heft: number;
  /** Length of the longest piece (m): what is long is slow to turn. */
  length: number;
}

/** What the body did in this frame, seen from its own view. */
export interface BodyMove {
  /** Turned (radians): left and up are positive. */
  yaw: number; pitch: number;
  /** Speed over the ground (m/s), to the right, up and forward. */
  right: number; up: number; forward: number;
  /** A foot came down in this frame, and how hard (0..1). */
  step: number;
}

/** One way it can give: an offset with its own speed. */
class Give {
  at = 0;
  speed = 0;
  /** Swings back `beats` times a second; `calm` 1 comes back without passing the middle. */
  settle(dt: number, beats: number, calm: number, limit: number): void {
    const w = beats * Math.PI * 2;
    for (let left = dt; left > 1e-6; left -= 0.008) {
      const h = Math.min(left, 0.008);
      this.speed += (-w * w * this.at - 2 * calm * w * this.speed) * h;
      this.at += this.speed * h;
    }
    if (Math.abs(this.at) > limit) { this.at = Math.sign(this.at) * limit; if (this.at * this.speed > 0) this.speed = 0; }
  }
}

const between = (light: number, heavy: number, t: number): number => light + (heavy - light) * t;
/** A step of the speed bigger than this is a jump from place to place, not a push (m/s in one frame). */
const NOT_A_PUSH = 9;

export class HeldLoad {
  private readonly x = new Give();
  private readonly y = new Give();
  private readonly z = new Give();
  private readonly turnX = new Give();
  private readonly turnY = new Give();
  private readonly roll = new Give();
  /** The body's speed a frame ago; null: not carried yet, so nothing to compare with. */
  private last: { right: number; up: number; forward: number } | null = null;
  private side = 1;

  /** Offsets for the load, in the view (metres, radians). */
  readonly offset = { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0 };

  /** Something was taken up: it comes from below, a heavy one slowly. `more`: onto a load already there, which gives under it. */
  take(more: boolean): void {
    if (more) { this.y.speed -= 0.7; this.roll.speed += 0.35 * (this.side = -this.side); return; }
    for (const g of [this.x, this.z, this.turnX, this.turnY, this.roll]) g.at = g.speed = 0;
    this.y.at = -0.75; this.y.speed = 0;
    this.last = null;
    this.roll.at = 0.16;
  }

  step(dt: number, { heft, length }: Weight, body: BodyMove): typeof this.offset {
    const h = Math.min(1, Math.max(0, heft)), slow = Math.min(1, h * 0.65 + Math.max(0, length - 0.8) / 2.2 * 0.35);
    // It stays where it was while the view turns away under it.
    this.turnY.at -= body.yaw * between(0.35, 0.8, slow);
    this.turnX.at -= body.pitch * between(0.2, 0.5, slow);
    // It keeps its speed while the body changes its own.
    const push = (now: number, before: number) => (Math.abs(now - before) > NOT_A_PUSH ? 0 : now - before);
    const last = this.last ?? body;
    const right = push(body.right, last.right), up = push(body.up, last.up), forward = push(body.forward, last.forward);
    this.last = { right: body.right, up: body.up, forward: body.forward };
    const loose = between(0.05, 0.13, h);
    this.x.speed -= right * loose;
    this.y.speed -= up * loose * 1.2;
    this.z.speed += forward * loose; // the view looks along -z
    this.roll.speed += right * loose * 0.8;
    if (body.step > 0) {
      this.side = -this.side;
      this.y.speed -= body.step * between(0.05, 0.3, h);
      this.roll.speed += body.step * this.side * between(0.04, 0.16, h);
    }

    const arms = between(3.4, 1.5, h), turning = between(3, 1.05, slow);
    this.x.settle(dt, arms, 0.7, 0.12);
    this.y.settle(dt, arms, 0.62, 0.8);
    this.z.settle(dt, arms, 0.7, 0.16);
    this.turnX.settle(dt, turning, 0.75, 0.16);
    this.turnY.settle(dt, turning, 0.62, 0.3);
    this.roll.settle(dt, turning * 1.1, 0.5, 0.2);

    const o = this.offset;
    o.x = this.x.at; o.y = this.y.at; o.z = this.z.at;
    o.pitch = this.turnX.at; o.yaw = this.turnY.at; o.roll = this.roll.at;
    return o;
  }
}

/** What a load does to the body that carries it (0: empty arms, 1: all they can take). */
export const underLoad = {
  /** Share of the walking pace. */
  pace: (heft: number): number => 1 - 0.35 * heft,
  /** Seconds to set off and to stop, against empty arms. */
  inertia: (heft: number): number => 1 + 2.4 * heft,
  /** Share of the jump's speed (a full load: little more than half as high). */
  jump: (heft: number): number => 1 - 0.26 * heft,
  /** Steps get shorter. */
  stride: (heft: number): number => 1 - 0.2 * heft,
  /** The view goes with each step, and the feet are heard more. */
  tread: (heft: number): number => 1 + 0.9 * heft,
};
