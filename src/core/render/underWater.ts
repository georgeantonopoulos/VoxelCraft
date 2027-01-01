import { RIPPLE_TILE, SWELL_TILE } from './waterWaves';

/** What water does to light, from the clear sea (0) to a river with silt in it (1): share lost per metre, and its own colour. */
export const WATER_BODY_GLSL = /* glsl */ `
  vec3 waterTakes(float silt) { return mix(vec3(0.200, 0.074, 0.054), vec3(0.155, 0.096, 0.142), silt); }
  vec3 waterTakesDown(float silt) { return mix(vec3(0.180, 0.048, 0.036), vec3(0.102, 0.064, 0.098), silt); }
  vec3 waterBody(float silt) { return mix(vec3(0.011, 0.064, 0.100), vec3(0.042, 0.065, 0.042), silt); }
`;

/** Sunlight on a bed, gathered by the waves above it (needs `uWaves`). */
export const GATHERED_GLSL = /* glsl */ `
  /** How the waves gather (above 1) or spread (below 1) the light fall metres under them. */
  float gathered(vec2 xz, float fall, float blur) {
    // How far a slope of 1 throws the light aside; more than that where it is shallow, for there the ripples too small for
    // the map do the gathering (without them the web on a knee-deep bed was a blur).
    float h = (min(fall, 5.0) + 3.0 * (1.0 - exp(-fall * 2.6)) * exp(-fall * 0.35)) * 0.25;
    vec2 a = xz / ${RIPPLE_TILE.toFixed(1)}, b = xz / ${SWELL_TILE.toFixed(1)};
    float da = 0.012 + 0.02 * blur, db = 0.008 + 0.01 * blur, lod = 0.5 + 2.5 * blur;
    vec2 a0 = textureLod(uWaves, a, lod).xy, ax = textureLod(uWaves, a + vec2(da, 0.0), lod).xy, az = textureLod(uWaves, a + vec2(0.0, da), lod).xy;
    vec2 b0 = textureLod(uWaves, b, lod).zw, bx = textureLod(uWaves, b + vec2(db, 0.0), lod).zw, bz = textureLod(uWaves, b + vec2(0.0, db), lod).zw;
    float ka = h / (da * ${RIPPLE_TILE.toFixed(1)}), kb = h / (db * ${SWELL_TILE.toFixed(1)});
    vec2 X = vec2(1.0, 0.0) + (ax - a0) * ka + (bx - b0) * kb, Z = vec2(0.0, 1.0) + (az - a0) * ka + (bz - b0) * kb;
    // Threads of light, not patches: what is gathered most keeps rising to a narrow peak, what lies between is duller.
    float g = min(1.0 / max(abs(X.x * Z.y - X.y * Z.x), 0.07), 9.0);
    return mix(g, g * (g + 0.7) / (g + 1.3) * 1.24, 1.0 - blur);
  }
  /** How much of the light on a thing is the web's: none where it lies in shade, told by how little light it sends back. */
  float webShare(vec3 seen, vec3 key, vec3 sky, vec3 sun, float drop, float cloudy) {
    float k = dot(key, vec3(0.3333)) * max(sun.y, 0.0) / 3.14159, s = dot(sky, vec3(0.3333)), lit = dot(seen, vec3(0.3333)) / (k + s + 1e-5);
    return k / (k + s + 1e-5) * smoothstep(0.0, 0.12, sun.y) * smoothstep(0.1, 0.7, drop) * smoothstep(0.04, 0.12, lit) * 0.74 * (1.0 - cloudy);
  }
  /** The same on a thing as it is seen. */
  float webOn(vec3 seen, vec3 key, vec3 sky, vec2 xz, vec3 sun, float drop, float blur, float cloudy) {
    vec3 down = -refract(-sun, vec3(0.0, 1.0, 0.0), 0.75);
    float share = webShare(seen, key, sky, sun, drop, cloudy);
    return share < 0.01 ? 1.0 : mix(1.0, gathered(xz + down.xz / max(down.y, 0.3) * drop, drop, blur), share);
  }
`;

