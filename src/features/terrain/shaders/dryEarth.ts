/**
 * The drained ground round a sleeping hollow: earth that has been wet once and baked since. Where it was mud it has
 * split into plates, wide joints first and finer ones within some of the plates, their rims curled up and pale; between
 * such places it is loose dust and grit. Needs surfNoise and blockHash.
 */
export const DRY_EARTH_GLSL = /* glsl */ `
  // The plate a point lies in. x: how far to the nearest joint, y: the plate's own number, zw: the way to that joint.
  vec4 plateAt(vec2 q) {
    vec2 cell = floor(q), f = q - cell, near = vec2(0.0), at = vec2(0.0);
    float best = 9.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j)), r = o + 0.12 + 0.76 * blockHash(vec3(mod(cell + o, 289.0), 7.0)).xy - f;
      float d = dot(r, r);
      if (d < best) { best = d; near = r; at = o; }
    }
    float edge = 9.0; vec2 way = vec2(1.0, 0.0);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 o = at + vec2(float(i), float(j)), r = o + 0.12 + 0.76 * blockHash(vec3(mod(cell + o, 289.0), 7.0)).xy - f, along = r - near;
      float d = dot(along, along);
      if (d > 1e-5) { d = dot(0.5 * (near + r), along / sqrt(d)); if (d < edge) { edge = d; way = along; } }
    }
    return vec4(edge, blockHash(vec3(mod(cell + at, 289.0), 19.0)).x, normalize(way + 1e-5));
  }

  // cover: how much grass still stands there (0 none .. 1); it dies back to straw before it is gone. life: how much came back.
  void dryEarth(vec3 p, float far, float amount, float cover, float life, inout vec3 n, inout vec3 col, inout float rough, inout float ao) {
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722)), dead = amount * (1.0 - smoothstep(0.0, 0.45, cover));
    float broad = surfNoise(p.xz * 0.19 + 91.0), mid = surfNoise(p.xz * 0.55 + 17.0);
    float baked = smoothstep(0.27, 0.52, broad * 0.65 + mid * 0.35) * dead;
    // Bleached where it is baked, a little darker and browner where it is loose.
    vec3 pale = vec3(1.20, 1.05, 0.83) * mix(lum, 0.23, 0.12), loose = mix(col, vec3(1.10, 1.02, 0.84) * lum, 0.5) * 0.84;
    col = mix(col, mix(loose, pale, smoothstep(0.1, 0.8, baked + (mid - 0.5) * 0.3)), dead * 0.85);

    if (baked > 0.02 && far < 60.0) {
      vec2 q = p.xz + vec2(surfNoise(p.xz * 2.1 + 5.0), surfNoise(p.xz * 2.1 + 47.0)) * 0.26
        + vec2(surfNoise(p.xz * 9.0 + 3.0), surfNoise(p.xz * 9.0 + 61.0)) * 0.055 + vec2(surfNoise(p.xz * 31.0 + 13.0), surfNoise(p.xz * 31.0 + 29.0)) * 0.014;
      vec4 a = plateAt(q / 0.46), b = plateAt(q / 0.155 + a.y * 13.0);
      float gone = 1.0 - smoothstep(38.0, 60.0, far);
      float px = max(fwidth(p.x) + fwidth(p.z), 1e-4), split = step(0.35, fract(a.y * 7.7));
      float wide = mix(0.004, 0.034, surfNoise(p.xz * 0.9 + 71.0)) * smoothstep(0.15, 0.7, baked), fine = wide * 0.38 * split;
      float ea = a.x * 0.46, eb = b.x * 0.155;
      // Thinner than a point of the picture it is only a grey line, and then nothing.
      float ka = (1.0 - smoothstep(wide * 0.45, wide * 0.55 + px, ea)) * min(1.0, wide * 1.6 / px);
      float kb = (1.0 - smoothstep(fine * 0.45, fine * 0.55 + px, eb)) * min(1.0, fine * 1.6 / px) * split;
      float crack = max(ka, kb * 0.75) * smoothstep(0.02, 0.25, baked) * gone;
      float close = 1.0 - smoothstep(14.0, 38.0, far);
      // The rims dry first and curl: they stand up, catch the light and are the palest.
      float rim = (1.0 - smoothstep(0.0, 0.075, ea)) * baked * close, small = (1.0 - smoothstep(0.0, 0.03, eb)) * split * baked * close;
      vec2 tilt = (vec2(a.y, fract(a.y * 5.3)) - 0.5) * 0.16 * baked * close - a.zw * rim * 0.30 - b.zw * small * 0.16;
      n = normalize(n + vec3(tilt.x, 0.0, tilt.y));
      col *= 1.0 + (0.24 * (a.y - 0.5) + 0.08 * (b.y - 0.5) * split) * baked * gone;
      col *= 1.0 + 0.14 * rim * (1.0 - crack);
      col *= mix(vec3(1.0), vec3(0.13, 0.105, 0.085), crack);
      ao *= 1.0 - 0.7 * crack;
    }
    // Dead grass lies matted where the last of it stood.
    float mat = amount * smoothstep(0.02, 0.3, cover + (mid - 0.5) * 0.25) * (1.0 - smoothstep(0.75, 1.0, cover)) * (1.0 - smoothstep(0.0, 0.12, life));
    col = mix(col, vec3(0.34, 0.27, 0.155) * clamp(lum / 0.22, 0.45, 1.5), mat * 0.72);
    rough = mix(rough, 0.96, amount * 0.7);
  }
`;
