/**
 * The air round a fire, worked out: gas that burns, heats up, climbs, draws fresh air in at its foot, rolls up at its
 * edges, leans in the wind, and goes round what stands in its way.
 *
 * The usual way for smoke in pictures (Stam's stable fluids; GPU Gems 3, chapter 30): everything is carried along the
 * wind of a moment ago, heat pushes up, then pressure takes out whatever would squeeze or tear the air. A box of cells
 * lies slice beside slice in a flat map, so it runs wherever a picture can be drawn into a map, not only on WebGPU.
 *
 * Maps, one texel per cell:
 *   wind: metres a second (x, y, z), how fast it turns there
 *   gas: heat (1 = a flame's), gas not burnt yet (1 = fresh from the coals), smoke, steam
 *   press: pressure, what is squeezed, 1 = solid
 */
export interface AirGrid { nx: number; ny: number; nz: number; /** Slices side by side in the map. */ across: number; /** Metres per cell. */ cell: number }
export const MOST_BURNERS = 6;
export const MOST_PUSHERS = 6;
/** Columns each way of the map of what is solid. */
export const LAND = 24;

const common = (g: AirGrid) => /* glsl */ `
  precision highp float;
  vec4 airCell(sampler2D map, ivec3 c) { return texelFetch(map, ivec2((c.z % ${g.across}) * ${g.nx} + c.x, (c.z / ${g.across}) * ${g.ny} + c.y), 0); }
  // p in cells, a cell's middle at .5
  vec4 airAt(sampler2D map, vec3 p) {
    float z = clamp(p.z - 0.5, 0.0, ${g.nz - 1}.0), z0 = floor(z), z1 = min(z0 + 1.0, ${g.nz - 1}.0);
    vec2 in1 = clamp(p.xy, vec2(0.5), vec2(${g.nx}.0 - 0.5, ${g.ny}.0 - 0.5)), whole = vec2(${g.nx * g.across}.0, ${g.ny * Math.ceil(g.nz / g.across)}.0);
    vec2 a = vec2(mod(z0, ${g.across}.0) * ${g.nx}.0, floor(z0 / ${g.across}.0) * ${g.ny}.0), b = vec2(mod(z1, ${g.across}.0) * ${g.nx}.0, floor(z1 / ${g.across}.0) * ${g.ny}.0);
    return mix(textureLod(map, (a + in1) / whole, 0.0), textureLod(map, (b + in1) / whole, 0.0), z - z0);
  }
`;
export const AIR_READ = common;

const pass = (g: AirGrid) => /* glsl */ `
  ${common(g)}
  varying vec2 vUv;
  const ivec3 MOST = ivec3(${g.nx - 1}, ${g.ny - 1}, ${g.nz - 1});
  ivec3 here() {
    ivec2 p = ivec2(floor(vUv * vec2(${g.nx * g.across}.0, ${g.ny * Math.ceil(g.nz / g.across)}.0)));
    return ivec3(p.x % ${g.nx}, p.y % ${g.ny}, (p.y / ${g.ny}) * ${g.across} + p.x / ${g.nx});
  }
  float solidAt(sampler2D land, ivec3 c) {
    vec4 l = texelFetch(land, ivec2(c.x * ${LAND} / ${g.nx}, c.z * ${LAND} / ${g.nz}), 0);
    float y = (float(c.y) + 0.5) * ${g.cell.toFixed(4)};
    return y < l.x || (y > l.y && y < l.z) ? 1.0 : 0.0;
  }
`;

