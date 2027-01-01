/**
 * The passes that turn the drawn scene into the picture on screen (`picture.ts`).
 * Every map has its first row on top; `vUv` runs the same way.
 */

import { UNDER_WATER_GLSL } from './underWater';

/** Position in front of the eye from depth. `uLens`: near, far, tan of half the view (x, y). */
const VIEW_GLSL = /* glsl */ `
  uniform sampler2D uDepth;
  uniform vec4 uLens;
  uniform vec2 uSize; // of the drawn scene, in pixels
  float viewZ(float d) { return uLens.x * uLens.y / (uLens.y - d * (uLens.y - uLens.x)); }
  vec3 eyeAt(vec2 px, float z) {
    vec2 ndc = px / uSize * 2.0 - 1.0;
    return vec3(ndc.x * uLens.z * z, -ndc.y * uLens.w * z, -z);
  }
  vec3 eyeOf(ivec2 p) {
    ivec2 q = clamp(p, ivec2(0), ivec2(uSize) - 1);
    return eyeAt(vec2(q) + 0.5, viewZ(texelFetch(uDepth, q, 0).r));
  }
`;

const NOISE_GLSL = /* glsl */ `
  uniform float uFrame;
  // Even noise across neighbours and across frames: the build-up over time averages it out.
  float grainAt(vec2 p) { return fract(52.9829189 * fract(dot(p + 5.588238 * uFrame, vec2(0.06711056, 0.00583715)))); }
`;

/** Half size: how much of the sky each point is cut off from by what stands near it (ground-truth ambient occlusion). */
export const AO_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform float uRadius;
  ${VIEW_GLSL}
  ${NOISE_GLSL}
  void main() {
    ivec2 p = clamp(ivec2(gl_FragCoord.xy) * 2, ivec2(1), ivec2(uSize) - 2); // a rim pixel has no neighbour to read its slope from
    vec3 P = eyeOf(p);
    float open = 1.0;
    if (-P.z < 260.0) {
      vec3 l = eyeOf(p - ivec2(1, 0)), r = eyeOf(p + ivec2(1, 0)), u = eyeOf(p - ivec2(0, 1)), d = eyeOf(p + ivec2(0, 1));
      vec3 dx = abs(l.z - P.z) < abs(r.z - P.z) ? P - l : r - P;
      vec3 dy = abs(d.z - P.z) < abs(u.z - P.z) ? P - d : u - P;
      vec3 N = normalize(cross(dx, dy));
      vec3 V = normalize(-P);
      float reach = uRadius * (1.0 + -P.z * 0.02);
      float px = clamp(reach / (-P.z * uLens.w) * uSize.y * 0.5, 3.0, 140.0);
      float turn = grainAt(gl_FragCoord.xy), start = grainAt(gl_FragCoord.yx + 17.0);
      float sum = 0.0;
      for (int s = 0; s < 2; s++) {
        float phi = (float(s) + turn) * 1.5707963;
        vec2 dir = vec2(cos(phi), sin(phi));
        vec3 T = vec3(dir.x, dir.y, 0.0);
        vec3 along = normalize(T - V * dot(T, V));
        vec3 side = normalize(cross(along, V));
        vec3 flatN = N - side * dot(N, side);
        float ln = max(length(flatN), 1e-4);
        float n = acos(clamp(dot(flatN, V) / ln, -1.0, 1.0)) * (dot(along, flatN) < 0.0 ? -1.0 : 1.0);
        float low1 = cos(n - 1.5707963), low2 = cos(n + 1.5707963); // 2 is the side along points to
        float h1 = low1, h2 = low2;
        for (int k = 0; k < 4; k++) {
          float f = (float(k) + 0.3 + start * 0.7) / 4.0;
          vec2 o = vec2(dir.x, -dir.y) * (px * f * f + 1.0);
          vec3 a = eyeOf(p + ivec2(o)) - P, b = eyeOf(p - ivec2(o)) - P;
          float la = length(a), lb = length(b);
          h2 = max(h2, mix(low2, dot(a, V) / max(la, 1e-4), clamp(1.0 - la * la / (reach * reach), 0.0, 1.0)));
          h1 = max(h1, mix(low1, dot(b, V) / max(lb, 1e-4), clamp(1.0 - lb * lb / (reach * reach), 0.0, 1.0)));
        }
        float a1 = -acos(clamp(h1, -1.0, 1.0)), a2 = acos(clamp(h2, -1.0, 1.0));
        sum += ln * 0.25 * ((cos(n) + 2.0 * a1 * sin(n) - cos(2.0 * a1 - n)) + (cos(n) + 2.0 * a2 * sin(n) - cos(2.0 * a2 - n)));
      }
      open = clamp(sum * 0.5, 0.0, 1.0);
    }
    gl_FragColor = vec4(open, -P.z, 0.0, 1.0);
  }
