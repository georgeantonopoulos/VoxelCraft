/**
 * The northern lights, drawn into a map of the sky (azimuth across, height
 * above the horizon up) that the dome, the water and the sky's light all read.
 *
 * The curtains are upright sheets standing on a folded line pattern far above
 * the land. A ray does not sample them blindly: between two steps it knows
 * where it goes through a sheet, how high and at which point along it, so the
 * lower edge and the fine upright rays stay sharp with few steps and no noise.
 * One unit is 100 km. North is -Z.
 */
export const AURORA_FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform float uPower;  // 0 none .. 1 a great night
  uniform float uReach;  // 0 far away in the north .. 1 overhead
  uniform float uShow;   // seconds
  uniform float uNight;  // which night: another pattern each time
  const int STEPS = 44;
  const float APART = 1.25;  // between two sheets
  const float THIN = 0.022;

  float h1(float n) {
    float p = fract(n * 0.1031 + 0.137);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
  }
  float vn1(float x) {
    float i = floor(x), f = x - i;
    f = f * f * (3.0 - 2.0 * f);
    return mix(h1(i), h1(i + 1.0), f);
  }
  // The folds: each bend leans on the one before, which is what curls them over.
  vec2 fold(vec2 p) {
    float n = uNight * 2.399;
    vec2 q = p;
    q += 0.62 * sin(q.yx * vec2(0.80, 0.95) + vec2(n, n * 1.7 + 1.0) + vec2(0.011, -0.009) * uShow);
    q += 0.30 * sin(q.yx * vec2(1.90, 2.30) + vec2(n * 1.3, n * 0.6) + vec2(-0.019, 0.023) * uShow);
    q += 0.135 * sin(q.yx * vec2(4.10, 4.70) + vec2(n * 0.4, 2.0) + vec2(0.041, 0.034) * uShow);
    q += 0.045 * sin(q.yx * vec2(9.30, 10.9) + vec2(1.0, n) + vec2(-0.07, 0.083) * uShow);
    return q;
  }
  // How much of all sheets lies before g: a stair with soft steps, one per sheet.
  float stair(float g) {
    float k = floor(g + 0.5), x = g - k;
    return k + x * (0.5 + THIN) / (abs(x) + THIN);
  }
  void main() {
    float az = (vUv.x - 0.5) * 6.2831853;
    float el = vUv.y * vUv.y * 1.5707963;
    vec2 way = vec2(cos(az), sin(az));
    float rise = max(tan(min(el, 1.5695)), 0.004);
    float r0 = 0.94 / rise, r1 = min(4.2 / rise, 11.0);
    vec3 sum = vec3(0.0);
    if (r1 > r0) {
      vec2 off = vec2(uNight * 3.7, 0.55 + (1.0 - uReach) * 5.5);
      float grow = pow(r1 / r0, 1.0 / float(STEPS));
      float ra = r0;
      vec2 qa = fold(way * ra + off);
      float ga = qa.y / APART, sa = stair(ga);
      for (int i = 0; i < STEPS; i++) {
        float rb = ra * grow;
        vec2 qb = fold(way * rb + off);
        float gb = qb.y / APART, sb = stair(gb);
        float dg = gb - ga;
        float safe = abs(dg) < 1e-4 ? 1e-4 : dg;
        float dens = abs(dg) < 1e-4 ? 0.5 / (abs(ga - floor(ga + 0.5)) + THIN) * THIN : (sb - sa) / safe;
        float k = floor((ga + gb) * 0.5 + 0.5);
        float at = clamp((k - ga) / safe, 0.0, 1.0);
        float x = mix(qa.x, qb.x, at);
        float r = mix(ra, rb, at);
        float h = r * rise;
        float path = (rb - ra) * sqrt(1.0 + rise * rise);
        // Seen along its length a step takes in a piece of the sheet, not a point: detail finer than that is its mean.
        float wide = abs(qb.x - qa.x) * min(1.0, 3.0 * THIN / max(abs(dg), 1e-4));
        // Along the sheet: long bright stretches, light running through them, and the rays.
        float seat = k * 17.31 + uNight * 5.0;
        float alive = smoothstep(0.30, 0.72, vn1(x * 0.42 + seat + uShow * 0.006));
        float run = 0.55 + 0.9 * vn1(x * 1.7 - uShow * 0.05 + seat);
        float coarse = mix(vn1(x * 8.0 + seat + uShow * 0.06), 0.5, smoothstep(0.03, 0.14, wide));
        float fine = mix(vn1(x * 27.0 - seat - uShow * 0.13), 0.5, smoothstep(0.008, 0.04, wide));
        float thread = mix(vn1(x * 61.0 + seat + uShow * 0.21), 0.5, smoothstep(0.004, 0.018, wide));
        float ray = 0.30 + 0.75 * coarse * coarse + 0.75 * fine * coarse + 0.35 * thread * fine;
        float own = 0.45 + 0.55 * h1(k * 3.0 + uNight * 7.0 + 50.0);
        float e = h - 1.0 - 0.10 * vn1(x * 1.1 + seat);
        float foot = smoothstep(-0.02, 0.07, e);
        float up = max(e, 0.0);
        float green = foot * exp(-up / (0.13 + 0.30 * ray * coarse));
        float veil = foot * exp(-up / (0.45 + 0.55 * coarse)) * smoothstep(0.05, 0.75, up);
        float crown = foot * exp(-up / 1.15) * smoothstep(0.5, 1.7, up);
        vec3 c = vec3(0.09, 1.0, 0.34) * green + vec3(0.16, 0.24, 0.52) * veil * 0.40 + vec3(0.62, 0.10, 0.30) * crown * 0.30;
        sum += c * (dens * path * alive * run * ray * own * exp(-r * 0.16));
        ra = rb; qa = qb; ga = gb; sa = sb;
      }
    }
    sum *= smoothstep(0.03, 0.16, el) * uPower;
    gl_FragColor = vec4(sum, 1.0);
  }
`;
