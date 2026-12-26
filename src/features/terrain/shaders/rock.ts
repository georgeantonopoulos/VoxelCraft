/**
 * Rock as beds laid on beds and broken into blocks, in world space: shared by the ground close by (`beddedRock`
 * in TriplanarShader) and the far land, so that a cliff keeps its beds as one walks up to it.
 * Needs `uNoiseTexture`.
 */
export const ROCK_GLSL = /* glsl */ `
  // How far a bed of rock stands out at this height (0..1): hard beds and soft
  // ones in turn, some thick, some thin, dipping and rolling across the land.
  float bedAt(vec3 p, float y) {
    vec2 far = p.xz * 0.0045;
    return texture(uNoiseTexture, vec3(y * 0.05, far)).r * 0.65 + texture(uNoiseTexture, vec3(y * 0.17 + 0.4, far.yx + 0.3)).g * 0.35;
  }

  // Bends the lines of blocks: about -0.25..0.25, turning over some seven metres where p is in metres.
  // Waves, not the noise map: that has seams, along which every crack jumped aside.
  vec3 wander(vec3 p) {
    vec3 a = p.yzx * 0.83 + p.zxy * 0.37 + vec3(0.4, 2.1, 4.4);
    return 0.16 * sin(a + 1.4 * sin(p.zxy * 0.59 + vec3(1.7, 0.2, 3.1))) + 0.09 * sin(p.xyz * 1.9 + a.zxy * 1.3);
  }
  vec3 blockHash(vec3 c) {
    c = mod(c, 97.0);
    vec3 q = fract(c * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yxz + 33.33);
    return fract((q.xxy + q.yxx) * q.zyx);
  }
  // Rock is broken into blocks, wider than they are high. Which block a point is in (its own random numbers),
  // how far it is from the nearest crack (in the space of the blocks), and which way that crack lies.
  void blocksAt(vec3 q, out vec3 own, out float edge, out vec3 away) {
    vec3 base = floor(q - 0.5), r1 = vec3(0.0), r2 = vec3(0.0), id = vec3(0.0);
    float d1 = 9.0, d2 = 9.0;
    for (int i = 0; i < 8; i++) {
      vec3 cell = base + vec3(float(i % 2), float((i / 2) % 2), float(i / 4));
      vec3 r = cell + 0.5 + (blockHash(cell) - 0.5) * 0.62 - q;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; r2 = r1; d1 = d; r1 = r; id = cell; }
      else if (d < d2) { d2 = d; r2 = r; }
    }
    own = blockHash(id + 17.0);
    away = r2 - r1;
    float l = max(length(away), 1e-3);
    away /= l;
    edge = dot(0.5 * (r1 + r2), away);
  }
  // One size of blocks: each leans its own way, is a little lighter or darker, rounded at its rim, with a dark crack round it.
  void broken(vec3 p, vec3 face, vec3 size, float amount, float grime, inout vec3 col, inout vec3 n, inout float ao) {
    vec3 own; float edge; vec3 away;
    blocksAt(p / size, own, edge, away);
    vec3 lean = (own - 0.5) * vec3(0.95, 0.5, 0.95);
    // Metres to the crack along the face: one that lies in the face itself would else blot it black.
    vec3 grow = away / size;
    float far = edge / max(length(grow - face * dot(grow, face)), 0.02);
    float rim = 1.0 - smoothstep(0.03, 0.22, far / size.y);
    vec3 out1 = normalize(grow);
    vec3 to = lean + out1 * rim * 0.75;
    to -= n * dot(to, n);
    n = normalize(n + to * amount);
    // Not every crack is open: some are only a line.
    float open = mix(0.25, 1.0, smoothstep(0.35, 0.65, grime));
    float crack = (1.0 - smoothstep(0.006, 0.030 + 0.035 * open, far / size.y)) * open;
    col *= mix(1.0, mix(0.80, 1.18, own.y), amount);
    col *= 1.0 - crack * 0.72 * amount;
    ao *= 1.0 - (crack * 0.6 + rim * 0.18) * amount;
  }
  // Beds roll and dip across the land: at which height of the pile a point is.
  float bedLevel(vec3 p) {
    float roll = (texture(uNoiseTexture, p * vec3(0.011, 0.004, 0.011)).b - 0.5) * 7.0;
    return p.y + roll + p.x * 0.07 - p.z * 0.045;
  }
  // Colour of the bed against the scan's own: slate, grey, buff.
  vec3 bedTone(vec3 p, float y, float hard) {
    float kind = texture(uNoiseTexture, vec3(y * 0.023, 0.71, p.x * 0.003)).g;
    return mix(vec3(0.44, 0.46, 0.50), vec3(0.72, 0.66, 0.56), smoothstep(0.38, 0.62, kind)) * mix(0.72, 1.12, hard);
  }
  // Water stains run down from the ledges.
  float rockStain(vec3 p) { return smoothstep(0.52, 0.70, texture(uNoiseTexture, vec3(p.x * 0.21, p.y * 0.018, p.z * 0.21)).b); }
`;