/** Carried along, pushed up by heat, stirred, blown at from outside, parted by bodies. */
export const windPass = (g: AirGrid) => /* glsl */ `
  ${pass(g)}
  uniform sampler2D uWind, uGas, uLand;
  uniform highp sampler3D uNoiseTexture;
  uniform vec4 uStep;    // seconds, 1: begin anew, time, how hard heat climbs
  uniform vec3 uBreeze;  // the wind outside (m/s)
  uniform vec4 uPusher[${MOST_PUSHERS}];   // place (cells), radius (cells)
  uniform vec4 uPushing[${MOST_PUSHERS}];  // its speed (m/s), half its height (cells)
  uniform float uPushers;
  void main() {
    ivec3 c = here();
    float dt = uStep.x;
    // The ground holds the wind back.
    vec3 breeze = uBreeze * smoothstep(-0.5, 2.0, (float(c.y) + 0.5) * ${g.cell.toFixed(4)});
    if (uStep.y > 0.5) { gl_FragColor = vec4(breeze, 0.0); return; }
    if (solidAt(uLand, c) > 0.5) { gl_FragColor = vec4(0.0); return; }
    vec3 p = vec3(c) + 0.5;
    vec3 v = airAt(uWind, p).xyz;
    vec3 mid = p - v * dt * ${(0.5 / g.cell).toFixed(4)};
    vec3 from = p - airAt(uWind, mid).xyz * dt * ${(1 / g.cell).toFixed(4)};
    vec3 w = airAt(uWind, from).xyz;
    vec3 off = max(max(-from, from - vec3(${g.nx}.0, ${g.ny}.0, ${g.nz}.0)), 0.0);
    // What comes in from outside is the wind.
    w = mix(w, breeze, clamp(max(off.x, off.z) * 2.0, 0.0, 1.0));

    vec4 gas = airAt(uGas, p);
    w.y += dt * (uStep.w * gas.x + 7.0 * gas.w - 0.25 * gas.z);

    // Cells blur the small eddies away: give them back what they lost (vorticity confinement).
    ivec3 q = ivec3(floor(p));
    vec4 l = airCell(uWind, max(q - ivec3(1, 0, 0), ivec3(0))), r = airCell(uWind, min(q + ivec3(1, 0, 0), MOST));
    vec4 d = airCell(uWind, max(q - ivec3(0, 1, 0), ivec3(0))), u = airCell(uWind, min(q + ivec3(0, 1, 0), MOST));
    vec4 b = airCell(uWind, max(q - ivec3(0, 0, 1), ivec3(0))), f = airCell(uWind, min(q + ivec3(0, 0, 1), MOST));
    vec3 turn = 0.5 * vec3((u.z - d.z) - (f.y - b.y), (f.x - b.x) - (r.z - l.z), (r.y - l.y) - (u.x - d.x));
    vec3 to = vec3(r.w - l.w, u.w - d.w, f.w - b.w);
    w += dt * 9.0 * cross(to / (length(to) + 0.02), turn);

    // Fire is never even: small gusts of its own where it is hot.
    vec3 at = p * ${(g.cell * 1.9).toFixed(4)} - vec3(0.0, uStep.z * 0.8, 0.0);
    vec3 gust = textureLod(uNoiseTexture, at, 0.0).xyz + textureLod(uNoiseTexture, at.zxy * 2.3 + 0.37, 0.0).yzx - 1.0;
    w += dt * gust * vec3(26.0, 8.0, 26.0) * smoothstep(0.02, 0.4, gas.x);

    vec2 side = min(vec2(p.x, p.z), vec2(${g.nx}.0 - p.x, ${g.nz}.0 - p.z));
    float rim = 1.0 - smoothstep(0.0, 5.0, min(side.x, side.y));
    w = mix(w, breeze, 1.0 - exp(-dt * (0.35 + 8.0 * rim)));

    for (int i = 0; i < ${MOST_PUSHERS}; i++) {
      if (float(i) < uPushers) {
        vec3 a = p - uPusher[i].xyz;
        a.y -= clamp(a.y, -uPushing[i].w, uPushing[i].w);
        // It drags the air about it along, further out the less.
        w = mix(w, uPushing[i].xyz, 1.0 - exp(-dt * 9.0 * (1.0 - smoothstep(uPusher[i].w, uPusher[i].w * 4.0, length(a)))));
        // A little ahead of the skin air is on the move already.
        w = mix(w, uPushing[i].xyz, 1.0 - smoothstep(uPusher[i].w * 0.8, uPusher[i].w * 1.5 + 1.0, length(a)));
      }
    }
    gl_FragColor = vec4(clamp(w, vec3(-9.0), vec3(9.0)), 0.0);
  }
`;

