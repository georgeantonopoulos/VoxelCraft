import { MEADOW_MAP_METERS } from '../logic/meadowMap';

/**
 * How the meadow varies from place to place. Blades and the ground beneath use
 * the same function, so distant turf keeps the colour of the grass that has
 * faded out over it. Reads `uMeadowMap` (logic/meadowMap.ts).
 */
export const MEADOW_TINT_GLSL = /* glsl */ `
  uniform sampler2D uMeadowMap;
  struct Meadow { vec3 root; vec3 tip; vec3 straw; float height; float seed; float dry; };

  Meadow meadowAt(vec2 xz, float biome) {
    vec3 map = texture(uMeadowMap, xz / ${MEADOW_MAP_METERS}.0).rgb;
    float patchy = map.g;
    float lush = smoothstep(0.2, 0.8, map.r * 0.6 + map.g * 0.4);
    Meadow m;
    m.root = mix(vec3(0.050, 0.066, 0.018), vec3(0.026, 0.056, 0.014), lush);
    m.tip = mix(vec3(0.185, 0.190, 0.062), vec3(0.092, 0.158, 0.036), lush);
    m.straw = vec3(0.40, 0.31, 0.16);
    m.height = mix(0.27, 0.52, smoothstep(0.15, 0.85, map.b * 0.6 + map.g * 0.4)) * mix(0.8, 1.2, lush);
    m.seed = 0.035 * smoothstep(0.4, 0.85, patchy);
    m.dry = mix(0.17, 0.05, lush);
    if (biome > 8.5 && biome < 9.5) {          // savanna: tall and golden
      m.root = mix(m.root, vec3(0.13, 0.10, 0.045), 0.7); m.tip = mix(m.tip, vec3(0.36, 0.28, 0.12), 0.8);
      m.height *= 1.8; m.dry = 0.55; m.seed *= 2.5;
    } else if (biome > 6.5 && biome < 7.5) {   // mountains: short and grey-green
      m.tip = mix(m.tip, vec3(0.17, 0.18, 0.085), 0.5); m.height *= 0.6; m.dry += 0.12;
    } else if (biome > 3.5 && biome < 4.5) {   // jungle: deep green
      m.root *= 0.75; m.tip = mix(m.tip, vec3(0.055, 0.135, 0.028), 0.7); m.height *= 1.15; m.dry = 0.02;
    } else if (biome > 0.5 && biome < 1.5) {   // the grove
      m.tip = mix(m.tip, vec3(0.085, 0.165, 0.045), 0.5);
    }
    return m;
  }

  // Tufts and bare places of a wood's floor, 0 bare .. 1 tuft: grass stands on the one, leaves lie in the other.
  float tuftAt(vec2 xz) {
    float v = textureLod(uMeadowMap, xz / 11.0, 0.0).g * 0.6 + textureLod(uMeadowMap, xz.yx / 4.3 + 0.27, 0.0).r * 0.4;
    return smoothstep(0.36, 0.54, v);
  }

  // Leaves on that floor, 0..1: in drifts between the tufts, with own (0..1) to roughen the edge. The ground and FallenLeaves share it.
  float litterOf(float shade, float tuft, float own) {
    return smoothstep(0.32, 0.62, shade * 0.55 + (1.0 - tuft * 0.75) * 0.35 + (own - 0.5) * 0.5) * smoothstep(0.05, 0.35, shade);
  }

  // Clumps and hollows of ground seen from afar, around 1. Mip maps smooth it with distance.
  float farMottle(vec2 xz) {
    float fine = texture(uMeadowMap, xz / 9.0).g, mid = texture(uMeadowMap, xz.yx / 31.0 + 0.4).b;
    return mix(0.62, 1.38, fine) * mix(0.78, 1.22, mid);
  }
  // Grass too far away to have blades: they shade each other, so it is darker than any one of them.
  vec3 farSward(Meadow m, vec2 xz) {
    vec3 c = mix(mix(m.root, m.tip, 0.55), m.straw, m.dry * 0.5) * vec3(0.74, 0.66, 0.62);
    return c * farMottle(xz);
  }
`;
