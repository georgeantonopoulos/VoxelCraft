import type { BiomeType } from '@features/terrain/logic/BiomeManager';

/** Seeds with a tuft of hairs, let go by the meadow: how many of them the air holds, 0..1. Whoever goes crouched, close to the grass, meets more. */
export const AIRBORNE = {
  /** Always about, and while one goes crouched. */
  usual: 0.22, low: 1,
  /** What share of them is away from trees: hardly any, but enough to read the wind by for one who creeps up on something. */
  open: 0.08, openLow: 0.5,
  /** How much of it each land has: where nothing blooms, nothing flies. */
  lands: { THE_GROVE: 1, PLAINS: 1, SAVANNA: 0.8, MOUNTAINS: 0.5, JUNGLE: 0.6, BEACH: 0.5, SKY_ISLANDS: 0.8, DESERT: 0.3, RED_DESERT: 0.3 } as Partial<Record<BiomeType, number>>,
  /** Rain takes them down from here on, and by here there are none. */
  rain: [0.03, 0.2],
  /** Seconds until it has followed a change. */
  follows: 1.5,
} as const;

export const seedsInAir = (biome: BiomeType, low: boolean, rain: number, inside: number): number => {
  const [from, to] = AIRBORNE.rain, dry = 1 - Math.min(1, Math.max(0, (rain - from) / (to - from)));
  return (AIRBORNE.lands[biome] ?? 0) * (low ? AIRBORNE.low : AIRBORNE.usual) * dry * (1 - Math.min(1, Math.max(0, inside * 2)));
};