`;

/** Scene x openness, the water round your eyes, sun shafts; bad pixels removed. */
export const LIGHT_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uScene;
  uniform sampler2D uAo;
  uniform sampler2D uMotion; // z: how much of it is a flame
  uniform float uAoPower;
  uniform vec2 uSunUv;
  uniform float uShafts;
  uniform vec3 uShaftColor;
  ${VIEW_GLSL}
  ${NOISE_GLSL}
  ${UNDER_WATER_GLSL}
  vec3 clean(vec3 c) {
    // Fails for NaN too.
    return c.r >= 0.0 && c.g >= 0.0 && c.b >= 0.0 ? min(c, vec3(20000.0)) : vec3(0.0);
  }
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    vec3 c = clean(texelFetch(uScene, p, 0).rgb);
    float z = viewZ(texelFetch(uDepth, p, 0).r);
    #ifdef AO
      vec2 at = (gl_FragCoord.xy - 1.0) * 0.5;
      ivec2 base = ivec2(floor(at));
      ivec2 most = ivec2(uSize) / 2 - 1;
      float sum = 0.0, w = 0.0;
      for (int i = 0; i < 9; i++) {
        vec2 q = texelFetch(uAo, clamp(base + ivec2(i % 3 - 1, i / 3 - 1), ivec2(0), most), 0).rg;
        float k = 1.0 / (0.02 + abs(q.y - z) / z);
        sum += q.x * k; w += k;
      }
      // A flame is not in the corner behind it.
      c *= mix(pow(sum / w, uAoPower), 1.0, clamp(texelFetch(uMotion, p, 0).z, 0.0, 1.0));
    #endif
    float wanders = 0.0;
    if (uWet > 0.001) {
      vec4 wet = underWater(c, eyeAt(gl_FragCoord.xy, z), grainAt(gl_FragCoord.xy));
      c = mix(c, clean(wet.rgb), uWet);
      wanders = wet.a * uWet;
    }
    #ifdef SHAFTS
      if (uShafts > 0.001) {
        float aspect = uSize.x / uSize.y;
        vec2 delta = uSunUv - vUv, stepv = delta * (0.85 / 16.0);
        vec2 q = vUv + stepv * grainAt(gl_FragCoord.xy);
        float acc = 0.0, weight = 1.0;
        for (int i = 0; i < 16; i++) {
          ivec2 t = ivec2(clamp(q, vec2(0.0), vec2(0.9999)) * uSize);
          float sky = step(0.99999, texelFetch(uDepth, t, 0).r);
          acc += sky * 0.45 * exp(-length((q - uSunUv) * vec2(aspect, 1.0)) * 7.0) * weight;
          weight *= 0.935;
          q += stepv;
        }
        c += uShaftColor * (acc / 16.0 * exp(-length(delta * vec2(aspect, 1.0)) * 1.1) * uShafts);
      }
    #endif
    // a: how much the light itself wanders here (the web the waves throw on a bed); see BUILD_FRAGMENT.
    gl_FragColor = vec4(c, wanders);
  }
`;

/**
 * Builds the full-size picture over time. Each frame the scene is drawn a
 * fraction of a pixel aside; this lays the new samples over what was there,
 * found again through depth and the camera's move.
 */
