/**
 * The wandering lights: once enough hollows are awake, a few of the stars on a
 * clear night are not stars. They hang still among the others for a while,
 * then glide off, or dart and stop dead, or turn sharp corners, go out, and
 * are somewhere else. Nobody says what they are: it is the first sign of
 * visitors who come later.
 *
 * Pure: the same seed, light and moment always give the same place. The sky
 * dome draws them (`AtmosphereManager`).
 */
export const WANDERERS = {
  /** Hollows awake before the first are seen. */
  from: 5,
  /** How many there are then, and with each further hollow. */
  first: 3,
  most: 6,
  /** Seconds a light spends between one resting place and the next, the rest included. */
  leg: 15,
  /** Legs before it goes out and turns up in another part of the sky. */
  visit: 6,
  /** How far it strays from the middle of its part of the sky (radians). */
  stray: 0.3,
  /** Height above the horizon of that middle, lowest and highest (radians): over the trees, still seen by someone looking ahead. */
  low: 0.52, high: 0.85,
} as const;

export interface Wanderer {
  /** Where in the sky: a unit vector. */
  x: number; y: number; z: number;
  /** 0 out .. 1 at its brightest, a good deal brighter than any star. */
  light: number;
  /** Which visit this is: when it changes, the light is in another part of the sky, and did not travel there. */
  visit: number;
}

type Spot = [across: number, up: number];

const roll = (seed: number, light: number, step: number, what: number): number => {
  let a = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(light + 1, 0x85ebca77) ^ Math.imul(step | 0, 0x27d4eb2f) ^ Math.imul(what, 0xc2b2ae3d)) >>> 0;
  a = Math.imul(a ^ (a >>> 15), 0x2c1b3c6d);
  a = Math.imul(a ^ (a >>> 12), 0x297a2d39);
  return ((a ^ (a >>> 15)) >>> 0) / 4294967296;
};
const ramp = (lo: number, hi: number, x: number): number => {
  const k = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return k * k * (3 - 2 * k);
};
const between = (a: Spot, b: Spot, k: number): Spot => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

/** How many wander with so many hollows awake. */
export const wanderersFor = (hollowsAwake: number): number =>
  hollowsAwake < WANDERERS.from ? 0 : Math.min(WANDERERS.most, WANDERERS.first + Math.floor(hollowsAwake) - WANDERERS.from);

/** A place within its part of the sky, evenly spread over a disc. */
const spotOf = (seed: number, light: number, step: number, what: number): Spot => {
  const a = roll(seed, light, step, what) * Math.PI * 2, r = Math.sqrt(roll(seed, light, step, what + 1)) * WANDERERS.stray;
  return [Math.cos(a) * r, Math.sin(a) * r];
};

/** Where it is on the way from one resting place to the next, `s` seconds into the leg. */
const onLeg = (seed: number, light: number, leg: number, s: number): Spot => {
  const from = spotOf(seed, light, leg, 1), to = spotOf(seed, light, leg + 1, 1);
  const style = roll(seed, light, leg, 3), start = 2.5 + roll(seed, light, leg, 4) * 4.5, gone = s - start;
  if (gone <= 0) return from;
  // A slow, even glide, as no star does.
  if (style < 0.4) return between(from, to, ramp(0, 7.5, gone));
  // One dart, and it stands still again.
  if (style < 0.7) return between(from, to, ramp(0, 0.9, gone));
  // Corners: three straight darts with a breath between them.
  const way = [from, spotOf(seed, light, leg, 5), spotOf(seed, light, leg, 7), to];
  const k = Math.min(2, Math.floor(gone / 1.3));
  return between(way[k], way[k + 1], ramp(0, 0.7, gone - k * 1.3));
};

/** The `light`-th wanderer at `t` seconds. */
export const wandererAt = (seed: number, light: number, t: number, out: Wanderer): Wanderer => {
  const { leg, visit, low, high } = WANDERERS;
  // Not all of them move on at the same moment.
  const now = t + roll(seed, light, 0, 11) * leg * visit, n = Math.floor(now / leg), stay = Math.floor(n / visit);
  const [across, up] = onLeg(seed, light, n, now - n * leg);
  // Each keeps to its own share of the horizon, so whichever way one looks there is one not far off.
  const round = light * 2.39996 + (roll(seed, light, stay, 12) - 0.5) * 1.6;
  const height = low + (high - low) * roll(seed, light, stay, 13);
  const rise = height + up, turn = round + across / Math.cos(height), flat = Math.cos(rise);
  const into = now - stay * visit * leg, left = visit * leg - into;
  out.x = Math.sin(turn) * flat; out.y = Math.sin(rise); out.z = Math.cos(turn) * flat;
  out.visit = stay;
  out.light = ramp(0, 3, into) * ramp(0, 1.5, left) * (0.65 + 0.35 * roll(seed, light, stay, 14));
  return out;
};
