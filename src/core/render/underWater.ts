import { RIPPLE_TILE, SWELL_TILE } from './waterWaves';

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
  const vec3 TAKES = vec3(0.330, 0.105, 0.112); // share lost per metre
  const vec3 TAKES_DOWN = vec3(0.26, 0.075, 0.085);

  /** How the waves gather (above 1) or spread (below 1) the light fall metres under them. */
  float gathered(vec2 xz, float fall, float blur) {
    float h = min(fall, 5.0) * 0.25; // how far a slope of 1 throws the light aside
    vec2 a = xz / ${RIPPLE_TILE.toFixed(1)}, b = xz / ${SWELL_TILE.toFixed(1)};
    float da = 0.012 + 0.02 * blur, db = 0.008 + 0.01 * blur, lod = 0.5 + 2.5 * blur;
    vec2 a0 = textureLod(uWaves, a, lod).xy, ax = textureLod(uWaves, a + vec2(da, 0.0), lod).xy, az = textureLod(uWaves, a + vec2(0.0, da), lod).xy;
    vec2 b0 = textureLod(uWaves, b, lod).zw, bx = textureLod(uWaves, b + vec2(db, 0.0), lod).zw, bz = textureLod(uWaves, b + vec2(0.0, db), lod).zw;
    float ka = h / (da * ${RIPPLE_TILE.toFixed(1)}), kb = h / (db * ${SWELL_TILE.toFixed(1)});
    vec2 X = vec2(1.0, 0.0) + (ax - a0) * ka + (bx - b0) * kb, Z = vec2(0.0, 1.0) + (az - a0) * ka + (bz - b0) * kb;
    return min(1.0 / max(abs(X.x * Z.y - X.y * Z.x), 0.16), 5.0);
  }

  /** v: the thing seen, from the eye, in the view's directions. */
  vec3 underWater(vec3 c, vec3 v, float grain) {
    float dist = length(v);
    vec3 dir = (uTurn * vec4(v / max(dist, 1e-4), 0.0)).xyz;
    float eyeDrop = max(uEye.w - uEye.y, 0.02);
    float leaves = dir.y > 1e-4 ? eyeDrop / dir.y : 1e5; // where the look comes out of the water
    float path = min(dist, leaves);
    vec3 sun = -refract(-uWaterSun, vec3(0.0, 1.0, 0.0), 0.75);
    vec2 slant = sun.xz / max(sun.y, 0.3);
    float day = smoothstep(0.0, 0.12, uWaterSun.y);

    // --- Light on what stands in the water ---
    if (dist < leaves - 0.02) {
      vec3 P = uEye.xyz + dir * dist;
      float drop = max(uEye.w - P.y, 0.0);
      float web = gathered(P.xz + slant * drop, drop, smoothstep(6.0, 25.0, dist));
      float key = dot(uWaterKey, vec3(0.3333)) * max(uWaterSun.y, 0.0) / 3.14159, share = key / (key + dot(uWaterSky, vec3(0.3333)) + 1e-5);
      // Where a thing lies in shade there is no web either: told by how bright it is.
      c *= mix(1.0, web, share * day * smoothstep(0.1, 0.7, drop) * 0.8);
      c *= exp(-TAKES_DOWN * drop);
    }

    // --- The water in between ---
    vec3 body = (uWaterKey * max(uWaterSun.y, 0.0) / 3.14159 + uWaterSky) * vec3(0.018, 0.078, 0.082);
    vec3 fades = max(TAKES - TAKES_DOWN * dir.y, vec3(0.02));
    float ahead = dot(dir, sun);
    vec3 haze = body * exp(-TAKES_DOWN * eyeDrop) * TAKES * (1.0 - exp(-fades * path)) / fades * (0.75 + 0.9 * pow(max(ahead, 0.0), 3.0));
    c = c * exp(-TAKES * path) + haze;

    // --- Shafts ---
    float reach = min(path, 16.0), far = 0.0;
    vec3 shafts = vec3(0.0);
    for (int i = 0; i < 7; i++) {
      float s = (float(i) + grain) / 7.0 * reach;
      vec3 Q = uEye.xyz + dir * s;
      float drop = max(uEye.w - Q.y, 0.0);
      float g = gathered(Q.xz + slant * drop, 3.0, 1.0);
      shafts += (smoothstep(1.0, 2.6, g)) * exp(-TAKES * s - TAKES_DOWN * drop);
    }
    c += shafts / 7.0 * reach * uWaterKey * day * vec3(0.010, 0.017, 0.016) * (0.35 + 1.6 * pow(max(ahead, 0.0), 4.0));
    return c;
  }
`;