export const BUILD_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uNow;
  uniform sampler2D uLast;
  uniform sampler2D uMotion; // how far a thing moved by itself (xy), is it a moving thing (a), how much of it is a flame (z)
  uniform sampler2D uWasFar; // how far away everything was a frame ago (m); 0: not known
  ${VIEW_GLSL}
  uniform vec2 uOut;      // picture
  uniform vec2 uJitter;   // how far aside this frame was drawn, in scene pixels
  uniform mat4 uBack;     // from this frame's screen to the last one's
  uniform float uStart;   // 1: nothing to build on

  // Bright pixels count less, or one glint would flicker over its neighbours.
  vec3 squeeze(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }
  vec3 release(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-4); }
  vec3 toYCoCg(vec3 c) { return vec3(dot(c, vec3(0.25, 0.5, 0.25)), (c.r - c.b) * 0.5, dot(c, vec3(-0.25, 0.5, -0.25))); }
  vec3 fromYCoCg(vec3 c) { return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z); }

  void main() {
    vec2 at = vUv * uSize;            // this pixel on the drawn scene
    ivec2 mid = ivec2(floor(at + uJitter));
    ivec2 most = ivec2(uSize) - 1;
    // Drawn smaller than the picture, a pixel of the scene covers several of it (wide: how many, across). Its
    // colour counts for those its middle fell on, by distance in the picture's own pixels; the others wait for theirs.
    float wide = max(uOut.y / uSize.y, 1.0);
    vec3 sum = vec3(0.0), soft = vec3(0.0), mean = vec3(0.0), square = vec3(0.0);
    float w = 0.0, ws = 0.0, best = 0.0, near = 1.0;
    ivec2 front = mid;
    for (int i = 0; i < 9; i++) {
      ivec2 q = clamp(mid + ivec2(i % 3 - 1, i / 3 - 1), ivec2(0), most);
      vec3 c = toYCoCg(squeeze(texelFetch(uNow, q, 0).rgb));
      vec2 d = vec2(q) + 0.5 - uJitter - at;
      float k = exp(-dot(d, d) * 2.3 * wide * wide), ks = exp(-dot(d, d) * 2.3);
      sum += c * k; w += k; best = max(best, k);
      soft += c * ks; ws += ks;
      mean += c; square += c * c;
      float z = texelFetch(uDepth, q, 0).r;
      if (z < near) { near = z; front = q; }
    }
    vec3 now = sum / w, whole = soft / ws; // whole: where there is nothing to build on
    mean /= 9.0;
    vec3 spread = sqrt(max(square / 9.0 - mean * mean, vec3(0.0)));

    vec4 back = uBack * vec4(vUv.x * 2.0 - 1.0, 1.0 - vUv.y * 2.0, near, 1.0);
    vec4 motion = texelFetch(uMotion, front, 0);
    float moving = step(0.5, motion.a);
    float flame = clamp(texelFetch(uMotion, clamp(mid, ivec2(0), most), 0).z, 0.0, 1.0);
    vec2 uv = back.xy / back.w * vec2(0.5, -0.5) + 0.5 + motion.xy;
    float moved = length((uv - vUv) * uOut);
    vec3 result = whole;
    float trust = 0.0;
    if (uStart < 0.5 && back.w > 0.0 && uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
      // Sharp read (Catmull-Rom in five taps): a soft one would melt a little more each frame.
      vec2 pos = uv * uOut, c1 = floor(pos - 0.5) + 0.5, f = pos - c1;
      vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
      vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w12 = w1 + w2;
      vec2 t0 = (c1 - 1.0) / uOut, t3 = (c1 + 2.0) / uOut, t12 = (c1 + w2 / w12) / uOut;
      vec4 h = textureLod(uLast, vec2(t12.x, t0.y), 0.0) * (w12.x * w0.y) + textureLod(uLast, vec2(t0.x, t12.y), 0.0) * (w0.x * w12.y)
             + textureLod(uLast, t12, 0.0) * (w12.x * w12.y) + textureLod(uLast, vec2(t3.x, t12.y), 0.0) * (w3.x * w12.y)
             + textureLod(uLast, vec2(t12.x, t3.y), 0.0) * (w12.x * w3.y);
      float hw = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
      // The sign says whether a moving thing stood there. If that changed, it came or went: start afresh.
      float was = texelFetch(uLast, clamp(ivec2(floor(pos)), ivec2(0), ivec2(uOut) - 1), 0).a;
      trust = abs(step(was, 0.0) - moving) > 0.5 ? 0.0 : min(abs(was), 1.0);
      vec3 last = toYCoCg(squeeze(max(h.rgb / hw, vec3(0.0))));
      // Something nearer stood before this a frame ago: what it hid has no past to build on.
      // The farthest of a few neighbours counts, or every leaf's rim would start afresh each frame.
      // Where near things slide past far ones quickly the nearest counts instead: a rim's own
      // blurred pixel would stay behind, one thin line a frame. (Turning on the spot slides nothing.)
      if (moving < 0.5) {
        vec2 px = 1.0 / uSize;
        float here = back.w * viewZ(near), stood = textureLod(uWasFar, uv, 0.0).r;
        float e = textureLod(uWasFar, uv + px * vec2(1.0, 0.0), 0.0).r, o = textureLod(uWasFar, uv - px * vec2(1.0, 0.0), 0.0).r;
        float n = textureLod(uWasFar, uv + px * vec2(0.0, 1.0), 0.0).r, s1 = textureLod(uWasFar, uv - px * vec2(0.0, 1.0), 0.0).r;
        float nearest = min(stood, min(min(e, o), min(n, s1))), farthest = max(stood, max(max(e, o), max(n, s1)));
        // How far the nearest of them slid over what lies endlessly far away, in pixels.
        vec2 at = vec2(vUv.x * 2.0 - 1.0, 1.0 - vUv.y * 2.0);
        vec4 beyond = uBack * vec4(at, 1.0, 1.0);
        vec4 rim = uBack * vec4(at, (uLens.y - uLens.x * uLens.y / max(nearest, uLens.x)) / (uLens.y - uLens.x), 1.0);
        float slid = length((beyond.xy / beyond.w - rim.xy / rim.w) * 0.5 * uOut);
        stood = mix(farthest, nearest, smoothstep(1.0, 4.0, slid));
        if (stood > 0.0) trust *= smoothstep(0.86, 0.94, stood / max(here, 1e-3));
      }
      // What was there must look like something around here now; otherwise it has gone.
      // In what slides by, the leeway shrinks with the light: as large by night as by day, no old frame was ever thrown out
      // (stitches on a moonlit bed). What hardly moves keeps it, or things fading in by grain show their dots.
      float slides = clamp(moved * 0.1, 0.0, 1.0);
      // So does bare sky however slowly it slides: nothing fades in there, and lit leaves passing before the night left streaks on it.
      float bare = step(0.99999, near) * step(0.02, moved);
      vec3 box = spread * mix(1.6 * sqrt(wide), 1.0, slides) + mix(0.004, 0.0002 + min(mean.x * 0.05, 0.0038), max(slides, bare));
      vec3 off = (last - mean) / box;
      float far = max(abs(off.x), max(abs(off.y), abs(off.z)));
      if (far > 1.0) last = mean + (last - mean) / far;
      trust *= 1.0 - 0.85 * flame;
      // The web of light on a bed runs on in every frame: built up over many it was a dull blotch, and whatever passed
      // before it left a string of dark dots, each a glimpse of the true picture.
      float wanders = texelFetch(uNow, front, 0).a;
      // New samples weigh by how near this pixel they fell. (Fewer fall near it when it is drawn smaller: each counts for more.)
      float share = mix(1.0, mix(0.045, 0.11, clamp(moved * 0.08, 0.0, 1.0)) * wide * mix(0.35 / (wide * wide), 1.0, best), trust);
      share = max(share, 0.46 * wanders);
      result = mix(last, mix(whole, now, trust), clamp(share, 0.0, 1.0));
      trust = min(trust + 0.14, 1.0);
      if (far > 4.0) trust *= 0.7;
    }
    // A flame is somewhere else in the next frame: what it uncovers must not keep its glow.
    trust = min(trust, 1.0 - 0.7 * flame);
    // A plant swaying fast (motion.a 0.25) leaves little to build on, for itself and for
    // whatever it uncovers next: else each blade smears over the ground it swept.
    if (motion.a > 0.1 && motion.a < 0.5) trust = min(trust, 1.0 - 0.6 * clamp(length(motion.xy * uOut), 0.0, 1.0));
    gl_FragColor = vec4(max(release(fromYCoCg(result)), vec3(0.0)), max(trust, 0.01) * (1.0 - 2.0 * moving));
  }
