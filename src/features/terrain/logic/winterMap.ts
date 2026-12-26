import { MaterialType } from '@/types';
import { BiomeManager } from './BiomeManager';
import { CoarseMap } from './coarseMap';
import { healedLand } from './healedLand';

/**
 * Where snow lies, for whatever stands there: boughs, trunks, boulders carry it
 * on their upper side. The ground itself has its snow from the generator
 * (`getGroundCover`), which this follows, coarsely: over a border it thins out
 * within some twenty metres, and a dusting reaches a little into milder land.
 * Round a woken hollow it has melted.
 */
const STEP = 16, SIDE = 128;

export const winterAt = (x: number, z: number): number => {
  const { temp } = BiomeManager.getGround(x, z).climate;
  if (temp > -0.3) return 0;
  const cover = BiomeManager.getGroundCover(BiomeManager.getBiomeAt(x, z), temp, 0, 0), lies = cover === MaterialType.SNOW || cover === MaterialType.ICE;
  return (lies ? 1 : 0.3 * Math.min(1, (-0.3 - temp) / 0.15)) * (1 - healedLand.at(x, z));
};

export const winterMap = new CoarseMap(STEP, SIDE, (x, z) => [winterAt(x, z), 0, 0, 0]);
/** The one uniform of all that reads it. */
export const uWinter = { value: winterMap.texture };
if (typeof window !== 'undefined') (window as unknown as { __winter?: unknown }).__winter = { at: winterAt, map: winterMap };

/** `winterAt(xz)`: how deep in snow things stand there, 0..1. */
export const WINTER_GLSL = /* glsl */ `
  uniform sampler2D uWinter;
  float winterAt(vec2 xz) { return textureLod(uWinter, xz / ${(STEP * SIDE).toFixed(1)}, 0.0).r; }
`;
/** `snowOn`: how much of it lies on a side that faces up by `up`; `grain` 0..1 frays its edge. */
export const SNOW_ON_GLSL = /* glsl */ `
  float snowHash(vec2 p) { p = mod(p, 61.0); return fract(sin(p.x * 12.9 + p.y * 78.2) * 437.5); }
  /** Lumps without a pattern, 0..1. */
  float snowLumps(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(snowHash(i), snowHash(i + vec2(1.0, 0.0)), f.x), mix(snowHash(i + vec2(0.0, 1.0)), snowHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  const vec3 SNOW_ON_THINGS = vec3(0.74, 0.78, 0.84);
  float snowOn(float winter, float up, float grain) {
    return winter < 0.01 ? 0.0 : smoothstep(0.42, 0.62, up * 0.62 + (grain - 0.5) * 0.5 + winter * 0.28) * smoothstep(0.0, 0.25, winter);
  }
`;
