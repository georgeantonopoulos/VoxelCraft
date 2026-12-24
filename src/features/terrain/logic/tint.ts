import { MaterialType } from '@/types';

/** Average linear albedo of each ground (measured from public/textures/ground). */
export const TINT: Partial<Record<MaterialType, readonly [number, number, number]>> = {
  [MaterialType.STONE]: [0.13, 0.121, 0.106],
  [MaterialType.DIRT]: [0.115, 0.078, 0.05],
  [MaterialType.GRASS]: [0.09, 0.11, 0.035],
  [MaterialType.SAND]: [0.373, 0.291, 0.190],
  [MaterialType.SNOW]: [0.803, 0.819, 0.849],
  [MaterialType.RED_SAND]: [0.4, 0.166, 0.085],
  [MaterialType.ICE]: [0.52, 0.66, 0.74],
  [MaterialType.JUNGLE_GRASS]: [0.081, 0.081, 0.027],
};
