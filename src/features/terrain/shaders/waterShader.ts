import { AIR_GLSL } from '@core/render/airAndSun';
import { SKY_LOOKUP_GLSL } from '@core/render/skyRenderer';
import { RIPPLE_TILE, RIPPLE_VARIANCE, SWELL_TILE, SWELL_VARIANCE } from '@core/render/waterWaves';
import { MAX_WATER_RIPPLES } from '@core/graphics/waterRipples';
import { FLOW_GRID, FLOW_STEP } from '../logic/waterFlow';
import { GROUND_ATLAS_GLSL } from '../logic/groundAtlas';
import { WATER_LEVEL } from '@/constants';

/**
 * Water, the same from your feet to the horizon.
 *
 * What you see is split by angle: a mirror of the sky and the banks (traced in
 * the picture itself, else read from the sky), and the light coming up from
 * below: the bed as it really looks, bent by the waves and losing red first,
 * plus the water's own colour. Sun glitter follows from the waves' slopes, and
 * waves too small to draw make the far water rougher instead of flatter.
 *
 * Defines: FAR_WATER for tiles beyond the loaded chunks (no bed map, current,
 * foam or touch rings; gives way to loaded ground).
 */
export const WATER_VERTEX = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec2 vLocal;
  void main() {
    vLocal = position.xz;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldPos = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export const WATER_FRAGMENT = /* glsl */ `
  precision highp float;
  precision highp sampler3D;
  uniform float uTime;
  uniform float uRain;
  uniform float uOvercast;
  uniform vec3 uKeyLight;      // light of the sun (or moon) on a surface facing it
  uniform vec3 uSkyTop;
  uniform sampler3D uNoiseTexture;
  uniform sampler2D uWaves;
  uniform sampler2D uBehind;
  uniform highp sampler2D uBehindDepth;
  uniform float uHasBehind;
  uniform vec2 uNearFar;
  uniform mat4 uViewProjection;
  uniform int uDebugMode;
  varying vec3 vWorldPos;
  varying vec2 vLocal;
  ${AIR_GLSL}
  ${SKY_LOOKUP_GLSL}
  const float PI = 3.14159265;

  #ifdef FAR_WATER
    ${GROUND_ATLAS_GLSL}
  #else
    uniform sampler2D uSeabed;
    uniform float uHasSeabed;
    uniform float uChunkSize;
    uniform vec4 uRipples[${MAX_WATER_RIPPLES}];
    uniform sampler2D uFlow; // rg river direction, b strength
    uniform float uHasFlow;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    // Rain rings: each cell gets a drop at its own time; the ring runs out and fades.
    vec2 rainSlope(vec2 p, float t) {
      vec2 g = vec2(0.0);
      for (int l = 0; l < 3; l++) {
        vec2 q = p * (1.7 + float(l) * 1.1) + float(l) * 7.31;
        vec2 cell = floor(q), f = fract(q) - 0.5;
        float h = hash12(cell + float(l) * 13.1);
        float life = t * 1.1 + h, phase = fract(life);
        vec2 off = (vec2(hash12(cell + 3.7 + floor(life)), hash12(cell + 9.2 + floor(life))) - 0.5) * 0.5;
        vec2 d = f - off;
        float r = length(d), w = r - phase * 0.42;
        g += d / max(r, 1e-4) * sin(w * 46.0) * exp(-w * w * 300.0) * (1.0 - phase) * (1.0 - phase);
      }
      return g * 0.4;
    }
    // Rings from things touching the water: x, z, start time, strength.
    vec2 touchSlope(vec2 p, float t) {
      vec2 g = vec2(0.0);
      for (int i = 0; i < ${MAX_WATER_RIPPLES}; i++) {
        vec4 s = uRipples[i];
        float age = t - s.z;
        if (age > 0.0 && age < 4.0) {
          vec2 d = p - s.xy;
          float r = length(d), w = r - age * 0.9;
          g += d / max(r, 1e-3) * sin(w * 11.0) * exp(-w * w * 4.0) * exp(-age * 0.7) / (1.0 + r * 0.5) * s.w * 1.2;
        }
      }
      float m = length(g);
      return m > 0.35 ? g * (0.35 / m) : g;
    }
    // Ripples stretched along the current and carried by it: two copies half a
    // cycle apart take turns, so the drift never jumps back.
    vec3 currentSlope(vec2 p, vec2 dir, float t) {
      const float PERIOD = 3.2;
      vec2 perp = vec2(-dir.y, dir.x);
      vec2 q = vec2(dot(p, dir), dot(p, perp));
      vec3 acc = vec3(0.0);
      for (int k = 0; k < 2; k++) {
        float ph = fract(t / PERIOD + float(k) * 0.5);
        vec2 qq = q - vec2(0.8 * PERIOD * ph, 0.0) + float(k) * vec2(3.7, 1.9);
        vec4 w = texture(uWaves, qq * vec2(0.45, 1.25) / ${RIPPLE_TILE.toFixed(1)});
        float fleck = smoothstep(0.66, 0.74, texture(uNoiseTexture, vec3(qq.x * 0.9, 0.17 + float(k) * 0.31, qq.y * 1.6)).b);
        acc += vec3(w.xy, fleck) * (1.0 - abs(2.0 * ph - 1.0));
      }
      return vec3(dir * acc.x + perp * acc.y, acc.z);
    }
  #endif

  // Where a point of the view (-1..1, y up) lies on the copied picture.
  vec2 onPicture(vec2 ndc) {
    return vec2(ndc.x, -ndc.y) * 0.5 + 0.5;
  }

  float viewZ(float d) { return uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x)); }

  vec3 skyIn(vec3 d) {
    vec4 cl = skyClouds(d);
    return skyClear(d) * cl.a + cl.rgb;
  }

  // The banks and trees as they stand in the picture. a: how sure.
  float wentFar = 0.0; // how far the mirrored thing is from the surface
  vec4 mirrored(vec3 from, vec3 r, float grain) {
    vec4 found = vec4(0.0);
    float t = 0.0, len = 0.35, last = 0.0;
    for (int i = 0; i < 22; i++) {
      last = t;
      t += len * (i == 0 ? 0.5 + grain : 1.0);
      len *= 1.27;
      vec4 c = uViewProjection * vec4(from + r * t, 1.0);
      if (c.w < 0.1) break;
      vec2 uv = onPicture(c.xy / c.w);
      if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) break;
      float behind = c.w - viewZ(textureLod(uBehindDepth, uv, 0.0).r);
      if (behind > 0.0) {
        float lo = last, hi = t;
        for (int j = 0; j < 5; j++) {
          float mid = 0.5 * (lo + hi);
          c = uViewProjection * vec4(from + r * mid, 1.0);
          uv = onPicture(c.xy / c.w);
          if (c.w > viewZ(textureLod(uBehindDepth, uv, 0.0).r)) hi = mid; else lo = mid;
        }
        // Passing far behind something near is not a hit.
        if (c.w - viewZ(textureLod(uBehindDepth, uv, 0.0).r) > 0.4 + hi * 0.08) continue;
        vec2 edge = smoothstep(vec2(0.0), vec2(0.07), uv) * smoothstep(vec2(0.0), vec2(0.07), 1.0 - uv);
        found = vec4(textureLod(uBehind, uv, 0.0).rgb, edge.x * edge.y);
        wentFar = hi;
        break;
      }
    }
    return found;
  }

  void main() {
    vec3 ray = vWorldPos - cameraPosition;
    float dist = length(ray);
    vec3 V = -ray / max(dist, 1e-4);
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

    #ifdef FAR_WATER
      vec2 off = abs(vWorldPos.xz - airEye.xz);
      if (max(off.x, off.y) < 124.0 && groundTexel(ivec2(floor(vWorldPos.xz))).x > -900.0) discard;
      float depth = 40.0, water = 40.0, flecks = 0.0, current = 0.0;
    #else
      float depth = 40.0;
      if (uHasSeabed > 0.5) depth = ${WATER_LEVEL.toFixed(2)} - texture2D(uSeabed, (vLocal + 0.5) / uChunkSize).r;
      if (depth <= 0.0) discard; // land, or a roofed cave: no water sheet
      // The edge laps: the thin film draws back and returns.
      float lapNoise = texture(uNoiseTexture, vec3(vWorldPos.xz * 0.045, uTime * 0.012)).r;
      float lap = 0.5 + 0.5 * sin(uTime * 0.85 + lapNoise * 13.0);
      float water = depth - lap * 0.085;
      if (water <= 0.0) discard;
      float flecks = 0.0, current = 0.0;
    #endif
    if (uDebugMode == 1) { gl_FragColor = vec4(vec3(clamp(depth / 8.0, 0.0, 1.0)), 1.0); return; }

    // --- The surface ---
    vec2 xz = vWorldPos.xz;
    // Sheltered and shallow water is calmer; gusts roughen it in patches.
    float open = smoothstep(0.1, 5.0, depth);
    float gust = texture(uNoiseTexture, vec3(xz * 0.009 + uTime * 0.012, uTime * 0.004).xzy).g;
    float wind = mix(0.30, 1.0, open) * mix(0.65, 1.3, smoothstep(0.3, 0.75, gust)) * (1.0 + 0.5 * uOvercast);
    const mat2 TURN = mat2(0.788, 0.616, -0.616, 0.788);
    vec2 uv1 = xz / ${RIPPLE_TILE.toFixed(1)}, uv2 = TURN * xz / ${(RIPPLE_TILE * 2.37).toFixed(2)}, uv3 = xz / ${SWELL_TILE.toFixed(1)};
    vec2 s1 = texture(uWaves, uv1).xy, s2 = texture(uWaves, uv2).xy * TURN, s3 = texture(uWaves, uv3).zw;
    vec2 slope = (s1 * 0.8 + s2 * 0.75) * wind + s3 * wind * open;
    // Waves too small to see from here become roughness.
    float px = length(fwidth(xz));
    float lost = smoothstep(0.05, 1.6, px), lostSwell = smoothstep(1.0, 14.0, px);
    float rough = wind * wind * (${RIPPLE_VARIANCE.toFixed(4)} * 1.2 * lost + ${SWELL_VARIANCE.toFixed(4)} * lostSwell * open) + 0.00045;

    #ifndef FAR_WATER
      float near = 1.0 - smoothstep(14.0, 40.0, dist);
      if (uRain > 0.01) slope += rainSlope(xz, uTime) * uRain * near;
      rough += uRain * 0.006;
      if (uHasFlow > 0.5) {
        vec3 fl = texture2D(uFlow, (vLocal / ${FLOW_STEP.toFixed(1)} + 0.5) / ${FLOW_GRID.toFixed(1)}).rgb;
        vec2 fdir = fl.rg * 2.0 - 1.0;
        float flen = length(fdir);
        current = fl.b * smoothstep(0.2, 0.6, flen) * (1.0 - smoothstep(3.5, 6.0, depth));
        if (current > 0.01) {
          vec3 cs = currentSlope(xz, fdir / flen, uTime);
          slope = mix(slope, slope * 0.45 + cs.xy * 1.1, current);
          flecks = cs.z * current * near;
        }
      }
      slope += touchSlope(xz, uTime);
      slope *= smoothstep(0.0, 0.5, water) * 0.75 + 0.25;
    #endif
    if (uDebugMode == 4) { gl_FragColor = vec4(vec3(slope * 2.0 + 0.5, current), 1.0); return; }
    vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));

    vec3 sun = airSun.xyz;
    float daylight = airSun.w;
    vec3 skyLight = uSkyTop * 1.25 * daylight;                       // radiance of an average piece of sky
    vec3 keyDown = uKeyLight * max(sun.y, 0.0) * daylight;           // sunlight per square metre
    vec3 lit = keyDown / PI + skyLight;                              // what a white, flat thing would send back

    // --- What lies below: bent by the surface ---
    vec2 screen = gl_FragCoord.xy / vec2(textureSize(uBehind, 0));
    float zHere = 1.0 / gl_FragCoord.w;
    bool under = cameraPosition.y < vWorldPos.y;
    if (under) {
      // From below: the world above squeezed into a bright window, a mirror of the deep outside it.
      vec3 down = -N;
      float c = max(dot(V, down), 0.0);
      float s2t = 1.77 * (1.0 - c * c);
      float open2 = 1.0 - smoothstep(0.86, 1.0, s2t);
      vec3 deep = lit * vec3(0.018, 0.078, 0.082) * exp(-vec3(0.26, 0.075, 0.085) * min(depth, 6.0) * 0.5);
      vec3 R = reflect(-V, down);
      vec4 bed = uHasBehind > 0.5 ? mirrored(vWorldPos - vec3(0.0, 0.03, 0.0), R, grain) : vec4(0.0);
      deep = mix(deep, mix(deep, bed.rgb, exp(-vec3(0.330, 0.105, 0.112) * wentFar) * exp(-vec3(0.26, 0.075, 0.085) * min(depth, 6.0))), bed.a);
      vec3 above = uHasBehind > 0.5 ? textureLod(uBehind, clamp(screen + slope * 0.12, 0.002, 0.998), 0.0).rgb : skyIn(vec3(0.0, 1.0, 0.0));
      gl_FragColor = vec4(mix(deep, above * vec3(0.72, 0.92, 0.95), open2 * 0.95), 1.0);
      return;
    }
    vec3 behind = vec3(0.0);
    float path = water / max(V.y, 0.12), drop = water;
    if (uHasBehind > 0.5) {
      float zBed = viewZ(textureLod(uBehindDepth, screen, 0.0).r);
      float thick = max(zBed - zHere, 0.0);
      vec2 bend = (viewMatrix * vec4(N.x, 0.0, N.z, 0.0)).xy * min(thick, 2.5) * 0.42 / max(zHere, 1.0);
      bend.y = -bend.y;
      vec2 uv = clamp(screen + bend, 0.002, 0.998);
      float zBent = viewZ(textureLod(uBehindDepth, uv, 0.0).r);
      if (zBent < zHere) { uv = screen; zBent = zBed; } // something in front of the water: not seen through it
      behind = textureLod(uBehind, uv, 0.0).rgb;
      path = max(zBent - zHere, 0.0) * dist / zHere;
      drop = path * V.y;
      #ifdef FAR_WATER
        water = drop;
        if (zBed < zHere) discard;
      #endif
    }
    // Clear sea water takes red first; rivers carry a little silt.
    vec3 absorb = mix(vec3(0.30, 0.098, 0.088), vec3(0.34, 0.20, 0.30), current);
    vec3 T = exp(-absorb * (path + drop * 0.8));
    vec3 body = lit * mix(vec3(0.0080, 0.024, 0.034), vec3(0.020, 0.030, 0.022), current);
    vec3 below = behind * T + body * (1.0 - T);

    // --- What it mirrors ---
    float cosV = max(dot(V, N), 0.0);
    float sigma = sqrt(rough);
    float F = 0.02 + 0.98 * pow(1.0 - cosV, 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * pow(sigma, 1.5));
    vec3 R = reflect(-V, N);
    // Rough water far away mirrors, on average, a higher piece of sky.
    R.y = abs(R.y) + sigma * 0.55;
    R = normalize(R);
    vec3 mirror = skyIn(R) * daylight;
    vec4 bank = uHasBehind > 0.5 ? mirrored(vWorldPos + vec3(0.0, 0.03, 0.0), R, grain) : vec4(0.0);
    mirror = mix(mirror, bank.rgb, bank.a);

    // --- Sun on the waves ---
    vec3 H = normalize(V + sun);
    float hn = max(dot(H, N), 1e-3);
    float hn2 = hn * hn;
    float spread = rough + 0.0006;
    float D = exp((hn2 - 1.0) / (hn2 * 2.0 * spread)) / (2.0 * PI * spread * hn2 * hn2);
    float Fh = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
    vec3 glitter = uKeyLight * daylight * min(D * Fh / (4.0 * max(cosV, 0.12)), 60.0) * smoothstep(-0.01, 0.04, sun.y) * (1.0 - bank.a);

    float film = smoothstep(0.0, 0.05, water); // a film a few millimetres thin hardly mirrors
    vec3 col = mix(below, mirror, F * film) + glitter * film;

    #ifndef FAR_WATER
      // --- Foam: a lacy line at the lapping edge, one more where the last wave was ---
      vec3 fp = vec3(xz * 1.9, uTime * 0.05);
      float lace = texture(uNoiseTexture, fp * vec3(0.5, 0.5, 1.0)).r * 0.6 + texture(uNoiseTexture, fp * vec3(1.7, 1.7, 1.0) + 0.3).g * 0.4;
      float edge = (1.0 - smoothstep(0.008, 0.055, water)) * 0.75;
      float trail = smoothstep(0.03, 0.10, water) * (1.0 - smoothstep(0.10, 0.30, water)) * (0.4 + 0.6 * lap);
      float foam = max(edge * smoothstep(0.42, 0.62, lace), trail * smoothstep(0.55, 0.72, lace) * 0.7) * mix(0.55, 1.0, open + 0.4);
      foam = max(foam, flecks * smoothstep(0.45, 0.7, lace) * 0.5);
      col = mix(col, lit * 0.78, clamp(foam, 0.0, 0.9));
    #endif

    col = applyAir(col, ray, 1.0);
    // Without a copy of the scene the bed shows by plain blending.
    float alpha = uHasBehind > 0.5 ? 1.0 : clamp(1.0 - (1.0 - F) * T.g, 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
  }
`;