/**
 * The world seen with your eyes under water, laid over the finished scene in
 * the light pass (`pictureShaders.ts`): the water between you and things takes
 * red first and sends its own light back, the sun comes down bent and gathered
 * by the very waves you see on the surface, and hangs in the water as shafts.
 *
 * All of it reads one scene depth, so no other shader needs to know of water.
 */
export const UNDER_WATER_GLSL = /* glsl */ `
  uniform float uWet;         // 0: eyes in the air .. 1: under water
  uniform vec4 uEye;          // where they are; w: height of the surface
  uniform mat4 uTurn;         // from the view's directions to the world's
  uniform vec3 uWaterSun;     // where the sun (or moon) stands
  uniform vec3 uWaterKey;     // its light on a surface facing it
  uniform vec3 uWaterSky;     // light of an average piece of sky
  uniform sampler2D uWaves;
  uniform float uCloudy;      // 0 clear .. 1 overcast: no sun to gather
  uniform float uSilt;        // 0 the sea .. 1 a river
  ${WATER_BODY_GLSL}

  ${GATHERED_GLSL}
  /** v: the thing seen, from the eye, in the view's directions. The fourth number: how strongly the web plays on it. */
  vec4 underWater(vec3 c, vec3 v, float grain) {
    float dist = length(v), web = 0.0;
    vec3 dir = (uTurn * vec4(v / max(dist, 1e-4), 0.0)).xyz;
    float eyeDrop = max(uEye.w - uEye.y, 0.02);
    float leaves = dir.y > 1e-4 ? eyeDrop / dir.y : 1e5; // where the look comes out of the water
    float path = min(dist, leaves);
    vec3 sun = -refract(-uWaterSun, vec3(0.0, 1.0, 0.0), 0.75);
    vec2 slant = sun.xz / max(sun.y, 0.3);
    float day = smoothstep(0.0, 0.12, uWaterSun.y);
    vec3 TAKES = waterTakes(uSilt), DOWN = waterTakesDown(uSilt);

    // --- Light on what stands in the water ---
    if (dist < leaves - 0.02) {
      vec3 P = uEye.xyz + dir * dist;
      float drop = max(uEye.w - P.y, 0.0);
      float shade = 1.0 - smoothstep(0.05, 0.5, dot(c, vec3(1.0)) / (dot(uWaterKey, vec3(1.0)) * 0.318 + dot(uWaterSky, vec3(1.0)) + 1e-4));
      web = webShare(c, uWaterKey, uWaterSky, uWaterSun, drop, uCloudy) * (1.0 - smoothstep(9.0, 26.0, dist));
      c *= webOn(c, uWaterKey, uWaterSky, P.xz, uWaterSun, drop, max(uCloudy, smoothstep(6.0, 25.0, dist)), uCloudy);
      c *= exp(-DOWN * drop) * (1.0 + 0.8 * shade * day); // the water scatters light into the shade
    }

    // --- The water in between ---
    vec3 body = (uWaterKey * max(uWaterSun.y, 0.0) / 3.14159 + uWaterSky) * waterBody(uSilt);
    vec3 fades = max(TAKES - DOWN * dir.y, vec3(0.02));
    float ahead = dot(dir, sun);
    vec3 haze = body * exp(-DOWN * eyeDrop) * TAKES * (1.0 - exp(-fades * path)) / fades * (0.75 + 0.9 * pow(max(ahead, 0.0), 3.0));
    c = c * exp(-TAKES * path) + haze;

    // --- Shafts ---
    float reach = min(path, 16.0), far = 0.0;
    vec3 shafts = vec3(0.0);
    for (int i = 0; i < 7; i++) {
      float s = (float(i) + grain) / 7.0 * reach;
      vec3 Q = uEye.xyz + dir * s;
      float drop = max(uEye.w - Q.y, 0.0);
      float g = gathered(Q.xz + slant * drop, 3.0, 1.0);
      shafts += (smoothstep(1.0, 2.6, g)) * exp(-TAKES * s - DOWN * drop);
    }
    c += (1.0 - uCloudy) * shafts / 7.0 * reach * uWaterKey * day * waterBody(uSilt) * 0.24 * (0.35 + 1.6 * pow(max(ahead, 0.0), 4.0));
    return vec4(c, web);
  }
`;
