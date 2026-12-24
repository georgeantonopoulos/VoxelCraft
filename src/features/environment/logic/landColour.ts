import { WATER_LEVEL } from '@/constants';
import { BiomeManager } from '@features/terrain/logic/BiomeManager';
import { TerrainService } from '@features/terrain/logic/terrainService';
import { healedLand } from '@features/terrain/logic/healedLand';
import { TINT } from '@features/terrain/logic/tint';
import { MaterialType } from '@/types';

type Rgb = [number, number, number];

/** Turf with its flowers, earth and litter, seen as a whole; open water, which gives little back. */
const TURF: Readonly<Rgb> = [0.13, 0.125, 0.07], WATER: Readonly<Rgb> = [0.045, 0.06, 0.065];

/** How far around the ground still lights what stands in the middle (metres); near ground counts for more. */
const RINGS = [{ r: 0, n: 1, w: 0.2 }, { r: 9, n: 6, w: 0.5 }, { r: 26, n: 6, w: 0.3 }] as const;

function colourAt(x: number, z: number): Readonly<Rgb> {
  const h = TerrainService.getHeightAt(x, z);
  if (h < WATER_LEVEL - 0.3) return WATER;
  const slope = Math.hypot(TerrainService.getHeightAt(x + 2, z) - h, TerrainService.getHeightAt(x, z + 2) - h) / 2;
  const land = BiomeManager.getBiomeAt(x, z);
  if (land === 'SAVANNA') return TURF; // earth under tall grass
  const cover = BiomeManager.getGroundCover(land, BiomeManager.getGround(x, z).climate.temp, slope, 0);
  return cover === MaterialType.GRASS || cover === MaterialType.JUNGLE_GRASS ? TURF : TINT[cover] ?? TURF;
}

/** The colour of the land around a place: what it throws back up of the light that falls on it (snow most of it, turf little). */
export function landColour(x: number, z: number): Rgb {
  const out: Rgb = [0, 0, 0];
  for (const { r, n, w } of RINGS) for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, c = colourAt(px, pz), green = c === WATER ? 0 : healedLand.at(px, pz);
    for (let k = 0; k < 3; k++) out[k] += ((c[k] + (TURF[k] - c[k]) * green) * w) / n;
  }
  return out;
}
