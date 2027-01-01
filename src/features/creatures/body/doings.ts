/**
 * What the simulation may ask of a body, over and above going somewhere. `Agent` can extend this.
 * Every field may be missing, and then the body does as it likes: it lies down in state `rest`, scratches
 * and shakes itself now and then. The body eases into and out of all of it by itself: the fields may jump.
 */
export interface Doings {
  /** Radians a second it means to turn (else read off its yaw): it leans and looks into the turn. */
  turnRate?: number;
  /** 0..1 lying: deer with their legs under them, chewing; dogs by way of sitting (0.5: it sits); a hare pressed flat, ears back. */
  down?: number;
  /** Seconds left of this spell of feeding; below 0 the head is up and looks about, chewing for the first second. */
  watch?: number;
  /** Seconds into one stamp of a forefoot (it strikes at `STAMP.strikes`, and is over at `STAMP.lasts`). */
  stamp?: number;
  /** 0..1 up on the hind legs (hares). */
  stand?: number;
  /** What it looks at, if that is not the player. */
  gaze?: { x: number; y: number; z: number };
  /** 0..1 neck stretched out toward what it looks at: to a hand, say. And whether it has something in its mouth. */
  stretch?: number; chews?: boolean;
  /** It carries a stick crosswise: the mouth stays open round it. */
  bites?: boolean;
  /** Its small habits are given to it (`habit`): it has none of its own accord. */
  led?: boolean;
  /** A small habit and the seconds into it; it ends when the field goes. */
  habit?: { what: Habit; t: number };
}
export type Habit = 'scratch' | 'shake' | 'groom' | 'wash' | 'rub' | 'stretch' | 'greet' | 'suck' | 'box';

export const STAMP = { strikes: 0.42, lasts: 0.6 };

const ramp = (x: number, a: number, b: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
/** How high the forefoot is, 0..1, `t` seconds into a stamp: slowly up, held, and down hard. */
export const stampAt = (t: number): number => (t <= 0 || t >= STAMP.strikes ? 0 : ramp(t, 0, 0.24) * (1 - ((Math.max(0, t - 0.33) / (STAMP.strikes - 0.33)) ** 2)));
