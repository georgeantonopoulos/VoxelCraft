/**
 * The end of the wave, one set of rules for the water (below its still level)
 * and for the sand (above it), so nothing shows where one hands over to the other.
 * A wave comes in over the shallows, runs up the sand, thins out and draws back;
 * it leaves a lace of foam, and a sheen that dries.
 *
 * Heights are metres above the still water. The front is uneven along the coast
 * because each wave's reach is, and no two waves reach equally far.
 */
export const SWASH_GLSL = /* glsl */ `
  const float WAVE_TIME = 7.0;  // seconds from one wave to the next
  const float WAVE_RISE = 0.3;  // share of it spent running up

  float surfHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float surfNoise(vec2 p) {
    vec2 i = floor(p), f = p - i;
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(surfHash(i), surfHash(i + vec2(1.0, 0.0)), f.x), mix(surfHash(i + vec2(0.0, 1.0)), surfHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  // Waves so far: whole ones, and how far the present one has got. They do not come in everywhere at once.
  float surfClock(vec2 xz, float t) {
    return t / WAVE_TIME + 100.0 + 0.5 * sin(xz.x * 0.021 + 1.3 * sin(xz.y * 0.013)) + 0.5 * sin(xz.y * 0.024 + 1.1 * sin(xz.x * 0.011) + 2.0);
  }
  // How high up the sand wave n runs here.
  float surfReach(vec2 xz, float n, float sea) {
    float size = 0.45 + 0.55 * surfHash(vec2(n, 7.0));
    float along = 0.55 + 0.9 * surfNoise(xz * 0.17 + n * vec2(3.7, 9.1));
    float edge = (surfNoise(xz * 0.8 + n * 5.3) - 0.5) * 0.045 + (surfNoise(xz * 3.1 + n * 2.1) - 0.5) * 0.016 + (surfNoise(xz * 12.0) - 0.5) * 0.009;
    return max(0.19 * size * along + edge * size, 0.02) * sea + 0.012;
  }
  // Foam as it lies on water: a skin of bubbles with round holes in it, wide ones and small ones.
  // How far a place is from the middle of its hole (x wide, y small), z the bubbles themselves; p in metres.
  vec3 foamLace(vec2 p) {
    vec2 plain = p;
    p += (vec2(surfNoise(p * 2.6), surfNoise(p * 2.6 + 17.0)) - 0.5) * 0.20 + (vec2(surfNoise(p * 13.0), surfNoise(p * 13.0 + 17.0)) - 0.5) * 0.045;
    vec2 off = vec2(0.0);
    for (int k = 0; k < 2; k++) {
      vec2 q = p * (k == 0 ? 4.3 : 14.0), i = floor(q), f = q - i;
      float near = 9.0;
      for (int c = 0; c < 9; c++) {
        vec2 g = vec2(float(c % 3), float(c / 3)) - 1.0;
        float r = surfHash(i + g); // one draw of the lot, read three ways
        near = min(near, length(g + vec2(r, fract(r * 57.31)) - f) * (0.75 + 0.7 * fract(r * 113.7)));
      }
      if (k == 0) { off.x = near; } else { off.y = near; }
    }
    return vec3(off, surfNoise(plain * 55.0) * 0.55 + surfNoise(plain * 130.0) * 0.45);
  }
  // On nearly level ground a hand's depth of foam would lie metres wide: there it is spread thin, in rags. slope: rise per metre.
  float foamSpread(vec2 xz, float slope) {
    float flat_ = 1.0 - smoothstep(0.03, 0.12, slope);
    return 1.0 - flat_ * (0.35 + 0.65 * smoothstep(0.30, 0.62, surfNoise(xz * 0.8) * 0.65 + surfNoise(xz * 2.3) * 0.35));
  }
  // How much foam shows where its density is d: the holes widen until only threads and flecks are left.
  float foamShows(float d, vec3 lace) {
    float skin = smoothstep(0.0, 0.30, lace.x - mix(0.80, -0.32, d)) * smoothstep(0.0, 0.34, lace.y - mix(0.42, -0.36, d));
    return skin * smoothstep(0.0, 0.2, d) * mix(0.35 + 0.6 * lace.z, 0.58 + 0.42 * smoothstep(0.2, 0.6, lace.z), d);
  }

  // The wave on the beach at height h. x: film of water (0..1), y: density of foam,
  // z: sheen left behind (1 just wet .. 0 dry again), w: the lip's rounded front (0..1).
  vec4 swashAt(vec2 xz, float h, float t, float sea) {
    float clock = surfClock(xz, t), n = floor(clock), s = clock - n;
    float reach = surfReach(xz, n, sea), before = surfReach(xz, n - 1.0, sea);
    float up = 1.0 - min(s / WAVE_RISE, 1.0), back = max(s - WAVE_RISE, 0.0) / (1.0 - WAVE_RISE);
    float at = reach * (s < WAVE_RISE ? 1.0 - up * up : 1.0 - back * back);
    float deep = at - h;
    float film = smoothstep(0.0, 0.02, deep) * (1.0 - 0.35 * back);
    // The lip: thick while it runs up, a thread while it draws back.
    float lip = smoothstep(-0.0015, 0.002, deep) * (1.0 - smoothstep(0.004, mix(0.024, 0.009, back), deep)) * mix(0.92, 0.35, smoothstep(0.0, 0.5, back));
    float lace = smoothstep(0.0, 0.01, deep) * mix(0.50, 0.27, back) * (1.0 - smoothstep(0.03, 0.17, deep)) * (0.55 + 0.75 * surfNoise(xz * 0.5 + n * 2.3));
    // Seconds since the water left this height: of this wave, and of the last one.
    float left = 60.0;
    if (h < reach && back > 0.0) left = (back - sqrt(clamp(1.0 - h / reach, 0.0, 1.0))) * (1.0 - WAVE_RISE) * WAVE_TIME;
    if (h < before) left = min(left, (s + (1.0 - sqrt(clamp(1.0 - h / before, 0.0, 1.0))) * (1.0 - WAVE_RISE)) * WAVE_TIME);
    left = max(left, 0.0);
    float sheen = max(film, exp(-left * 0.42));
    // Foam stranded where the wave turned, and what the water left lying on its way back.
    float stranded = (1.0 - film) * exp(-left * 0.55) * 0.34;
    return vec4(film, max(max(lip, lace), stranded) * mix(0.25, 1.0, sea), sheen * step(h, max(reach, before)), lip * (1.0 - back));
  }

  // The next wave on its way in over the shallows. x: foam it carries, y: how the surface leans up to its crest
  // (toward the shore positive), z: 1 on its crest. depth in metres.
  vec3 breakerAt(vec2 xz, float depth, float t, float sea) {
    float clock = surfClock(xz, t), n = floor(clock), s = clock - n, on = (s - 0.30) / 0.70;
    if (sea < 0.02 || depth > 1.2) return vec3(0.0);
    // One wave has just run in, the next is not here yet: what the last one broke lies there a while. (Gone at once, the foam
    // ended in a straight cut wherever along the shore one wave's time passes into the next.)
    float stays = 1.0;
    if (on <= 0.0) { on = 1.0; n -= 1.0; stays = 1.0 - smoothstep(0.0, 0.27, s); }
    float size = clamp((surfReach(xz, n + 1.0, sea) - 0.02) / 0.15, 0.0, 1.0);
    float front = 0.62 * pow(1.0 - on, 1.15) + (surfNoise(xz * 0.7 + n * 4.1) - 0.5) * 0.10 * (1.0 - on);
    float behind = depth - front, grown = smoothstep(0.05, 0.75, on), long_ = 0.05 + front * 0.16;
    float crest = exp(-behind * behind / (long_ * long_));
    float face = -2.0 * behind / long_ * crest;
    // It breaks at its crest and drags what it broke behind it; small waves only wrinkle.
    float broken = smoothstep(-0.012, 0.004, behind) * (1.0 - smoothstep(0.01, 0.05 + 0.10 * grown, behind));
    float trail = smoothstep(0.0, 0.03, behind) * (1.0 - smoothstep(0.05, 0.42, behind)) * 0.36;
    return vec3((broken * mix(0.38, 0.72, size) + trail) * grown * smoothstep(0.1, 0.45, size) * sea, face * grown * size * sea, crest * grown * size * sea) * stays;
  }
`;