/** What burns: carried along, burnt up, cooled down; the coals give off more. */
export const gasPass = (g: AirGrid) => /* glsl */ `
  ${pass(g)}
  uniform sampler2D uWind, uGas, uLand;
  uniform highp sampler3D uNoiseTexture;
  uniform vec4 uStep;
  uniform vec4 uBurner[${MOST_BURNERS}];  // place, radius (cells)
  uniform vec4 uGives[${MOST_BURNERS}];   // gas, smoke, steam, flatness (1 a ball, 3 a disc)
  uniform float uBurners;
  uniform float uBurnt;                   // share of the gas burnt in a second
  void main() {
    ivec3 c = here();
    float dt = uStep.x;
    if (uStep.y > 0.5 || solidAt(uLand, c) > 0.5) { gl_FragColor = vec4(0.0); return; }
    vec3 p = vec3(c) + 0.5;
    vec3 mid = p - airAt(uWind, p).xyz * dt * ${(0.5 / g.cell).toFixed(4)};
    vec3 from = p - airAt(uWind, mid).xyz * dt * ${(1 / g.cell).toFixed(4)};
    vec4 s = airAt(uGas, from);
    vec3 off = max(max(-from, from - vec3(${g.nx}.0, ${g.ny}.0, ${g.nz}.0)), 0.0);
    s *= 1.0 - clamp(max(off.x, max(off.y, off.z)) * 2.0, 0.0, 1.0);

    float burns = min(s.y, dt * uBurnt * smoothstep(0.0, 0.12, s.x));
    s.y -= burns;
    s.x += burns * 1.9;
    s.z += burns * 0.34;
    // Glowing soot loses its heat fast, warm air slowly.
    s.x *= exp(-dt * (0.45 + 2.6 * s.x * s.x));
    s.z *= exp(-dt * 0.12);
    s.w *= exp(-dt * 0.55);

    for (int i = 0; i < ${MOST_BURNERS}; i++) {
      if (float(i) < uBurners) {
        vec3 a = p - uBurner[i].xyz;
        a.y *= uGives[i].w;
        float in1 = 1.0 - smoothstep(0.55, 1.0, length(a) / uBurner[i].w);
        if (in1 > 0.0) {
          // Gas leaves the wood here now and there then.
          vec3 k = vec3(p.x, 0.0, p.z) * ${(g.cell * 1.5).toFixed(4)} + vec3(float(i) * 0.31, uStep.z * 0.20, 0.0);
          float n = textureLod(uNoiseTexture, k, 0.0).r * 0.6 + textureLod(uNoiseTexture, k * 2.7 + 0.2, 0.0).g * 0.4;
          float much = in1 * smoothstep(0.47, 0.60, n);
          s.y = max(s.y, uGives[i].x * much);
          s.x = max(s.x, min(uGives[i].x, 1.0) * in1 * 0.75);
          s.z = max(s.z, uGives[i].y * in1);
          s.w = max(s.w, uGives[i].z * much);
        }
      }
    }
    gl_FragColor = clamp(s, 0.0, 2.0);
  }
`;

const NEIGHBOURS = /* glsl */ `
    vec4 l = airCell(uPress, max(c - ivec3(1, 0, 0), ivec3(0))), r = airCell(uPress, min(c + ivec3(1, 0, 0), MOST));
    vec4 d = airCell(uPress, max(c - ivec3(0, 1, 0), ivec3(0))), u = airCell(uPress, min(c + ivec3(0, 1, 0), MOST));
    vec4 b = airCell(uPress, max(c - ivec3(0, 0, 1), ivec3(0))), f = airCell(uPress, min(c + ivec3(0, 0, 1), MOST));
    // Nothing goes into what is solid; at the open sides the pressure is that of the air outside.
    float pl = c.x == 0 ? 0.0 : mix(l.x, own.x, l.z), pr = c.x == MOST.x ? 0.0 : mix(r.x, own.x, r.z);
    float pd = c.y == 0 ? own.x : mix(d.x, own.x, d.z), pu = c.y == MOST.y ? 0.0 : mix(u.x, own.x, u.z);
    float pb = c.z == 0 ? 0.0 : mix(b.x, own.x, b.z), pf = c.z == MOST.z ? 0.0 : mix(f.x, own.x, f.z);
`;

