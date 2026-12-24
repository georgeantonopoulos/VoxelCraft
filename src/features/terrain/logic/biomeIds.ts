import type { BiomeType } from './BiomeManager';

/** The number each land goes by in the ground atlas, the far land and their shaders. */
export const BIOME_IDS: Record<BiomeType, number> = {
  PLAINS: 0, THE_GROVE: 1, DESERT: 2, RED_DESERT: 3, JUNGLE: 4, SNOW: 5, ICE_SPIKES: 6, MOUNTAINS: 7, BEACH: 8, SAVANNA: 9, SKY_ISLANDS: 10,
};

/** Lands whose earth stays bare: deserts, snow, ice, beach. (Turf is turf in any of them: near a border the ground follows a more ragged line than the land's name.) */
export const BARREN: ReadonlySet<number> = new Set([BIOME_IDS.DESERT, BIOME_IDS.RED_DESERT, BIOME_IDS.SNOW, BIOME_IDS.ICE_SPIKES, BIOME_IDS.BEACH]);
