import { DAY_FRACTION, START_PHASE } from '@core/graphics/celestial';

/** When one can sleep, and until when (pure). Times are the sky's own seconds, `speed` its pace (celestial.ts). */

/** From this share of the day on one is tired: the sun stands a hand above the land. */
const TIRED = 0.93;
/** One wakes this far into the new day: the sun is up, the light still low. */
const WOKEN = 0.055;

const TURN = Math.PI * 2;
/** How far through its day and night the sky is, 0 sunrise .. DAY_FRACTION sunset .. 1. */
const phaseAt = (t: number, speed: number): number => {
  const cycles = (t * speed) / TURN + START_PHASE;
  return cycles - Math.floor(cycles);
};

export const isTired = (t: number, speed: number): boolean => phaseAt(t, speed) >= DAY_FRACTION * TIRED;

/** Seconds of the sky until the sun is just low enough to lie down (0 when it is). */
export const untilDusk = (t: number, speed: number): number =>
  speed > 0 && !isTired(t, speed) ? ((DAY_FRACTION * TIRED + 0.03 - phaseAt(t, speed)) * TURN) / speed : 0;

/** Seconds of the sky from now until one wakes. */
export const untilMorning = (t: number, speed: number): number =>
  speed > 0 ? ((DAY_FRACTION * WOKEN + 1 - phaseAt(t, speed)) % 1) * TURN / speed : 0;

/** A night's sleep as it is seen (s): the body goes down, the lids close, the night passes, they open, one gets up. */
export const SLEEP = { down: 1.7, shut: 1.1, dark: 2.7, passes: 3.4, open: 6.4, rise: 8, up: 9.7 } as const;

const ease = (k: number): number => { const t = Math.min(1, Math.max(0, k)); return t * t * (3 - 2 * t); };

/** At `age` seconds into it: how far the body lies down, how much of the night has gone, whether the lids are shut. */
export const sleepAt = (age: number): { lying: number; night: number; shut: boolean; over: boolean } => ({
  lying: age < SLEEP.rise ? ease(age / SLEEP.down) : 1 - ease((age - SLEEP.rise) / (SLEEP.up - SLEEP.rise)),
  night: ease((age - SLEEP.dark) / SLEEP.passes),
  shut: age >= SLEEP.shut && age < SLEEP.open,
  over: age >= SLEEP.up,
});