/** Where is it squeezed? And the first step to its pressure, from the last frame's. */
export const squeezePass = (g: AirGrid) => /* glsl */ `
  ${pass(g)}
  uniform sampler2D uWind, uPress, uLand, uGas;
  uniform vec4 uStep;
  void main() {
    ivec3 c = here();
    vec4 own = uStep.y > 0.5 ? vec4(0.0) : airCell(uPress, c);
    float s = solidAt(uLand, c);
    vec3 v = airCell(uWind, c).xyz;
    float squeezed = 0.5 * (airCell(uWind, min(c + ivec3(1, 0, 0), MOST)).x - airCell(uWind, max(c - ivec3(1, 0, 0), ivec3(0))).x
      + airCell(uWind, min(c + ivec3(0, 1, 0), MOST)).y - (c.y == 0 ? 0.0 : airCell(uWind, c - ivec3(0, 1, 0)).y)
      + airCell(uWind, min(c + ivec3(0, 0, 1), MOST)).z - airCell(uWind, max(c - ivec3(0, 0, 1), ivec3(0))).z);
    // Burning gas swells.
    vec4 gas = airCell(uGas, c);
    squeezed -= 0.10 * min(gas.y, 1.0) * smoothstep(0.1, 0.5, gas.x);
    gl_FragColor = vec4(own.x * 0.9, squeezed, s, 1.0);
  }
`;
export const pressPass = (g: AirGrid) => /* glsl */ `
  ${pass(g)}
  uniform sampler2D uPress;
  void main() {
    ivec3 c = here();
    vec4 own = airCell(uPress, c);
    ${NEIGHBOURS}
    gl_FragColor = vec4((pl + pr + pd + pu + pb + pf - own.y) / 6.0, own.y, own.z, 1.0);
  }
`;
/** The wind without what the pressure pushes back, and how fast it turns. */
export const freePass = (g: AirGrid) => /* glsl */ `
  ${pass(g)}
  uniform sampler2D uWind, uPress;
  void main() {
    ivec3 c = here();
    vec4 own = airCell(uPress, c);
    ${NEIGHBOURS}
    vec3 vl = airCell(uWind, max(c - ivec3(1, 0, 0), ivec3(0))).xyz, vr = airCell(uWind, min(c + ivec3(1, 0, 0), MOST)).xyz;
    vec3 vd = airCell(uWind, max(c - ivec3(0, 1, 0), ivec3(0))).xyz, vu = airCell(uWind, min(c + ivec3(0, 1, 0), MOST)).xyz;
    vec3 vb = airCell(uWind, max(c - ivec3(0, 0, 1), ivec3(0))).xyz, vf = airCell(uWind, min(c + ivec3(0, 0, 1), MOST)).xyz;
    vec3 turn = 0.5 * vec3((vu.z - vd.z) - (vf.y - vb.y), (vf.x - vb.x) - (vr.z - vl.z), (vr.y - vl.y) - (vu.x - vd.x));
    vec3 v = airCell(uWind, c).xyz - 0.5 * vec3(pr - pl, pu - pd, pf - pb);
    // Along a wall it may slide, not go in.
    if (l.z > 0.5) v.x = max(v.x, 0.0);
    if (r.z > 0.5) v.x = min(v.x, 0.0);
    if (d.z > 0.5 || c.y == 0) v.y = max(v.y, 0.0);
    if (u.z > 0.5) v.y = min(v.y, 0.0);
    if (b.z > 0.5) v.z = max(v.z, 0.0);
    if (f.z > 0.5) v.z = min(v.z, 0.0);
    gl_FragColor = vec4(v * (1.0 - own.z), length(turn));
  }
`;

/** Sparks: one texel each, its place in the box (m) and how long it still glows (s). They go where the gas goes. */
export const SPARKS = 48;
export const sparkPass = (g: AirGrid) => /* glsl */ `
  ${common(g)}
  varying vec2 vUv;
  uniform sampler2D uSparks, uWind;
  uniform vec4 uStep;
  uniform vec4 uFrom;  // the fire (m in the box), how lively (0 none)
  float dice(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    float i = floor(vUv.x * ${SPARKS}.0), t = fract(uStep.z * 0.1731);
    vec4 s = texelFetch(uSparks, ivec2(int(i), 0), 0);
    float dt = uStep.x;
    if (uStep.y > 0.5) s = vec4(0.0, -9.0, 0.0, 0.0);
    s.w -= dt;
    if (s.w <= 0.0) {
      s = vec4(0.0, -9.0, 0.0, 0.0);
      if (dice(vec2(i, t)) < dt * 0.55 * uFrom.w) {
        float a = dice(vec2(i + 3.0, t)) * 6.283, r = 0.24 * sqrt(dice(vec2(i + 7.0, t)));
        s = vec4(uFrom.xyz + vec3(cos(a) * r, 0.05 + 0.2 * dice(vec2(i + 9.0, t)), sin(a) * r), 0.7 + 2.0 * dice(vec2(i + 11.0, t)));
      }
    } else {
      vec3 v = airAt(uWind, s.xyz * ${(1 / g.cell).toFixed(4)}).xyz;
      float own = i * 1.7 + uStep.z * (5.0 + 3.0 * dice(vec2(i, 0.5)));
      // Heavier than the gas, and each tumbles in its own way.
      s.xyz += dt * (v * 1.1 + vec3(sin(own), 0.35 * sin(own * 1.3) - 0.22, cos(own * 0.9)) * 0.35);
      vec3 size = vec3(${(g.nx * g.cell).toFixed(3)}, ${(g.ny * g.cell).toFixed(3)}, ${(g.nz * g.cell).toFixed(3)});
      if (min(min(s.x, s.z), min(size.x - s.x, size.z - s.z)) < 0.0 || s.y > size.y) s.w = 0.0;
    }
    gl_FragColor = s;
  }
`;

