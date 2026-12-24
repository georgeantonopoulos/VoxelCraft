import { AIR_BLOCK_GLSL } from './airBlock';

/**
 * Air and sun as every material sees them (built as nodes in `core/gpu/sunShadow.ts`).
 *
 *  - Air: aerial perspective with height falloff, ground mist and forward
 *    scattering toward the sun.
 *  - Sun: four shadow maps make one sun. Maps 0-2 are cascades (near to far,
 *    soft, sharper at contact); map 3 looks straight down and tells how much
 *    sky a point sees, which shades everything under trees and roofs.
 *
 * A shader can define SUN_CHEAP to take few shadow samples (thin, busy things:
 * grass, leaves), and AIR_LIGHT (a float expression) to say how much daylight
 * reaches its own air, e.g. terrain inside a cave seen from outside.
 */

/** Aerial perspective: `applyAir(colour, vector from camera to point, light 0..1)`. */
export const AIR_GLSL = /* glsl */ `
${AIR_BLOCK_GLSL}
#ifndef AIR_FUNCTIONS
#define AIR_FUNCTIONS
float airColumn(float density, float invH, float base, float camY, float dy, float dist) {
  float start = density * exp(-clamp((camY - base) * invH, -1.5, 60.0));
  float k = dy * invH;
  float f = abs(k) < 1e-3 ? 1.0 - 0.5 * k : (1.0 - exp(-clamp(k, -8.0, 60.0))) / k;
  return start * f * dist;
}
vec3 airInscatter(vec3 dir) {
  float mu = dot(dir, airSun.xyz);
  float g = airGlow.w;
  float ph = (1.0 - g) * (1.0 - g) * (1.0 - g) / pow(max(1.0 + g * g - 2.0 * g * mu, 1e-3), 1.5);
  return airHaze.rgb + airGlow.rgb * ph;
}
vec3 applyAir(vec3 col, vec3 ray, float light) {
  float dist = length(ray);
  vec3 dir = ray / max(dist, 1e-3);
  float od = airColumn(airHaze.w, airShape.x, airShape.y, cameraPosition.y, ray.y, dist);
  float mist = airColumn(airShape.z, airShape.w, airShape.y, cameraPosition.y, ray.y, dist);
  vec3 T = exp(-od * airTint.rgb - mist);
  // Air under the trees is in shade; sunlit haze only starts where the forest opens.
  vec3 shaded = pow(T, vec3(min(1.0, airShade.y / max(dist, 1e-3))));
  vec3 lit = (1.0 - shaded) * airShade.z * mix(vec3(1.0), vec3(0.92, 1.04, 0.74), airShade.x) + (shaded - T);
  // Air close by is lit by the whole dome and the dark ground under it, about half as bright as the
  // far rim of the sky; only a long way through it takes on that colour. Lit by the rim all along,
  // dusk mist glowed before trees ten steps away and turned them flat and mauve.
  lit *= mix(0.38, 1.0, smoothstep(15.0, 230.0, dist));
  return col * T + airInscatter(dir) * lit * airSun.w * light;
}
#endif
`;