`;

/** How far away everything is, kept for the next frame. */
export const FAR_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  ${VIEW_GLSL}
  void main() {
    gl_FragColor = vec4(min(viewZ(texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r), 60000.0), 0.0, 0.0, 1.0);
  }
`;

/** Glow, one size down: thirteen soft taps. The first step tames single bright pixels. */
export const SHRINK_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uFrom;
  uniform vec2 uTexel; // of the map read
  vec3 tap(vec2 o) {
    vec3 c = textureLod(uFrom, vUv + o * uTexel, 0.0).rgb;
    #ifdef FIRST
      c /= 1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722)) * 0.06;
    #endif
    return c;
  }
  void main() {
    vec3 c = tap(vec2(0.0)) * 0.125;
    c += (tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0))) * 0.125;
    c += (tap(vec2(-2.0, 0.0)) + tap(vec2(2.0, 0.0)) + tap(vec2(0.0, -2.0)) + tap(vec2(0.0, 2.0))) * 0.0625;
    c += (tap(vec2(-2.0, -2.0)) + tap(vec2(2.0, -2.0)) + tap(vec2(-2.0, 2.0)) + tap(vec2(2.0, 2.0))) * 0.03125;
    gl_FragColor = vec4(c, 1.0);
  }
`;

/** Glow, one size up: the wider glow under the narrower. */
export const GROW_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uFrom;  // the smaller map
  uniform sampler2D uSame;  // this size, on the way down
  uniform vec2 uTexel;
  uniform float uWide;
  void main() {
    vec3 c = textureLod(uFrom, vUv, 0.0).rgb * 4.0;
    c += (textureLod(uFrom, vUv + vec2(-uTexel.x, 0.0), 0.0).rgb + textureLod(uFrom, vUv + vec2(uTexel.x, 0.0), 0.0).rgb
        + textureLod(uFrom, vUv + vec2(0.0, -uTexel.y), 0.0).rgb + textureLod(uFrom, vUv + vec2(0.0, uTexel.y), 0.0).rgb) * 2.0;
    c += textureLod(uFrom, vUv - uTexel, 0.0).rgb + textureLod(uFrom, vUv + uTexel, 0.0).rgb
       + textureLod(uFrom, vUv + vec2(uTexel.x, -uTexel.y), 0.0).rgb + textureLod(uFrom, vUv + vec2(-uTexel.x, uTexel.y), 0.0).rgb;
    gl_FragColor = vec4(mix(textureLod(uSame, vUv, 0.0).rgb, c / 16.0, uWide), 1.0);
  }
`;