/** The picture: along each line of sight through the box, from the eye on. */
export const LOOK_VERT = /* glsl */ `
  varying vec3 vAt;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vAt = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
export const lookFrag = (g: AirGrid, steps: number) => /* glsl */ `
  ${common(g)}
  varying vec3 vAt;
  uniform sampler2D uGas;
  uniform sampler2D uBehindDepth;
  uniform float uHasBehind;
  uniform vec2 uNearFar;
  uniform highp sampler3D uNoiseTexture;
  uniform vec3 uCorner;     // the box's corner in the world
  uniform vec4 uGlow;       // the fire (m in the box), how bright it is
  uniform vec3 uSkyLight;
  uniform vec3 uKeyLight;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform float uDay;
  uniform float uShare;
  uniform float uTick;
  void main() {
    vec3 size = vec3(${(g.nx * g.cell).toFixed(3)}, ${(g.ny * g.cell).toFixed(3)}, ${(g.nz * g.cell).toFixed(3)});
    vec3 way = normalize(vAt - cameraPosition), eye = cameraPosition - uCorner;
    vec3 safe = vec3(abs(way.x) < 0.0001 ? 0.0001 : way.x, abs(way.y) < 0.0001 ? 0.0001 : way.y, abs(way.z) < 0.0001 ? 0.0001 : way.z);
    vec3 a = -eye / safe, b = (size - eye) / safe, near = min(a, b), far = max(a, b);
    float t = max(max(near.x, max(near.y, near.z)), 0.05), end = min(far.x, min(far.y, far.z));
    if (uHasBehind > 0.5) {
      float z = texelFetch(uBehindDepth, ivec2(gl_FragCoord.xy), 0).r;
      float deep = uNearFar.x * uNearFar.y / (uNearFar.y - z * (uNearFar.y - uNearFar.x));
      vec3 ahead = -vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
      end = min(end, deep / max(dot(way, ahead), 0.05));
    }
    if (end <= t) discard;
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(uTick, 32.0), vec2(0.06711056, 0.00583715))));
    float fine = ${(g.cell * 0.38).toFixed(4)}, wide = max(${(g.cell * 2.6).toFixed(4)}, (end - t) / ${(steps * 0.6).toFixed(1)}), go = fine;
    t += grain * fine * 1.5;
    vec3 light = vec3(0.0);
    float clear = 1.0;
    float phase = 0.55 + 0.9 * pow(max(dot(way, uSunDir), 0.0), 6.0);
    for (int i = 0; i < ${steps}; i++) {
      if (t < end && clear > 0.02) {
        vec3 p = eye + way * t;
        vec4 s = airAt(uGas, p * ${(1 / g.cell).toFixed(4)});
        go = wide;
        if (s.y > 0.015 || s.x > 0.10) {
          go = fine;
          // The cells are coarse; what tears at the flame between them climbs with it.
          vec3 k = p * vec3(1.5, 0.52, 1.5) * ${(0.04 / g.cell).toFixed(3)} - vec3(0.0, uTime * 1.05, 0.0);
          // A slow sway bends the tongues; then big rents, small ones, and frayed edges.
          k.xz += (textureLod(uNoiseTexture, p * 0.55 - vec3(0.0, uTime * 0.5, 0.0), 0.0).rg - 0.5) * 0.30;
          float torn = textureLod(uNoiseTexture, k, 0.0).r * 0.56 + textureLod(uNoiseTexture, k.zyx * 2.1 + 0.41, 0.0).g * 0.30 + textureLod(uNoiseTexture, k * 2.7 + 0.17, 0.0).b * 0.14;
          float q = s.y * 1.15 - 0.10 - (torn - ${g.cell < 0.03 ? '0.35) * 6.8' : '0.41) * 4.4'} * smoothstep(0.0, 0.3, s.y);
          float body = smoothstep(0.03, 0.09, q) * smoothstep(0.05, 0.22, s.x);
          if (body > 0.001) {
            float hot = clamp(q * ${g.cell < 0.03 ? '0.55 + 0.02' : '0.80 + 0.06'}, 0.0, 1.0);
            vec3 col = mix(vec3(0.85, 0.045, 0.0005), vec3(1.0, 0.17, 0.002), smoothstep(0.0, 0.30, hot));
            col = mix(col, vec3(1.0, 0.40, 0.012), smoothstep(0.22, 0.58, hot));
            col = mix(col, vec3(1.0, 0.64, 0.085), smoothstep(0.52, 0.95, hot));
            // A sheet of glowing soot, thin enough to see the next through it; its heart is many times as bright as its edge.
            float hides = 1.0 - exp(-body * 42.0 * go);
            light += clear * hides * col * mix(0.42, 2.5, hot * hot) * uDay;
            clear *= 1.0 - hides;
          }
        }
        float thick = s.z * 1.45 + s.w * 1.7;
        if (thick > 0.004) {
          vec3 k = p * 1.7 - vec3(0.0, uTime * 0.35, 0.0);
          float wisp = textureLod(uNoiseTexture, k, 0.0).g * 0.65 + textureLod(uNoiseTexture, k.yzx * 2.9, 0.0).r * 0.35;
          thick *= smoothstep(0.25, 0.75, wisp) * 1.6;
          vec3 rim = min(p, size - p);
          thick *= smoothstep(0.0, 0.45, min(rim.x, rim.z)) * smoothstep(0.0, 0.8, rim.y > size.y ? 0.0 : (size.y - p.y) * 0.55);
          float hides = 1.0 - exp(-thick * go);
          vec3 off = p - uGlow.xyz;
          // Lit by the sky, by the sun through it, and from below by the fire.
          vec3 lit = mix(vec3(0.50, 0.50, 0.49), vec3(0.74), clamp(s.w * 3.0, 0.0, 1.0)) * (uSkyLight + uKeyLight * phase * 0.30) + vec3(1.0, 0.36, 0.07) * uGlow.w * 0.20 / (0.25 + dot(off, off));
          light += clear * hides * lit;
          clear *= 1.0 - hides;
        }
        t += go;
      }
    }
    float hidden = (1.0 - clear) * uShare;
    if (hidden < 0.003) discard;
    gl_FragColor = vec4(light * uShare, hidden);
  }
