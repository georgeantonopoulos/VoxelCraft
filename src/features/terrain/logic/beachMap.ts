import { beachAt } from './beaches';
import { CoarseMap } from './coarseMap';

/** The beaches round the player: ground, water and stones read the same numbers from it. Rules ask `beachAt`. */
const STEP = 16, SIDE = 64;
export const beachMap = new CoarseMap(STEP, SIDE, (x, z) => { const b = beachAt(x, z); return [b.pebble, b.tone, b.coarse, b.sea]; });
if (typeof window !== 'undefined') (window as unknown as { __beach?: unknown }).__beach = { at: beachAt, map: beachMap };

export const BEACH_MAP_GLSL = /* glsl */ `
  uniform sampler2D uBeach;
  // x pebbles, y tone (0 grey, 0.5 golden, 1 pale), z coarse, w open sea
  vec4 beachAt(vec2 xz) { return textureLod(uBeach, xz / ${(STEP * SIDE).toFixed(1)}, 0.0); }
`;