/** Glow, sharpening, then the grade (`GroveEffects.ts`); writes screen values. */
export const finishFragment = (grade: string): string => /* glsl */ `
  varying vec2 vUv;
  uniform sampler2D uPicture;
  uniform sampler2D uGlow;
  uniform float uGlowShare;
  uniform float uSharpen;
  uniform float uFringe;
  uniform vec2 uOut;
  ${grade}
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy), most = ivec2(uOut) - 1;
    vec3 c = texelFetch(uPicture, p, 0).rgb;
    if (uFringe > 0.0) {
      vec2 o = (vUv - 0.5) * uFringe;
      c.r = textureLod(uPicture, vUv + o, 0.0).r;
      c.b = textureLod(uPicture, vUv - o, 0.0).b;
    }
    // Sharpen by contrast already there: edges never ring.
    vec3 a = texelFetch(uPicture, clamp(p + ivec2(0, 1), ivec2(0), most), 0).rgb, b = texelFetch(uPicture, clamp(p - ivec2(0, 1), ivec2(0), most), 0).rgb;
    vec3 d = texelFetch(uPicture, clamp(p + ivec2(1, 0), ivec2(0), most), 0).rgb, e = texelFetch(uPicture, clamp(p - ivec2(1, 0), ivec2(0), most), 0).rgb;
    float lo = min(c.g, min(min(a.g, b.g), min(d.g, e.g))), hi = max(c.g, max(max(a.g, b.g), max(d.g, e.g)));
    float k = -sqrt(clamp(lo / max(hi, 1e-4), 0.0, 1.0)) * 0.19 * uSharpen;
    c = max((c + (a + b + d + e) * k) / (1.0 + 4.0 * k), vec3(0.0));
    c = mix(c, textureLod(uGlow, vUv, 0.0).rgb, uGlowShare);
    vec4 graded;
    mainImage(vec4(c, 1.0), vUv, graded);
    vec3 s = graded.rgb;
    gl_FragColor = vec4(mix(s * 12.92, 1.055 * pow(max(s, vec3(0.0)), vec3(0.41666)) - 0.055, step(vec3(0.0031308), s)), 1.0);
  }
`;
