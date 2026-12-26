/**
 * Whether it rains or snows: by how cold the ground is where the player stands
 * (`BiomeManager.getGround`). One shower may turn from one to the other on the
 * way up a mountain. Snow comes oftener than rain and takes longer to pass.
 */
export const SNOWFALL = {
  /** Ground climate: nothing but snow at or below `snow`, nothing but rain at or above `rain`. */
  snow: -0.44, rain: -0.3,
  /** How much sooner a clear spell ends in cold country, and how much longer it then falls. */
  sooner: 2.2, longer: 2.6,
  /** Tracks fill this much faster while it snows its hardest. */
  fills: 9,
};

/** Share of what falls that falls as snow, 0..1. */
export const snowShare = (temp: number): number => {
  const k = Math.min(1, Math.max(0, (SNOWFALL.rain - temp) / (SNOWFALL.rain - SNOWFALL.snow)));
  return k * k * (3 - 2 * k);
};

/** How fast the hours of a phase of the weather pass. */
export const paceOf = (phase: 'clear' | 'gathering' | 'rain' | 'clearing', share: number): number =>
  phase === 'clear' ? 1 + (SNOWFALL.sooner - 1) * share : phase === 'rain' ? 1 / (1 + (SNOWFALL.longer - 1) * share) : 1;
