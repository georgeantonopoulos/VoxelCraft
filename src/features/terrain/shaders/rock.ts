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
  // One family of joints: planes about one apart, never evenly. Between which two a point is, how far the nearer one is, on which side, and half the way between them.
  float jointAt(float i, float row) { return i + 0.72 * blockHash(vec3(i + 40.0, row + 40.0, 7.0)).x; }
  void joints(float x, float row, out float id, out float near, out float side, out float middle) {
    float i = floor(x), a = jointAt(i, row), lo, hi;
    if (x < a) { id = i - 1.0; lo = jointAt(id, row); hi = a; } else { id = i; lo = a; hi = jointAt(i + 1.0, row); }
    side = hi - x < x - lo ? 1.0 : -1.0;
    near = min(hi - x, x - lo);
    middle = 0.5 * (hi - lo);
  }
  // How far a block stands out: one of four steps, so that many neighbours are level and share one face.
  float standsOut(vec3 id) { return floor(blockHash(id + 23.0).y * 3.99) / 3.0; }
  // What an edge does to the rock beside it. next: how much further out the neighbour stands; far: metres to it along
  // the face; room: how far it is to the middle of the block, where another edge takes over; to: the way to it;
  // over: the neighbour is above; open: how much of a crack there is between the two.
  void edgeOf(float next, float far, float room, vec3 to, float over, float size, float open, inout vec3 bend, inout float shade, inout float worn) {
    // In the corner under one that stands out it is dark, most of all under a ledge.
    float deep = min(max(next, 0.0) * mix(0.16, 0.55, over) * size, room);
    if (deep > 0.0) {
      float s = 1.0 - smoothstep(0.0, deep, far);
      shade = max(shade, s * s * mix(0.62, 1.1, over));
      bend -= to * s * 0.35;
    }
    // One that stands out itself is worn round and pale at its rim.
    float rim = (1.0 - smoothstep(0.0, 0.075 * size, far)) * max(-next, 0.0);
    bend += to * rim * 0.9;
    worn = max(worn, rim);
    // Between two that are level there is only a line, and not everywhere.
    shade = max(shade, (1.0 - smoothstep(0.004, 0.022, far / size)) * open * (next == 0.0 ? 0.45 : 0.8));
  }
  // One size of blocks: straight joints in three directions, the upright ones set off from bed to bed, each block
  // at a depth of its own and leaning a little. line: how much of the hairlines is wide enough to be drawn.
  void broken(vec3 p, vec3 face, vec3 size, float amount, float line, float grime, inout vec3 col, inout vec3 n, inout float ao) {
    p.xz = mat2(0.86, 0.51, -0.51, 0.86) * p.xz; // the joints do not run along the grid
    vec3 f = vec3(0.86 * face.x - 0.51 * face.z, face.y, 0.51 * face.x + 0.86 * face.z);
    vec3 q = p / size, id, near, side, mid;
    joints(q.y, 3.0, id.y, near.y, side.y, mid.y);
    float set = blockHash(vec3(id.y + 40.0, 5.0, 11.0)).x * 7.0;
    joints(q.x + set, id.y, id.x, near.x, side.x, mid.x);
    joints(q.z + set * 1.7, id.y + 31.0, id.z, near.z, side.z, mid.z);
    float own = standsOut(id), up = id.y + side.y, set2 = blockHash(vec3(up + 40.0, 5.0, 11.0)).x * 7.0, k, l, m;
    vec3 over = vec3(0.0, up, 0.0);
    joints(q.x + set2, up, over.x, k, l, m);
    joints(q.z + set2 * 1.7, up + 31.0, over.z, k, l, m);
    // Metres to an edge along the face: one that lies in the face itself would else blot it black.
    vec3 lies = size / max(sqrt(max(1.0 - f * f, 0.0)), vec3(0.03)), along = near * lies, room = mid * lies;
    float open = smoothstep(0.40, 0.62, grime) * line, shade = 0.0, worn = 0.0;
    vec3 bend = vec3(0.0);
    edgeOf(standsOut(vec3(id.x + side.x, id.yz)) - own, along.x, room.x, vec3(side.x, 0.0, 0.0), 0.0, size.y, open, bend, shade, worn);
    edgeOf(standsOut(vec3(id.xy, id.z + side.z)) - own, along.z, room.z, vec3(0.0, 0.0, side.z), 0.0, size.y, open, bend, shade, worn);
    edgeOf(standsOut(over) - own, along.y, room.y, vec3(0.0, side.y, 0.0), step(0.0, side.y), size.y, open, bend, shade, worn);
    vec3 r = blockHash(id + 17.0);
    bend += (r - 0.5) * vec3(0.42, 0.26, 0.42);
    bend.xz = mat2(0.86, -0.51, 0.51, 0.86) * bend.xz;
    bend -= n * dot(bend, n);
    n = normalize(n + bend * amount);
    col *= mix(1.0, mix(0.86, 1.12, r.y) * (1.0 + 0.22 * worn) * (1.0 - 0.62 * shade), amount);
    ao *= 1.0 - shade * 0.75 * amount;
  }
  // Beds roll and dip across the land: at which height of the pile a point is.
  float bedLevel(vec3 p) {
    float roll = (texture(uNoiseTexture, p * vec3(0.011, 0.004, 0.011)).b - 0.5) * 7.0;
    return p.y + roll + p.x * 0.07 - p.z * 0.045;
  }
  // Colour of the bed against the scan's own: slate, grey, buff.
  vec3 bedTone(vec3 p, float y, float hard) {
    float kind = texture(uNoiseTexture, vec3(y * 0.023, 0.71, p.x * 0.003)).g;
    return mix(vec3(0.50, 0.49, 0.47), vec3(0.74, 0.67, 0.56), smoothstep(0.38, 0.62, kind)) * mix(0.72, 1.12, hard);
  }
  // Water stains run down from the ledges.
  float rockStain(vec3 p) { return smoothstep(0.52, 0.70, texture(uNoiseTexture, vec3(p.x * 0.21, p.y * 0.018, p.z * 0.21)).b); }
`;