/** Reading the sun's four maps. */
export const SUN_SHADOW_GLSL = /* glsl */ `
  ${AIR_BLOCK_GLSL}
  float shadowNoise() {
    // Interleaved gradient noise, shifted every frame (temporal AA averages it).
    vec2 p = gl_FragCoord.xy + 5.588238 * mod(airSky.w, 32.0);
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
  }
  vec2 shadowDisk(int i, int n, float phi) {
    float r = sqrt((float(i) + 0.5) / float(n));
    float a = float(i) * 2.39996323 + phi;
    return r * vec2(cos(a), sin(a));
  }
  bool shadowInside(vec3 c, float m) {
    return all(greaterThan(c, vec3(m, m, 0.0))) && all(lessThan(c, vec3(1.0 - m, 1.0 - m, 1.0)));
  }
  // The maps are plain depth (App asks for basic shadow maps): the softening is all ours.
  float sunLit(sampler2D map, vec2 uv, float z) { return step(z, texture2D(map, uv).r); }
  // World-space softness: a sharp contact that widens with distance to the caster.
  float sunCascade(sampler2D map, vec3 c, float texel, float bias, float depthRange, float phi) {
    float inv = 1.0 / (texel * directionalLightShadows[ 0 ].shadowMapSize.x);
    #ifdef SUN_CHEAP
    float few = 0.0;
    for (int j = 0; j < 3; j++) few += sunLit(map, c.xy + shadowDisk(j, 3, phi) * max(texel * 1.5, 0.03) * inv, c.z + bias);
    return few / 3.0;
    #else
    float blockers = 0.0, sum = 0.0;
    float search = max(0.35, texel * 2.0) * inv;
    for (int j = 0; j < 5; j++) {
      float d = texture2D(map, c.xy + shadowDisk(j, 5, phi) * search).r;
      if (d < c.z + bias) { blockers += 1.0; sum += d; }
    }
    if (blockers < 0.5) return 1.0;
    float gap = (c.z - sum / blockers) * depthRange; // metres between caster and receiver
    float soft = clamp(gap * 0.022, texel * 1.1, 0.45) * inv;
    float lit = 0.0;
    for (int j = 0; j < 9; j++) lit += sunLit(map, c.xy + shadowDisk(j, 9, phi) * soft, c.z + bias);
    return lit / 9.0;
    #endif
  }
  float sunShadow() {
    float phi = shadowNoise() * 6.2831853;
    float dither = fract(phi * 1.7) * 0.06;
    vec3 c0 = vDirectionalShadowCoord[ 0 ].xyz / vDirectionalShadowCoord[ 0 ].w;
    if (shadowInside(c0, 0.02 + dither)) return sunCascade(directionalShadowMap[ 0 ], c0, airCascade.x, directionalLightShadows[ 0 ].shadowBias, 600.0, phi);
    vec3 c1 = vDirectionalShadowCoord[ 1 ].xyz / vDirectionalShadowCoord[ 1 ].w;
    if (shadowInside(c1, 0.02 + dither)) return sunCascade(directionalShadowMap[ 1 ], c1, airCascade.y, directionalLightShadows[ 1 ].shadowBias, 600.0, phi);
    vec3 c2 = vDirectionalShadowCoord[ 2 ].xyz / vDirectionalShadowCoord[ 2 ].w;
    if (shadowInside(c2, 0.01)) {
      float s = 0.0;
      float r = 1.6 / directionalLightShadows[ 2 ].shadowMapSize.x;
      for (int j = 0; j < 4; j++) s += sunLit(directionalShadowMap[ 2 ], c2.xy + shadowDisk(j, 4, phi) * r, c2.z + directionalLightShadows[ 2 ].shadowBias);
      vec2 e = abs(c2.xy - 0.5) * 2.0;
      return mix(s * 0.25, 1.0, smoothstep(0.82, 0.98, max(e.x, e.y)));
    }
    return 1.0;
  }
  // Share of open sky above: a wide look at the map drawn from straight above.
  float skyOpen() {
    vec3 c = vDirectionalShadowCoord[ 3 ].xyz / vDirectionalShadowCoord[ 3 ].w;
    if (!shadowInside(c, 0.02)) return 1.0;
    float phi = shadowNoise() * 6.2831853;
    float inv = 1.0 / (airCascade.w * directionalLightShadows[ 3 ].shadowMapSize.x);
    float open = 0.0;
    #ifdef SUN_CHEAP
    const int LOOKS = 3;
    #else
    const int LOOKS = 7;
    #endif
    for (int j = 0; j < LOOKS; j++) {
      vec2 o = shadowDisk(j, LOOKS, phi);
      // Farther samples only count casters that rise above a slanted cone.
      float rise = length(o) * 1.2 / 300.0;
      open += sunLit(directionalShadowMap[ 3 ], c.xy + o * 3.4 * inv, c.z - rise - 0.0009);
    }
    vec2 e = abs(c.xy - 0.5) * 2.0;
    float v = mix(open / float(LOOKS), 1.0, smoothstep(0.8, 0.98, max(e.x, e.y)));
    return mix(1.0, v, airSky.x);
  }
`;
