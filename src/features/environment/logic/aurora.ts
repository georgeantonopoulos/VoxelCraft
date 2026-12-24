/**
 * When and where the northern lights are seen. Pure: the same seed, night and
 * hour always give the same show.
 */
export interface AuroraSky {
  /** 0 none .. 1 a great night. */
  strength: number;
  /** 0 a glow far away in the north .. 1 curtains overhead. */
  reach: number;
}

export const AURORA = {
  /** Share of nights without any. */
  quiet: 0.3,
  /** Nights so strong that a faint glow is seen even from warm land. */
  great: 0.9,
  /** What is left of it there. */
  farGlow: 0.16,
  /** Ground climate: all of it at or below `cold`, none of its own above `mild`. */
  cold: -0.42,
  mild: -0.05,
} as const;

const NONE: AuroraSky = { strength: 0, reach: 0 };

const ramp = (lo: number, hi: number, x: number): number => {
  const k = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return k * k * (3 - 2 * k);
};

const roll = (seed: number, night: number, what: number): number => {
  let a = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(night | 0, 0x85ebca77) ^ Math.imul(what, 0xc2b2ae3d)) >>> 0;
  a = Math.imul(a ^ (a >>> 15), 0x2c1b3c6d);
  a = Math.imul(a ^ (a >>> 12), 0x297a2d39);
  return ((a ^ (a >>> 15)) >>> 0) / 4294967296;
};

/** Which night it is, and how far through it (0 sunset .. 1 sunrise), from the angle of the sun (`calculateOrbitAngle`). */
export const nightOf = (sunAngle: number): { night: number; hour: number } => {
  const turns = (sunAngle + Math.PI / 2) / (Math.PI * 2);
  const night = Math.floor(turns);
  return { night, hour: Math.min(1, Math.max(0, (turns - night) * 2 - 1)) };
};

/** How strong this night is at its best, 0..1. */
export const nightPower = (seed: number, night: number): number => {
  const luck = roll(seed, night, 1);
  return luck < AURORA.quiet ? 0 : 0.35 + 0.65 * ((luck - AURORA.quiet) / (1 - AURORA.quiet));
};

/** How cold the land is to the eyes of the lights: 0 mild or warm .. 1 snow country. */
export const coldness = (temp: number): number => 1 - ramp(AURORA.cold, AURORA.mild, temp);

export const auroraAt = (seed: number, night: number, hour: number, overcast: number, cold: number): AuroraSky => {
  const power = nightPower(seed, night);
  if (power <= 0 || hour <= 0 || hour >= 1) return NONE;
  // It comes after dusk, is gone before dawn, and swells and sinks in between: two or three times a night.
  const dark = ramp(0.08, 0.24, hour) * (1 - ramp(0.8, 0.94, hour));
  const beats = 2 + roll(seed, night, 2) * 1.5;
  const swell = 0.5 - 0.5 * Math.cos((hour * beats + roll(seed, night, 3)) * Math.PI * 2);
  const clear = 1 - ramp(0.35, 0.9, overcast);
  const show = power * dark * (0.3 + 0.7 * swell) * clear;
  const own = Math.min(1, Math.max(0, cold));
  const far = power > AURORA.great ? AURORA.farGlow : 0;
  const strength = show * Math.max(own, far);
  return strength < 0.002 ? NONE : { strength, reach: own * (0.55 + 0.45 * power) };
};
