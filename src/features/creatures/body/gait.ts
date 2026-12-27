/**
 * How four feet (or two) take turns. Pure rules, no skeleton and no ground.
 *
 * Stride and time on the ground follow from speed and leg length alone, as they do in
 * living animals of every size (Alexander & Jayes 1983, dynamic similarity): with
 * F = v² / (g h), a stride is 2.4 h F^0.34 long and a foot stays down 0.52 F^-0.14 of it.
 * Which foot follows which comes from Muybridge's plates.
 */

const G = 9.81;

/** Legs in the order hind left, fore left, hind right, fore right (a biped has the first and the third). */
export interface Gait {
  name: 'walk' | 'trot' | 'run';
  /** The speed at which it begins, as F. */
  from: number;
  /** When in the round each foot lands, 0..1. */
  lands: readonly [number, number, number, number];
  /** How high hind and fore feet are carried (share of the leg). */
  lift: readonly [number, number];
  /** Rise and fall of hips and shoulders over their own feet, once and twice a round (share of the leg; + is high over the standing foot). */
  once: number; twice: number;
  /** How far the back folds and opens each round (radians). */
  flex: number;
}

export type GaitSet = readonly Gait[];

const WALK: Gait = { name: 'walk', from: 0, lands: [0, 0.23, 0.5, 0.73], lift: [0.09, 0.11], once: 0, twice: 0.012, flex: 0 };
const TROT: Gait = { name: 'trot', from: 0.5, lands: [0, 0.5, 0.5, 0], lift: [0.17, 0.22], once: 0, twice: -0.026, flex: 0 };

export const GAITS = {
  /** Deer: a springing trot, then a gallop with the hind feet far ahead at the gather. */
  deer: [WALK, { ...TROT, lift: [0.2, 0.28], twice: -0.034 }, { name: 'run', from: 2.6, lands: [0, 0.52, 0.11, 0.4], lift: [0.26, 0.34], once: -0.075, twice: 0, flex: 0.15 }],
  /** Boar: short legs that patter; the stiff back rocks as one piece. */
  boar: [{ ...WALK, lift: [0.1, 0.13] }, { ...TROT, from: 0.62, twice: -0.02 }, { name: 'run', from: 3.2, lands: [0, 0.42, 0.13, 0.54], lift: [0.2, 0.24], once: -0.06, twice: 0, flex: 0.1 }],
  /** Fox and wolf: they trot for hours, almost without rising and falling, and gallop with the whole back. */
  canine: [WALK, { ...TROT, from: 0.46, lift: [0.12, 0.16], twice: -0.014 }, { name: 'run', from: 2.8, lands: [0, 0.54, 0.1, 0.42], lift: [0.24, 0.26], once: -0.055, twice: 0, flex: 0.3 }],
  /** Hare: never walks. Both hind feet together, thrown ahead of the forefeet, which land one after the other. */
  hare: [{ name: 'walk', from: 0, lands: [0, 0.44, 0.03, 0.5], lift: [0.2, 0.16], once: -0.05, twice: 0, flex: 0.3 }, { name: 'run', from: 6, lands: [0, 0.5, 0.05, 0.62], lift: [0.4, 0.36], once: -0.13, twice: 0, flex: 0.55 }],
  /** The guide, on two short legs: at its stroll (3.4 m/s) they patter, close to the ground; it bounds only when it runs. */
  biped: [{ ...WALK, lift: [0.16, 0], twice: 0.03 }, { ...TROT, from: 0.55, lift: [0.21, 0], twice: -0.04 }, { name: 'run', from: 6.2, lands: [0, 0, 0.16, 0], lift: [0.45, 0], once: -0.2, twice: 0, flex: 0 }],
} satisfies Record<string, GaitSet>;

/** Metres one round covers, for hips `leg` metres high; `reach`: a share of it, for the stiff. */
export const strideOf = (speed: number, leg: number, reach = 1): number => reach * Math.max(0.4 * leg, 2.4 * leg * ((speed * speed) / (G * leg)) ** 0.34);

/** The share of a round a foot is down; never so long that the leg could not follow its foot. */
export const dutyOf = (speed: number, leg: number, reach = 1): number =>
  Math.max(0.12, Math.min(0.74, 0.52 * Math.max(1e-3, (speed * speed) / (G * leg)) ** -0.14, (0.98 * leg * reach) / strideOf(speed, leg, reach)));

/** The gait for a speed; the one it is in is kept a little beyond its bounds. */
export const gaitFor = (set: GaitSet, speed: number, leg: number, now: number): number => {
  const f = (speed * speed) / (G * leg);
  let i = 0;
  for (let k = 1; k < set.length; k++) if (f > set[k].from * (now >= k ? 0.72 : 1.12)) i = k;
  return i;
};

const wrap = (x: number) => x - Math.floor(x);
const near = (x: number) => x - Math.round(x);

/** The round of the feet of one animal, in time: gaits melt into each other, no foot ever turns back. */
export class Round {
  /** Where in the round it is, 0..1, how long the whole takes (seconds), and the share a foot is down. */
  at: number; seconds = 1; duty = 0.7;
  gait = 0;
  readonly lands: Float32Array;
  readonly lift = new Float32Array(2);
  once = 0; twice = 0; flex = 0;

  constructor(readonly set: GaitSet, seed = 0, private readonly reach = 1) {
    this.at = wrap(seed * 7.3);
    this.lands = Float32Array.from(set[0].lands);
  }

  /** How far round foot `i` is since it landed, 0..1; below `duty` it stands. */
  foot(i: number): number { return wrap(this.at - this.lands[i]); }

  /** `restless`: feet want to move though the body does not (rounds per second). */
  step(speed: number, leg: number, dt: number, restless = 0): void {
    this.gait = gaitFor(this.set, speed, leg, this.gait);
    const g = this.set[this.gait], going = speed > 0.06;
    const rate = Math.min(9, Math.max(going ? speed / strideOf(speed, leg, this.reach) : 0, restless));
    const k = 1 - Math.exp(-dt / 0.14);
    this.duty += ((going ? dutyOf(speed, leg, this.reach) : 0.7) - this.duty) * k;
    this.seconds = 1 / Math.max(rate, 0.3);
    const moved = rate * dt;
    this.at = wrap(this.at + moved);
    for (let i = 0; i < 4; i++) {
      // A foot may hurry or dawdle toward its new turn, but the round never runs backwards.
      const off = near(g.lands[i] - this.lands[i]);
      this.lands[i] = wrap(this.lands[i] + Math.max(-0.7 * moved, Math.min(0.55 * moved, off)));
    }
    const m = Math.min(1, moved * 3);
    for (let i = 0; i < 2; i++) this.lift[i] += (g.lift[i] - this.lift[i]) * m;
    this.once += (g.once - this.once) * m;
    this.twice += (g.twice - this.twice) * m;
    this.flex += (g.flex - this.flex) * m;
  }
}
