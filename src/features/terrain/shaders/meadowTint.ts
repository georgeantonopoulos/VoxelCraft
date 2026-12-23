/**
 * How the meadow varies from place to place. Blades and the ground beneath use
 * the same function, so distant turf keeps the colour of the grass that has
 * faded out over it. Needs a `sampler3D uNoiseTexture`.
 */
export const MEADOW_TINT_GLSL = /* glsl */ `
  uniform highp sampler3D uNoiseTexture;
  struct Meadow { vec3 root; vec3 tip; vec3 straw; float height; float seed; float dry; };

  Meadow meadowAt(vec2 xz, float biome) {
    float broad = texture(uNoiseTexture, vec3(xz * 0.0065, 0.43)).r;
    float patchy = texture(uNoiseTexture, vec3(xz * 0.041, 0.77)).g;
    float tuft = texture(uNoiseTexture, vec3(xz * 0.31, 0.13)).r;
    float lush = smoothstep(0.3, 0.7, broad * 0.6 + patchy * 0.4);
    Meadow m;
    m.root = mix(vec3(0.050, 0.066, 0.018), vec3(0.026, 0.056, 0.014), lush);
    m.tip = mix(vec3(0.185, 0.190, 0.062), vec3(0.092, 0.158, 0.036), lush);
    m.straw = vec3(0.40, 0.31, 0.16);
    m.height = mix(0.15, 0.36, smoothstep(0.34, 0.7, tuft * 0.65 + patchy * 0.35)) * mix(0.8, 1.2, lush);
    m.seed = 0.035 * smoothstep(0.45, 0.65, patchy);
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
`;