`;

export const SPARK_VERT = (g: AirGrid) => /* glsl */ `
  uniform sampler2D uSparks, uWind;
  uniform vec3 uCorner;
  attribute float aWhich;
  varying float vGlows;
  varying vec2 vOff;
  ${common(g)}
  void main() {
    vec4 s = texelFetch(uSparks, ivec2(int(aWhich), 0), 0);
    vec3 v = airAt(uWind, s.xyz * ${(1 / g.cell).toFixed(4)}).xyz;
    vec4 a = viewMatrix * vec4(uCorner + s.xyz, 1.0), b = viewMatrix * vec4(uCorner + s.xyz - v * 0.016, 1.0);
    vec2 along = a.xy - b.xy;
    float far1 = max(-a.z, 0.1), girth = max(0.0022, far1 * 0.0009), long1 = length(along);
    along = long1 > 0.0001 ? along / long1 : vec2(0.0, 1.0);
    vec4 m = mix(b, a, position.y + 0.5);
    m.xy += (vec2(-along.y, along.x) * position.x + along * position.y) * 2.0 * girth;
    vOff = position.xy * 2.0;
    vGlows = s.w > 0.0 ? smoothstep(0.0, 0.5, s.w) : 0.0;
    gl_Position = s.w > 0.0 ? projectionMatrix * m : vec4(0.0, 0.0, -2.0, 1.0);
  }
`;
export const SPARK_FRAG = /* glsl */ `
  varying float vGlows;
  varying vec2 vOff;
  uniform float uDay;
  uniform float uShare;
  void main() {
    float a = (1.0 - smoothstep(0.35, 1.0, abs(vOff.x))) * (1.0 - smoothstep(0.7, 1.0, abs(vOff.y))) * vGlows * uShare;
    if (a < 0.01) discard;
    gl_FragColor = vec4(mix(vec3(1.0, 0.16, 0.01), vec3(1.0, 0.50, 0.11), vGlows) * a * 3.2 * uDay, a);
  }
`;
