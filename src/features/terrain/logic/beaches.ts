import { noise as noise3D, noiseToUniform } from '@core/math/noise';
import { WATER_LEVEL } from '@/constants';
import { BiomeManager, WorldType } from './BiomeManager';
import { metresToRiver } from './terrainShape';

/**
 * What a beach is made of, from place to place along the coast: fine pale sand,
 * coarse golden sand, grey sand, pebbles, and mixed stretches between. Drawn, not
 * dug: the land itself is SAND everywhere, so nothing of a saved world changes.
 * Pure (seed and place); `beachMap` carries it to the shaders.
 */
export interface Beach {
  /** 0 sand, 1 pebbles. */
  pebble: number;
  /** 0 grey, 0.5 golden, 1 pale. */
  tone: number;
  /** How coarse the grains are. */
  coarse: number;
  /** 1 on the open shore, where waves run up; 0 at rivers and lakes inland. */
  sea: number;
}

const smooth = (lo: number, hi: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo))); return t * t * (3 - 2 * t); };
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

export function beachAt(x: number, z: number): Beach {
  const { temp, humid, continent } = BiomeManager.getClimate(x, z);
  const drift = (metres: number, y: number): number => noiseToUniform(noise3D(x / metres, y, z / metres));
  // Cold and stormy coasts are of stone and dark sand; warm ones of shell and coral.
  const cold = smooth(-0.15, 0.5, -temp), warm = smooth(0.15, 0.6, temp);
  const pebble = smooth(0.67, 0.90, drift(300, 41.3) + 0.14 * cold - 0.06 * warm);
  const wet = smooth(-0.2, 0.4, humid);
  const tone = clamp01(smooth(0.12, 0.88, drift(520, 47.9)) * 0.85 + 0.075 + warm * (0.1 + 0.2 * wet) - 0.35 * cold);
  // Waves come in from the open sea; they do not turn up a river, and are small at its mouth.
  let sea = BiomeManager.getWorldType() === WorldType.SKY_ISLANDS ? 0 : 1 - smooth(0.17, 0.30, continent + 0.06);
  if (sea > 0) sea *= smooth(16, 60, metresToRiver(x, z));
  return {
    pebble, tone, sea,
    coarse: clamp01(0.15 + 0.7 * drift(210, 53.7) + 0.5 * pebble - 0.35 * smooth(0.6, 0.95, tone)),
  };
}

type RGB = readonly [number, number, number];
/** Against the sand scan's own colour (TINT). */
const GREY: RGB = [0.60, 0.68, 0.84], GOLD: RGB = [1.10, 0.96, 0.74], PALE: RGB = [1.60, 1.74, 1.98];
/** Mean linear colour of a pebble beach. */
const PEBBLES: RGB = [0.185, 0.172, 0.150];
/** Above the water (m): the coast's own sand up to the first, that of dunes and deserts from the second. */
const FROM = 5, TO = 11;

/** Mean colour of the sand at a place, for whatever draws it from afar. */
export function beachTint(base: RGB, x: number, height: number, z: number): RGB {
  const near = 1 - smooth(FROM, TO, height - WATER_LEVEL);
  if (near <= 0) return base;
  const { pebble, tone } = beachAt(x, z), k = Math.min(1, tone * 2), p = Math.max(0, tone * 2 - 1);
  const stones = pebble * (1 - smooth(2.6, 4.2, height - WATER_LEVEL));
  return [0, 1, 2].map((c) => {
    const sand = base[c] * (1 + (GREY[c] + (GOLD[c] - GREY[c]) * k + (PALE[c] - GOLD[c]) * p - 1) * near);
    return sand + (PEBBLES[c] - sand) * stones * 0.85;
  }) as unknown as RGB;
}

const vec = (c: RGB): string => `vec3(${c.map((v) => v.toFixed(3)).join(', ')})`;
export const BEACH_TINT_GLSL = /* glsl */ `
  // Colour of the sand against the plain one, by the beach's tone and the height above the water.
  vec3 beachTone(float tone, float h) {
    vec3 own = mix(mix(${vec(GREY)}, ${vec(GOLD)}, clamp(tone * 2.0, 0.0, 1.0)), ${vec(PALE)}, clamp(tone * 2.0 - 1.0, 0.0, 1.0));
    return mix(own, vec3(1.0), smoothstep(${FROM.toFixed(1)}, ${TO.toFixed(1)}, h));
  }
`;

/** Whether a foot set down on sand here comes down on pebbles. */
export function onPebbles(x: number, y: number, z: number): boolean {
  const h = y - WATER_LEVEL;
  return h < 2.8 && h > -3 && beachAt(x, z).pebble > 0.55;
}
