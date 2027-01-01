import { AIR_GLSL } from '@core/render/airAndSun';
import { SKY_LOOKUP_GLSL } from '@core/render/skyRenderer';
import { RIPPLE_TILE, RIPPLE_VARIANCE, SWELL_TILE, SWELL_VARIANCE } from '@core/render/waterWaves';
import { GATHERED_GLSL, WATER_BODY_GLSL } from '@core/render/underWater';
import { MAX_WATER_RIPPLES } from '@core/graphics/waterRipples';
import { FLOW_GRID, FLOW_STEP } from '../logic/waterFlow';
import { GROUND_ATLAS_GLSL } from '../logic/groundAtlas';
import { STANDS_GLSL } from '../logic/standing';
import { WATER_LEVEL } from '@/constants';
import { BEACH_MAP_GLSL } from '../logic/beachMap';
import { SWASH_GLSL } from './swash';
import { LIVE_GLSL } from '@features/water/liveWater';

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
 * foam or touch rings; gives way to loaded ground). BROOK for the strips that run down the hills (Brooks.tsx): they
 * lie on the ground as it is, and their waves run along them.
 */
export const WATER_VERTEX = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec2 vLocal;
  #ifdef BROOK
    ${GROUND_ATLAS_GLSL}
    attribute vec4 aBrook;  // across (-1..1), metres along, half its width, how steeply it falls
    attribute vec3 aFlow;   // the way it runs; how still it stands
    attribute vec3 aFall;   // on a shelf of rock the height of the water there (else -999); metres since the last fall, and how far it fell
    varying vec4 vBrook;    // metres across, along, depth, steepness
    varying vec4 vRun;      // the way it runs, the ground's slope
    varying float vCalm;
    varying vec2 vFall;
  #endif
  void main() {
    vLocal = position.xz;
    vec4 world = modelMatrix * vec4(position, 1.0);
    #ifdef BROOK
      vec3 up; float land;
      vec4 g = groundAt(world.xz, vec2(0.0), up, land);
      float side = aBrook.x * aBrook.x;
      float full = (0.07 + 0.05 * aBrook.z) * (1.0 + 0.8 * aFlow.z), film = full * (1.0 - side) - 0.02 * side; // depthAt in brookBed.ts
      // Level from bank to bank where the ground allows it, or a film over the ground where that falls away to a side.
      vec3 up2; float land2;
      vec4 mid = groundAt(world.xz - vec2(-aFlow.y, aFlow.x) * aBrook.x * (aBrook.z + 0.12), vec2(0.0), up2, land2);
      float deep = min(mid.x + full - g.x, film + 0.10 * (1.0 - side));
      // Off the map of the ground there is none of it: it ends in the haze there.
      world.y = g.w > 0.5 && mid.w > 0.5 ? g.x + deep : -999.0;
      vBrook = vec4(aBrook.x * (aBrook.z + 0.12), aBrook.y, max(deep, 0.0), aBrook.w);
      vRun = vec4(aFlow.xy, mix(up2.xz / max(up2.y, 0.2), up.xz / max(up.y, 0.2), side));
      vCalm = aFlow.z;
      vFall = aFall.yz;
      if (aFall.x > -900.0 && mid.w > 0.5) {
        // Over the rock it lies level, whatever the ground does beneath (ledges.ts).
        world.y = aFall.x - 0.012 * side;
        vBrook.z = full; vRun.zw = vec2(0.0);
      }
    #endif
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
  uniform float uEyeWet;       // 1: seen by an eye in the water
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
  #ifdef BROOK
    const float GLINT = 7.0; // broken small by its many ripples
  #else
    const float GLINT = 60.0;
  #endif

  // The waves without the squares of their map (a cubic read in four taps).
  vec4 smoothWaves(vec2 uv) {
    vec2 n = vec2(textureSize(uWaves, 0)), q = uv * n - 0.5, i = floor(q), f = q - i;
    vec2 f2 = f * f, f3 = f2 * f;
    vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, w3 = f3 / 6.0, w2 = 1.0 - w0 - w1 - w3;
    vec2 g0 = w0 + w1, g1 = w2 + w3, a = (i - 0.5 + w1 / g0) / n, b = (i + 1.5 + w3 / g1) / n;
    return (textureLod(uWaves, a, 0.0) * g0.x + textureLod(uWaves, vec2(b.x, a.y), 0.0) * g1.x) * g0.y
         + (textureLod(uWaves, vec2(a.x, b.y), 0.0) * g0.x + textureLod(uWaves, b, 0.0) * g1.x) * g1.y;
  }

  ${GROUND_ATLAS_GLSL}
  #ifdef BROOK
    varying vec4 vBrook;
    varying vec4 vRun;
    varying float vCalm;
    varying vec2 vFall;
    uniform sampler2D uStones; // a row for each metre: along in it, across, half length, how much it reaches the surface
    // The stones of its bed (brookBed.ts). x: how far aside the water goes round them, yz: slope of what it heaps up
    // before them and trails behind, w: broken water.
    vec4 roundStones(vec2 p, float quick) {
      vec4 all = vec4(0.0);
      int row = int(floor(p.x)), rows = textureSize(uStones, 0).y;
      for (int i = -2; i < 2; i++) {
        int at = row + i;
        if (at >= 0 && at < rows) {
          for (int k = 0; k < 3; k++) {
            vec4 s = texelFetch(uStones, ivec2(k, at), 0);
            if (s.w > 0.01) {
              vec2 d = p - vec2(float(at) + s.x, s.y);
              float R = s.z, side = d.y / R;
              all.x -= d.y * min(R * R / max(dot(d, d), 1e-4), 1.0) * s.w;
              vec2 e = (d + vec2(R * 1.15, 0.0)) / (R * vec2(0.45, 1.0));
              all.yz -= e * exp(-dot(e, e)) * s.w * (0.25 + 0.75 * quick);
              if (d.x > -R * 0.4) {
                float far = max(d.x, 0.0) / R, arm = abs(side) - 0.95 - far * 0.30, fade = exp(-far * 0.22) * s.w;
                float line = exp(-arm * arm * 14.0) * fade;
                all.z += sign(side) * line * sin(arm * 9.0) * (0.3 + 0.7 * quick);
                all.w += (exp(-side * side * 1.6) * exp(-far * 0.75) * smoothstep(-0.4, 0.5, d.x / R) + line * 0.35) * s.w;
              }
            }
          }
        }
      }
      return all;
    }
    // Little waves carried down it, faster and rougher where it falls; z: broken water.
    vec3 brookSlope(float t, float dist) {
      vec2 dir = normalize(vRun.xy), perp = vec2(-dir.y, dir.x);
      float steep = smoothstep(0.10, 0.55, vBrook.w), quick = 1.0 - vCalm, speed = mix(0.55, 1.5, steep) * (1.0 - 0.72 * vCalm); // speedAt in brookBed.ts
      vec2 p = vec2(vBrook.y, vBrook.x); // measured from its own middle: from the world's, every bend shears them into grooves
      vec4 stones = dist < 45.0 ? roundStones(p, quick) : vec4(0.0);
      p.y += stones.x; // along the way the water takes
      vec3 acc = vec3(0.0);
      for (int k = 0; k < 2; k++) {
        const float PERIOD = 2.1;
        float ph = fract(t / PERIOD + float(k) * 0.5);
        vec2 q = p - vec2(speed * PERIOD * ph, 0.0) + float(k) * vec2(5.3, 2.7);
        vec4 s = texture(uWaves, q * vec2(1.3, 2.3) / ${RIPPLE_TILE.toFixed(1)});
        vec4 s2 = texture(uWaves, (q * vec2(3.1, 4.4) + 1.7) / ${RIPPLE_TILE.toFixed(1)});
        // The finest close by: they break the sun into sparks.
        vec4 s3 = dist < 22.0 ? texture(uWaves, (q * vec2(8.3, 11.7) + 3.1) / ${RIPPLE_TILE.toFixed(1)}) : vec4(0.0);
        s2 += s3 * 1.3 * (1.0 - smoothstep(10.0, 22.0, dist));
        float w = 1.0 - abs(2.0 * ph - 1.0);
        float froth = textureLod(uNoiseTexture, vec3(q.x * mix(0.9, 0.5, steep), 0.23 + float(k) * 0.37, q.y * mix(1.7, 3.4, steep)), 0.0).b;
        acc += vec3(dir * (s.x * 0.8 + s2.x * 0.8) + perp * (s.y * 0.8 + s2.y * 0.8), froth) * w;
      }
      // Standing waves over the stones under it: they stay where they are while the water goes through them.
      vec2 b = vec2(p.x * 4.6, p.y * 3.4);
      float hump = surfNoise(b);
      vec2 lie = vec2(surfNoise(b + vec2(0.3, 0.0)) - hump, surfNoise(b + vec2(0.0, 0.3)) - hump);
      vec2 slope = acc.xy * mix(1.0, 1.9, steep) + (dir * lie.x + perp * lie.y) * mix(0.55, 1.0, steep);
      slope = slope * mix(0.38, 1.35, quick) + (dir * stones.y + perp * stones.z) * mix(0.35, 0.75, steep);
      float churn = clamp(stones.w * quick, 0.0, 1.0) * mix(0.22, 0.40, steep);
      float white = smoothstep(mix(0.84, 0.50, steep), mix(0.98, 0.70, steep), acc.z + hump * 0.12 * steep + churn) * (0.25 + 0.75 * steep) * quick;
      return vec3(slope * (1.0 - smoothstep(10.0, 60.0, dist) * 0.7), white);
    }
  #endif
  ${BEACH_MAP_GLSL}
  #ifndef FAR_WATER
    uniform sampler2D uSeabed;
    uniform float uHasSeabed;
    uniform float uChunkSize;
    uniform vec4 uRipples[${MAX_WATER_RIPPLES}];
    uniform sampler2D uFlow; // rg river direction, b strength
    uniform float uHasFlow;
    ${SWASH_GLSL}
    ${LIVE_GLSL}
    float bedDepth(vec2 local) { return ${WATER_LEVEL.toFixed(2)} - texture2D(uSeabed, (local + 0.5) / uChunkSize).r; }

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
        if (s.w > 0.0 && age > 0.0 && age < 4.0) {
          vec2 d = p - s.xy;
          float r = length(d), w = r - age * 0.9;
          g += d / max(r, 1e-3) * sin(w * 11.0) * exp(-w * w * 4.0) * exp(-age * 0.7) / (1.0 + r * 0.5) * s.w * 1.2;
        }
      }
      // Held back softly: cut off at a steepness, a whole patch leant the same way and threw the sun back as one white blotch.
      return g / sqrt(1.0 + dot(g, g) * 5.0);
    }
    // Where a fish came up (a strength below 0): clean rings widening, and the water within them slick. That is what
    // one sees of it from the bank; its waves alone are lost among the river's own. xy: slope, z: how slick.
    vec3 risenAt(vec2 p, float t) {
      vec3 g = vec3(0.0);
      for (int i = 0; i < ${MAX_WATER_RIPPLES}; i++) {
        vec4 s = uRipples[i];
        float age = t - s.z;
        if (s.w < 0.0 && age > 0.0 && age < 5.0) {
          vec2 d = p - s.xy;
          float r = length(d), front = 0.12 + 0.46 * age, back = front - r, fade = 1.0 - smoothstep(1.6, 5.0, age);
          if (back > -0.12) {
            float crests = sin(back * 26.0) * smoothstep(-0.12, 0.03, back) * exp(-max(back, 0.0) * 2.4);
            g.xy += d / max(r, 0.05) * crests * 0.34 * fade * -s.w;
            g.z = max(g.z, smoothstep(-0.06, 0.12, back) * fade);
          }
        }
      }
      return g;
    }
    // Ripples stretched along the current and carried by it: two copies half a
    // cycle apart take turns, so the drift never jumps back. Each point of the
    // current's map draws its own patch, measured from itself (measured from the
    // middle of the world, the least turn of the current shears them to bits),
    // and the patches melt into each other.
    vec3 currentSlope(vec2 local, float t, bool close) {
      const float PERIOD = 3.2;
      vec2 g = local / ${FLOW_STEP.toFixed(1)}, base = floor(g), f = g - base;
      f = f * f * (3.0 - 2.0 * f);
      vec3 acc = vec3(0.0);
      float square = 0.0;
      for (int c = 0; c < 4; c++) {
        vec2 corner = vec2(float(c % 2), float(c / 2)), share = mix(1.0 - f, f, corner);
        float w = share.x * share.y;
        vec2 dir = texelFetch(uFlow, ivec2(clamp(base + corner, vec2(0.0), vec2(${(FLOW_GRID - 1).toFixed(1)}))), 0).rg * 2.0 - 1.0;
        dir /= max(length(dir), 1e-3);
        vec2 world = floor(vWorldPos.xz - local + 0.5) / ${FLOW_STEP.toFixed(1)} + base + corner; // the same patch on both sides of a chunk's edge
        vec2 own = fract(sin(vec2(dot(world, vec2(12.9898, 78.233)), dot(world, vec2(39.346, 11.135)))) * 437.585) * 6.0;
        vec2 p = local - (base + corner) * ${FLOW_STEP.toFixed(1)}, perp = vec2(-dir.y, dir.x);
        vec2 q = vec2(dot(p, dir), dot(p, perp)) + own;
        for (int k = 0; k < 2; k++) {
          float ph = fract(t / PERIOD + float(k) * 0.5);
          vec2 qq = q - vec2(0.8 * PERIOD * ph, 0.0) + float(k) * vec2(3.7, 1.9);
          vec2 at = qq * vec2(0.45, 1.25) / ${RIPPLE_TILE.toFixed(1)};
          vec4 s = textureGrad(uWaves, at, dFdx(local) * 0.13, dFdy(local) * 0.13);
          if (close) s = smoothWaves(at);
          float fleck = smoothstep(0.66, 0.74, textureLod(uNoiseTexture, vec3(qq.x * 0.9, 0.17 + float(k) * 0.31, qq.y * 1.6), 0.0).b);
          acc += vec3(dir * s.x + perp * s.y, fleck) * (1.0 - abs(2.0 * ph - 1.0)) * w;
        }
        square += w * w;
      }
      return vec3(acc.xy / sqrt(square), acc.z); // mixed patches would be calmer than one
    }
  #endif

  ${GATHERED_GLSL}
  ${WATER_BODY_GLSL}
  ${STANDS_GLSL}

  // Where a point of the view (-1..1, y up) lies on the copied picture.
  vec2 onPicture(vec2 ndc) {
    return vec2(ndc.x, -ndc.y) * 0.5 + 0.5;
  }

  float viewZ(float d) { return uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x)); }

  vec3 skyIn(vec3 d) {
    vec4 cl = skyClouds(d);
    return skyClear(d) * cl.a + cl.rgb;
  }

  // Beyond its sides the picture is folded back on itself: a bank carries on much as it was. (Cut off
  // there, the bright sky stood in the water beside the mirrored bank with a hard upright edge.)
  vec2 folded(vec2 uv) { return vec2(1.0 - abs(1.0 - abs(uv.x)), uv.y); }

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
      if (uv.y < 0.0 || uv.y > 1.0 || abs(uv.x - 0.5) > 1.1) break;
      uv = folded(uv);
      float behind = c.w - viewZ(textureLod(uBehindDepth, uv, 0.0).r);
      if (behind > 0.0) {
        float lo = last, hi = t;
        for (int j = 0; j < 5; j++) {
          float mid = 0.5 * (lo + hi);
          c = uViewProjection * vec4(from + r * mid, 1.0);
          uv = folded(onPicture(c.xy / c.w));
          if (c.w > viewZ(textureLod(uBehindDepth, uv, 0.0).r)) hi = mid; else lo = mid;
        }
        // Passing far behind something near is not a hit.
        if (c.w - viewZ(textureLod(uBehindDepth, uv, 0.0).r) > 0.4 + hi * 0.08) continue;
        float beside = abs(onPicture(c.xy / c.w).x - 0.5), sure = 1.0 - smoothstep(0.7, 1.1, beside);
        found = vec4(textureLod(uBehind, uv, 0.0).rgb, sure * smoothstep(0.0, 0.07, uv.y) * smoothstep(0.0, 0.07, 1.0 - uv.y));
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

    // How much the look goes down into it: metres of depth for each metre of the way.
    float facing = V.y;
    #ifdef BROOK
      facing = dot(V, vec3(vRun.z, 1.0, vRun.w));
    #endif
    float openSea = 1.0; // 0: a river, a lake, a brook
    #ifdef FAR_WATER
      vec2 off = abs(vWorldPos.xz - airEye.xz);
      if (standsGrain(gl_FragCoord.xy) < standsHere(vWorldPos.xz)) discard;
      float depth = 40.0, water = 40.0, flecks = 0.0, current = 0.0;
      // (The map of the beaches ends half a kilometre out.)
      openSea = mix(beachAt(vWorldPos.xz).w, 1.0, smoothstep(400.0, 480.0, max(off.x, off.y)));
    #else
      if (standsGrain(gl_FragCoord.xy) >= standsHere(vWorldPos.xz)) discard;
      float depth = 40.0;
      if (uHasSeabed > 0.5) depth = bedDepth(vLocal);
      #ifdef BROOK
        depth = vBrook.z;
        if (dist > 125.0 || vWorldPos.y < -100.0) discard;
        // Looked at from below a fall it has no underside: a film over its bed, and the eye is in the air.
        // (It lies on the slope: uphill it is higher than the eye and still shows its upper side.)
        if (uEyeWet < 0.5 && facing <= 0.0) discard;
      #endif
      // Land, or a roofed cave: no water sheet. The map is coarser than the ground, so the last hand's breadth is left
      // to the ground itself, which hides the sheet where it rises out of it.
      // From below it goes on under the land: at a border the map knows no lower ground next door, and the sky would show through.
      if (depth <= (uEyeWet > 0.5 ? -1.6 : -0.3)) discard;
      // Where waves break the bed is read from the map of all the ground: the chunk's own stops at its edge, and the crest broke off there.
      vec2 toDeep = vec2(0.0);
      float sea = beachAt(vWorldPos.xz).w;
      #ifdef BROOK
        sea = 0.0;
      #endif
      if (sea > 0.0 && depth < 1.8) {
        vec3 bedUp; float bedLand;
        vec4 bed = groundAt(vWorldPos.xz, vec2(0.0), bedUp, bedLand);
        if (bed.w > 0.5) { depth = ${WATER_LEVEL.toFixed(2)} - bed.x; toDeep = bedUp.xz / max(bedUp.y, 0.05); }
      }
      depth = max(depth, 0.0);
      openSea = sea;
      float water = depth;
      float flecks = 0.0, current = 0.0;
      vec2 risen = vec2(0.0);
    #endif
    if (uDebugMode == 1) { gl_FragColor = vec4(vec3(clamp(depth / 8.0, 0.0, 1.0)), 1.0); return; }

    // --- The surface ---
    vec2 xz = vWorldPos.xz;
    bool under = cameraPosition.y < vWorldPos.y;
    #ifdef BROOK
      under = under && uEyeWet > 0.5;
    #endif
    float px = length(fwidth(xz));
    #if !defined(FAR_WATER) && !defined(BROOK)
      // Waves stand up from the sheet: a lip hides what lies behind it.
      if (dist < 13.0 && !under && liveShare(xz) > 0.0) xz = mix(xz, liveMeets(xz, -V), 1.0 - smoothstep(9.0, 13.0, dist));
    #endif
    // Sheltered and shallow water is calmer; gusts roughen it in patches.
    // (The swell of the open sea runs in to where it breaks.)
    float open = smoothstep(0.1, mix(5.0, 2.2, openSea), depth);
    float gust = texture(uNoiseTexture, vec3(xz * 0.009 + uTime * 0.012, uTime * 0.004).xzy).g;
    float wind = mix(mix(0.30, 0.72, openSea), 1.0, open) * mix(0.65, 1.3, smoothstep(0.3, 0.75, gust)) * (1.0 + 0.5 * uOvercast);
    const mat2 TURN = mat2(0.788, 0.616, -0.616, 0.788);
    vec2 uv1 = xz / ${RIPPLE_TILE.toFixed(1)}, uv2 = TURN * xz / ${(RIPPLE_TILE * 2.37).toFixed(2)}, uv3 = xz / ${SWELL_TILE.toFixed(1)};
    vec2 s1 = texture(uWaves, uv1).xy, s2 = texture(uWaves, uv2).xy * TURN, s3 = texture(uWaves, uv3).zw;
    // On open water the wind draws them into long crests, one behind the other: in them the sky lies in streaks.
    const vec2 WINDWARD = vec2(0.924, 0.383), ALONG = vec2(-0.383, 0.924);
    vec2 uvL = vec2(dot(xz, WINDWARD), dot(xz, ALONG) * 0.30 + 0.35 * sin(dot(xz, WINDWARD) * 0.23)) / ${(RIPPLE_TILE * 1.45).toFixed(2)};
    vec2 sL = texture(uWaves, uvL).xy;
    // From below the surface is a lens over your head: its rim would show the squares of the waves' map.
    if (under) { s1 = smoothWaves(uv1).xy; s2 = smoothWaves(uv2).xy * TURN; s3 = smoothWaves(uv3).zw; sL = smoothWaves(uvL).xy; }
    s2 = mix(s2, (WINDWARD * sL.x + ALONG * sL.y * 0.30) * 1.75, openSea);
    vec2 slope = (s1 * 0.8 + s2 * 0.75) * wind + s3 * wind * open;
    // Waves too small to see from here become roughness.
    float lost = smoothstep(0.05, 1.6, px), lostSwell = smoothstep(1.0, 14.0, px);
    float rough = wind * wind * (${RIPPLE_VARIANCE.toFixed(4)} * 1.2 * lost + ${SWELL_VARIANCE.toFixed(4)} * lostSwell * open)
      // Close by, calm water mirrors the sun as small as it is, not as a white pool.
      + mix(0.00002, 0.0003, smoothstep(0.006, 0.05, px));

    float swayed = wind; // how much of the slope is the wind's own waves
    float silt = 0.0;
    vec2 heaved = vec2(0.0); // what of it is left out there: steep short waves close by would tear it to pieces
    vec2 fine = vec2(0.0); // what of the slope is too small to move the picture of the bed about
    #ifndef FAR_WATER
      float near = 1.0 - smoothstep(14.0, 40.0, dist);
      if (uRain > 0.01) slope += rainSlope(xz, uTime) * uRain * near;
      rough += uRain * 0.006;
      if (uHasFlow > 0.5) {
        vec4 fl = texture2D(uFlow, (vLocal / ${FLOW_STEP.toFixed(1)} + 0.5) / ${FLOW_GRID.toFixed(1)});
        vec2 fdir = fl.rg * 2.0 - 1.0;
        float flen = length(fdir);
        silt = fl.a;
        current = fl.b * smoothstep(0.2, 0.6, flen) * (1.0 - smoothstep(3.5, 6.0, depth));
        if (current > 0.01) {
          vec3 cs = currentSlope(vLocal, uTime, under);
          slope = mix(slope, slope * 0.45 + cs.xy * 1.1, current);
          swayed *= 1.0 - 0.55 * current;
          flecks = cs.z * current * near;
        }
      }
      #ifdef BROOK
        vec3 bs = brookSlope(uTime, dist);
        slope = bs.xy; swayed = 0.0; flecks = bs.z * (1.0 - smoothstep(30.0, 90.0, dist)); silt = 0.35; rough += mix(0.0009, 0.0003, vCalm);
        // Down a steep bank it runs in threads, white only here and there: whole and white it was a board laid on the slope.
        float chute = smoothstep(0.32, 0.75, vBrook.w), threads = 0.0;
        if (chute > 0.0) {
          threads = surfNoise(vec2(vBrook.x * 11.0 + 0.6 * surfNoise(vec2(vBrook.y * 1.3, vBrook.x * 2.0)), vBrook.y * 0.9 - uTime * 0.25)) * 0.65 + surfNoise(vec2(vBrook.x * 27.0, vBrook.y * 2.6 - uTime * 2.2)) * 0.35;
          flecks *= mix(1.0, smoothstep(0.50, 0.78, threads) * 0.75, chute);
        }
        // Where a fall comes down it boils white, and the froth drifts off and thins out.
        if (vFall.x < 4.0) {
          float lands = 0.43 * sqrt(max(vFall.y, 0.01)), past = vFall.x - lands, aside = vBrook.x * 1.1;
          float boil = exp(-past * past * 9.0) * (1.0 - smoothstep(0.55, 1.1, abs(aside)));
          float trail = smoothstep(-0.1, 0.25, past) * exp(-max(past, 0.0) * 1.25);
          vec2 q = vec2(vBrook.y - uTime * 0.55, vBrook.x);
          float rags = textureLod(uNoiseTexture, vec3(q.x * 0.85, 0.61, q.y * 1.3), 0.0).b, seethe = textureLod(uNoiseTexture, vec3(vBrook.y * 1.6, uTime * 0.9, vBrook.x * 1.6), 0.0).r - 0.5;
          float might = smoothstep(0.15, 0.7, vFall.y);
          flecks = max(flecks, clamp(boil * (1.15 + seethe) * mix(0.7, 1.15, might), 0.0, 1.0));
          flecks = max(flecks, trail * smoothstep(0.42, 0.68, rags + 0.22 * trail) * mix(0.6, 1.0, might));
          slope += normalize(vRun.xy) * seethe * (boil + 0.4 * trail) * 1.6;
          rough += 0.004 * boil;
        }
      #endif
      // Close by the water is worked out (liveWater.ts); the drawn rings are for further off.
      float alive = liveShare(xz);
      vec4 live = vec4(0.0);
      if (alive > 0.0) { 
        live = liveAt(xz) * alive;
        // A little steeper than it is, or true rings are lost beside the river's own ripples.
        float stirred = length(live.xy);
        live.xy *= 1.3 / sqrt(1.0 + stirred * stirred * 1.6);
        // Waves too small for its map ride on what is stirred (drawn without them it looked like poured glass). They
        // are the wind's own, finer, and strongest where it is steep or has just been churned.
        float broken = min(1.3 * smoothstep(0.012, 0.16, stirred) + min(live.w, 1.0), 1.6) * near * (under ? 0.0 : 1.0);
        // A little of them always: on water without any the sun lay as one white oval.
        if (!under) broken = max(broken, 0.24 * alive);
        if (broken > 0.0) {
          vec2 drift = vec2(uTime * 0.11, -uTime * 0.09);
          vec2 f1 = texture(uWaves, uv1 * 5.3 + drift).xy, f2 = texture(uWaves, uv2 * 23.0 - drift.yx * 2.0).xy * TURN;
          fine = (f1 * 1.1 + f2 * 1.2) * broken;
          slope += fine;
          rough += 0.0012 * broken;
        }
      }
      if (uDebugMode == 5) { gl_FragColor = vec4(live.z * 8.0 + 0.5, live.xy * 1.5 + 0.5, 1.0); return; }
      vec2 touched = live.xy;
      heaved = live.xy * (1.0 - 1.0 / (1.0 + 7.0 * length(live.xy)));
      if (alive < 1.0) touched += touchSlope(xz, uTime) * (1.0 - alive);
      #if !defined(BROOK) && !defined(FAR_WATER)
        if (dist < 45.0) {
          vec3 rise = risenAt(xz, uTime);
          if (rise.z > 0.0) {
            float still = 1.0 - 0.72 * rise.z;
            slope *= still; heaved *= still; fine *= still; swayed *= still;
            slope += rise.xy;
            risen = rise.xy;
          }
        }
      #endif
      slope += touched;
      rough += dot(touched, touched) * mix(0.07, 0.002, alive); // stirred water is finely broken up as well
      #ifdef BROOK
        slope = slope * 0.8 - vRun.zw; // the whole of it leans down the hill
        heaved *= 0.8; fine *= 0.8;
      #else
      float calmed = smoothstep(0.0, 0.5, water) * 0.75 + 0.25;
      slope *= calmed; heaved *= calmed; fine *= calmed; swayed *= calmed; // all alike: they are taken out of the slope again below
      #endif
      // The wave coming in to the beach (what runs up the sand is drawn by the ground: beachGround).
      vec3 breaker = vec3(0.0);
      if (depth < 1.2 && dist < 150.0) {
        breaker = breakerAt(xz, depth, uTime, sea);
        if (abs(breaker.y) > 0.01) {
          slope += toDeep / max(length(toDeep), 0.02) * breaker.y * 0.34;
        }
      }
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
    if (under) {
      // From below: the world above squeezed into a bright window, a mirror of the deep outside it.
      vec3 down = -N;
      float c = max(dot(V, down), 0.0);
      float s2t = 1.77 * (1.0 - c * c);
      float open2 = 1.0 - smoothstep(0.90, 1.0, s2t);
      vec3 sunk = exp(-waterTakesDown(silt) * min(depth, 6.0));
      vec3 R = reflect(-V, down);
      R.y = min(R.y, -0.02);
      vec4 bed = uHasBehind > 0.5 ? mirrored(vWorldPos - vec3(0.0, 0.03, 0.0), normalize(R), grain) : vec4(0.0);
      vec3 deep = lit * waterBody(silt) * mix(vec3(1.25), sunk * 0.55, smoothstep(0.0, 0.8, -R.y));
      deep = mix(deep, mix(deep, bed.rgb * sunk, exp(-waterTakes(silt) * wentFar)), bed.a);
      // Through the window: sky, banks and trees, drawn together from horizon to horizon.
      vec3 up = refract(-V, down, 1.33);
      vec3 above = skyIn(vec3(0.0, 1.0, 0.0)) * daylight;
      if (open2 > 0.0 && dot(up, up) > 0.5) {
        up.y = max(up.y, 0.03);
        up = normalize(up);
        above = skyIn(up) * daylight;
        vec4 bank = uHasBehind > 0.5 ? mirrored(vWorldPos + vec3(0.0, 0.03, 0.0), up, grain) : vec4(0.0);
        above = mix(above, bank.rgb, bank.a);
        above += uKeyLight * daylight * min(60.0 * exp((dot(up, sun) - 1.0) * 2200.0), 40.0);
        float lost2 = pow(1.0 - clamp(up.y, 0.0, 1.0), 4.0); // little light gets in along the water
        above *= 1.0 - 0.8 * lost2;
      }
      gl_FragColor = vec4(mix(deep, above * vec3(0.86, 0.96, 0.96), open2), 1.0);
      return;
    }
    vec3 behind = vec3(0.0);
    float path = water / max(facing, 0.12), drop = water, exact = water;
    if (uHasBehind > 0.5) {
      float zBed = viewZ(textureLod(uBehindDepth, screen, 0.0).r);
      float thick = max(zBed - zHere, 0.0);
      exact = thick * dist / zHere * facing; // straight down to the ground as drawn
      #ifndef FAR_WATER
        exact += live.z; // a crest runs up the bank a little, a hollow bares it
      #endif
      #ifdef BROOK
        // No ruler drew its edge: it ends sooner here and later there.
        if (abs(vBrook.x) > 0.2 && vBrook.z < 0.07 * surfNoise(xz * 1.7) + 0.035 * surfNoise(xz * 6.0) - 0.022 + chute * (0.115 * (1.0 - threads) - 0.012 + 0.05 * abs(vBrook.x))) discard;
      #endif
      // (N leans against the slope: adding fine and heaved takes them out of it.) A slope of 1 throws it aside by a quarter of the depth. (More than that folded the picture over: weed in shreds.)
      // Only the longer waves move it: every ripple told, the picture would be cut to strips. It sways.
      vec2 lean = N.xz + fine * 0.92 + heaved;
      if (dist < 30.0 && thick > 0.05) lean += (s1 * 0.8 + s2 * 0.75 - textureLod(uWaves, uv1, 3.6).xy * 0.8 - mix(textureLod(uWaves, uv2, 3.0).xy * TURN, (WINDWARD * textureLod(uWaves, uvL, 3.4).x) * 1.75, openSea) * 0.75) * swayed * (1.0 - smoothstep(18.0, 30.0, dist));
      vec2 bend = (viewMatrix * vec4(lean.x, 0.0, lean.y, 0.0)).xy * min(thick, 2.5) * 0.25 / max(zHere, 1.0);
      bend.y = -bend.y;
      // Steep waves do not throw the picture about without end, and at its rim there is nothing more to see: it bends less there.
      bend /= 1.0 + length(bend) * 9.0;
      vec2 rim = max(min(screen, 1.0 - screen), 0.0);
      bend *= rim / (rim + abs(bend) + 0.0001);
      vec2 uv = clamp(screen + bend, 0.002, 0.998);
      float zBent = viewZ(textureLod(uBehindDepth, uv, 0.0).r);
      if (zBent < zHere) { uv = screen; zBent = zBed; } // something in front of the water: not seen through it
      behind = textureLod(uBehind, uv, 0.0).rgb;
      path = max(zBent - zHere, 0.0) * dist / zHere;
      drop = path * facing;
      #ifndef FAR_WATER
        if (dist < 40.0 && drop < 6.0) behind *= mix(webOn(behind, uKeyLight * daylight, skyLight, xz - V.xz * path, sun, drop, smoothstep(6.0, 25.0, dist), uOvercast), 1.0, smoothstep(25.0, 40.0, dist));
        if (alive > 0.0 && dist < 20.0) behind *= mix(1.0, liveLens(xz - V.xz * path + sun.xz / max(sun.y, 0.25) * drop * 0.75, drop), alive * daylight * (1.0 - 0.85 * uOvercast) * smoothstep(0.05, 0.4, sun.y) * exp(-drop * 0.5));
      #endif
      #ifdef FAR_WATER
        water = drop;
        if (zBed < zHere) discard;
      #endif
    }
    // The same water as from below: clear in the sea, a little silt in rivers.
    vec3 absorb = waterTakes(silt);
    vec3 T = exp(-absorb * (path + drop * 0.8));
    vec3 body = lit * waterBody(silt) * 0.38;
    vec3 below = behind * T + body * (1.0 - T);

    // --- What it mirrors ---
    float cosV = max(dot(V, N), 0.0);
    float sigma = sqrt(rough);
    float F = 0.02 + 0.98 * pow(1.0 - cosV, 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * pow(sigma, 1.5));
    vec3 R = reflect(-V, N);
    // Rough water far away mirrors, on average, a higher piece of sky.
    // (Those of its slopes that lean towards the eye fill most of the view.)
    R.y = abs(R.y) + sigma * mix(0.55, 1.25, lost);
    R = normalize(R);
    // Waves too small to see draw the picture of the sky out into streaks, up and down it.
    float draws = 0.025 + sigma * 1.1;
    vec3 mirror = skyIn(R) * daylight;
    // (Looking down into it there is too little of the sky in it to tell.)
    if (F > 0.035) mirror = mix(mirror, skyIn(normalize(vec3(R.x, max(R.y + draws * (1.5 * grain - 0.45), 0.02), R.z))) * daylight, 0.5);
    vec4 bank = uHasBehind > 0.5 ? mirrored(vWorldPos + vec3(0.0, 0.03, 0.0), R, grain) : vec4(0.0);
    mirror = mix(mirror, bank.rgb, bank.a);

    // --- Sun on the waves ---
    // The finest wrinkles break its picture into sparks: on water without them it lay in white pools. Right before the eye they are still large, and so held back.
    float held = min(dist * dist / 25.0, 1.0);
    vec3 G = N;
    #ifdef BROOK
      held = 1.0; // small and weak as they are there
    #else
      if (dist < 30.0 && dot(normalize(V + sun), N) > 0.86) {
        vec2 run = vec2(uTime * 0.21, uTime * 0.17);
        vec2 w = texture(uWaves, uv1 * 9.0 + run).xy * 1.5 + texture(uWaves, uv2 * 31.0 - run.yx * 2.0).xy * TURN * 1.2;
        G = normalize(N - vec3(w.x, 0.0, w.y) * mix(0.5, 1.0, openSea) * (1.0 - smoothstep(12.0, 30.0, dist)));
      }
    #endif
    vec3 H = normalize(V + sun);
    float hn = max(dot(H, G), 1e-3);
    float hn2 = hn * hn;
    float spread = rough + mix(0.00003, 0.00015, smoothstep(0.006, 0.05, px));
    float D = exp((hn2 - 1.0) / (hn2 * 2.0 * spread)) / (2.0 * PI * spread * hn2 * hn2);
    float Fh = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
    vec3 glitter = uKeyLight * daylight * min(D * Fh / (4.0 * max(cosV, 0.12)), GLINT * held * held) * smoothstep(-0.01, 0.04, sun.y) * (1.0 - bank.a) * (1.0 - 0.97 * uOvercast); // no disc to mirror behind clouds

    #ifdef BROOK
      water = min(water, exact) - 0.045 * surfNoise(xz * 3.1) + 0.018 * surfNoise(xz * 9.0) - 0.012; // ragged at its edge
    #endif
    float film = smoothstep(0.0, 0.05, min(water + 0.02, exact)); // a film a few millimetres thin hardly mirrors
    vec3 col = mix(below, mirror, F * film) + glitter * film;
    #if !defined(BROOK) && !defined(FAR_WATER)
      // The side of a ring turned from the eye mirrors the low bright sky, the side towards it shows the dark below.
      float tilt = dot(risen, V.xz) / max(length(V.xz), 0.05);
      col = mix(col, skyIn(normalize(vec3(-V.x, 0.35, -V.z))) * daylight, clamp(tilt * 2.0, 0.0, 0.5));
      col *= 1.0 - clamp(-tilt * 1.5, 0.0, 0.4);
    #endif

    #ifndef FAR_WATER
      // --- Foam: of the wave coming in, and of the one drawing back; a faint edge on still water ---
      float shallow = depth < 0.35 ? exact : depth, density = breaker.x;
      #ifndef BROOK // (ankle deep all over: it would be one white edge)
      if (shallow < 0.45 && dist < 120.0) density = max(density, swashAt(xz, -shallow, uTime, sea).y * smoothstep(0.0, 0.008, shallow));
      #endif
      if (density > 0.02 && sea > 0.0) density *= foamSpread(xz, length(toDeep));
      density = max(density, flecks * 0.8);
      // Froth of what stirs it: bubbles from the start, never a smooth patch, and torn to nothing at its end.
      float churned = live.w > 0.02 ? clamp(live.w * (0.55 + 1.1 * surfNoise(xz * 34.0)) + 0.35 * (surfNoise(xz * 90.0) - 0.5) - 0.08, 0.0, 1.0) : 0.0;
      // Seen from a hand above, a patch of it is no white cloud but heaps and threads of bubbles.
      float close = 1.0 - smoothstep(1.2, 4.5, dist);
      if (churned > 0.0 && close > 0.0) {
        float thread = 1.0 - abs(surfNoise(xz * 19.0 + 3.0) * 2.0 - 1.0), bubbles = surfNoise(xz * 210.0);
        churned *= mix(1.0, smoothstep(0.50, 0.92, thread + 0.35 * (bubbles - 0.5) + 0.35 * churned) * (0.6 + 0.7 * bubbles), close);
      }
      density = max(density, churned);
      bool finer = churned > 0.02 && close > 0.0;
      float foam = density > 0.02 && !(finer && close >= 1.0) ? foamShows(clamp(density, 0.0, 1.0), foamLace(xz + uTime * 0.013)) * (1.0 - smoothstep(90.0, 150.0, dist)) : 0.0;
      if (finer) foam = mix(foam, foamShows(clamp(density, 0.0, 1.0), foamLace(xz * 3.7 + 5.0)), close);
      if (foam > 0.0) {
        // Froth has a body: heaped and hollow, and thin enough in places for the water to show.
        vec2 q = xz + uTime * 0.013, toSun = sun.xz * 0.035;
        float heap = surfNoise(q * 8.0) * 0.6 + surfNoise(q * 21.0) * 0.4;
        float lee = heap - surfNoise((q + toSun) * 8.0) * 0.6 - surfNoise((q + toSun) * 21.0) * 0.4;
        col = mix(col, lit * clamp(0.52 + 0.22 * min(churned * 2.0, 1.0) + 0.30 * (heap - 0.5) + 0.55 * lee, 0.26, 0.92), clamp(foam * mix(0.62, 1.0, smoothstep(0.25, 0.6, heap)), 0.0, 0.9));
      }
    #endif

    col = applyAir(col, ray, 1.0);
    // Without a copy of the scene the bed shows by plain blending.
    float alpha = uHasBehind > 0.5 ? 1.0 : clamp(1.0 - (1.0 - F) * T.g, 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
  }
`;
