import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { gustAt } from '@features/terrain/logic/meadowMap';

/** The wind as made things feel it: the very gusts that run through the grass, stronger while rain is gathering. */
export const WIND_WAY = { x: 0.924, z: 0.382 } as const;

/** How hard a gust pulls, 0..1, under a sky so overcast (0..1). */
export const pull = (gust: number, overcast: number): number => Math.min(1, gust * (0.7 + 0.5 * overcast) + 0.05 + 0.3 * overcast);

export const stirAt = (x: number, z: number): number => pull(gustAt(x, z, sharedUniforms.uTime.value), sharedUniforms.uOvercast.value);
