import { AIR_BLOCK_GLSL } from '@core/render/airBlock';
import { STANDS_GLSL } from '@features/terrain/logic/standing';
import { GROUND_ATLAS_GLSL } from '@features/terrain/logic/groundAtlas';
import { SNOW_ON_GLSL, WINTER_GLSL } from '@features/terrain/logic/winterMap';
/**
 * How everything that is picked up, carried or built with looks: wood, stone,
 * flint and cord, on photo scans (their values come from scans.ts). One text
 * per material for every place it is seen: in the hand, lying about, thrown,
 * nailed to a wall.
 */

/** Values every scanned surface hands on, and the tilt its relief gives the light. */
const SURFACE_VARYINGS = /* glsl */ `
  varying vec3 vAt;      // place in the world
  varying vec3 vFacing;  // which way it faces there
  varying vec3 vOwn;     // place on the thing itself, in metres
  varying vec3 vCut;     // which way it faces on the thing itself
  varying float vSeed;
`;

const SURFACE_FRAGMENT = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D uNoiseTexture;
  uniform float uRain;
  ${SURFACE_VARYINGS}
  // A slope read off a flat picture laid over the surface by the mapping m, turned into the world.
  vec3 tilt(vec2 m, vec2 slope) {
    vec2 gx = dFdx(m), gy = dFdy(m);
    vec3 p1 = dFdx(vAt), p2 = dFdy(vAt);
    vec3 T = p1 * gy.y - p2 * gx.y;
    vec3 B = p2 * gx.x - p1 * gy.x;
    float det = gx.x * gy.y - gx.y * gy.x;
    float most = max(dot(T, T), dot(B, B));
    vec3 lean = vec3(0.0);
    if (most > 1e-20 && abs(det) > 1e-14) lean = (T * slope.x + B * slope.y) * inversesqrt(most) * sign(det);
    return lean;
  }
`;

const SCAN_UNIFORMS = /* glsl */ `
  uniform sampler2D uScanColor;
  uniform sampler2D uScanSurface;
  uniform vec2 uScanSize;
  uniform float uRelief;
  uniform vec3 uTint;
`;

/** Metres from the eye within which sticks and small stones lie about; over the last third they get smaller, each in its own time. */
export const SMALL_THINGS = 62;
const SMALL_GLSL = /* glsl */ `
  ${AIR_BLOCK_GLSL}
  float smallAt(vec2 xz, float seed) { float d = distance(xz, airEye.xz) + fract(seed * 7.77) * 10.0; return 1.0 - smoothstep(${SMALL_THINGS - 20}.0, ${SMALL_THINGS}.0, d); }
`;

/** Moves a thing lying on the ground to its place: up is the ground's own way up. */
const LAY_GLSL = /* glsl */ `
  mat3 groundFrame(vec3 n) {
    vec3 up = normalize(n);
    vec3 helper = abs(up.y) > 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
    vec3 tangent = normalize(cross(helper, up));
    // tangent x up keeps the basis right-handed. cross(up, tangent)
    // mirrored every instance: inside-out stones that read as dark holes.
    return mat3(tangent, up, cross(tangent, up));
  }
  mat3 turnY(float a) {
    float c = cos(a);
    float s = sin(a);
    return mat3(c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c);
  }
  mat4 placing() {
    #ifdef USE_INSTANCING
      return modelMatrix * instanceMatrix;
    #else
      return modelMatrix;
    #endif
  }
  // How large the thing is drawn: lengths on it, times this, are metres.
  vec3 drawnSize() { mat4 m = placing(); return vec3(length(m[0].xyz), length(m[1].xyz), length(m[2].xyz)); }
  // Which way it faces in the world, also when it is drawn longer than wide.
  vec3 facing(vec3 n) { vec3 s = drawnSize(); return normalize(mat3(placing()) * (n / max(s * s, vec3(1e-8)))); }
  float chance(float seed, float k) { return fract(sin(seed * k + k) * 43758.5453); }
`;

export const STICK_SHADER = {
  vertex: /* glsl */ `
    attribute vec3 aInstancePos;
    attribute vec3 aInstanceNormal;
    attribute float aSeed;
    uniform float uSeed;
    ${SMALL_GLSL}
    uniform bool uInstancing;
    // 1 = turn each piece a random amount about its length (round sticks and
    // logs); 0 = keep it square (planks: a turned board left its bark edge
    // and collider behind).
    uniform float uSpin;
    ${SURFACE_VARYINGS}
    ${LAY_GLSL}
    void main() {
        float seed = uInstancing ? aSeed : uSeed;
        vSeed = seed;
        mat3 turn = turnY(uSpin * fract(sin(seed * 12.9898 + 78.233) * 43758.5453) * 6.28318);
        vec3 pos = position;
        vec3 n = normal;
        if (uInstancing) {
            mat3 lie = mat3(1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, -1.0, 0.0);
            float len = 0.80 + fract(seed * 43.1) * 0.40;
            float radius = 0.035 + fract(seed * 31.7) * 0.020;
            vec3 size = vec3(radius, len, radius);
            vOwn = position * size;
            mat3 frame = groundFrame(aInstanceNormal);
            // Rest on the ground (lifted by about its radius).
            pos = aInstancePos + frame * vec3(0.0, radius * 0.7, 0.0) + frame * (turn * (lie * vOwn)) * smallAt(aInstancePos.xz, seed);
            vCut = normalize(normal / size);
            n = frame * (turn * (lie * vCut));
        } else {
            vOwn = position * drawnSize();
            vCut = normalize(normal / max(drawnSize(), vec3(1e-6)));
            pos = turn * position;
            n = turn * normal;
        }
        csm_Position = pos;
        csm_Normal = normalize(n);
        vAt = (placing() * vec4(pos, 1.0)).xyz;
        vFacing = facing(csm_Normal);
    }
  `,
  fragment: /* glsl */ `
    ${SURFACE_FRAGMENT}
    ${SCAN_UNIFORMS}
    uniform float uWorn;
    uniform float uAged;
    uniform vec3 uBurnt;
    uniform float uTime;
    uniform vec2 uPith;
    // Each strip of the picture from another place along the board.
    vec2 strip(vec2 m) { return vec2(m.x, m.y + fract(sin(floor(m.x) * 41.3 + vSeed * 3.7) * 143.7) * 2.0); }
    // 1 at the edges of a strip, 0 in its middle.
    float seamAt(float x) { return smoothstep(0.22, 0.42, abs(fract(x) - 0.5)); }
    void main() {
        vec3 geo = normalize(vFacing) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 cut = normalize(vCut);
        // The grain runs along y. Two pictures, one for each side a board has; round wood melts them together.
        vec2 shift = vec2(fract(vSeed * 0.731), fract(vSeed * 0.317));
        vec2 ma = vOwn.zy / uScanSize + shift;
        vec2 mb = vOwn.xy / uScanSize + shift.yx;
        float wa = pow(abs(cut.x) + 1e-4, 5.0);
        float wb = pow(abs(cut.z) + 1e-4, 5.0);
        float sum = wa + wb;
        wa /= sum;
        wb /= sum;
        // The scanned board is a hand wide. Across a wider one, strips from
        // elsewhere along it melt into each other (mirrored side by side, every
        // knot was a pair). Bark is wide enough: it keeps to the first picture.
        float strips = step(uScanSize.x, 0.2);
        vec2 na = strip(ma + vec2(0.5, 0.41)), nb = strip(mb + vec2(0.5, 0.41));
        float ka = strips * seamAt(ma.x), kb = strips * seamAt(mb.x);
        ma = mix(ma, strip(ma), strips);
        mb = mix(mb, strip(mb), strips);
        vec3 col = (mix(texture(uScanColor, ma).rgb, texture(uScanColor, na).rgb, ka) * wa + mix(texture(uScanColor, mb).rgb, texture(uScanColor, nb).rgb, kb) * wb) * uTint;
        vec3 sa = mix(texture(uScanSurface, ma).rgb, texture(uScanSurface, na).rgb, ka);
        vec3 sb = mix(texture(uScanSurface, mb).rgb, texture(uScanSurface, nb).rgb, kb);
        float rough = sa.b * wa + sb.b * wb;
        vec3 lean = tilt(ma, sa.xy * 2.0 - 1.0) * wa + tilt(mb, sb.xy * 2.0 - 1.0) * wb;
        float broad = texture(uNoiseTexture, vOwn * 1.7 + vSeed * 0.13).r;
        float fine = texture(uNoiseTexture, vOwn * 14.0 + vSeed * 0.29).g;
        col *= mix(0.78, 1.2, broad);

        // Built with: no two pieces are alike, some still warm, some gone silver in the weather. Drying opens long cracks along the
        // grain, and what faces down keeps the damp and the dirt.
        float own = fract(sin(vSeed * 7.13 + 7.13) * 43758.5453), silver = clamp(fract(sin(vSeed * 3.71 + 3.71) * 43758.5453) * 0.75 + (broad - 0.4) * 0.8, 0.0, 1.0);
        float grey = dot(col, vec3(0.30, 0.55, 0.15));
        vec3 aged = mix(col * vec3(1.10, 0.95, 0.76), mix(col, vec3(grey) * vec3(1.04, 1.0, 0.94), 0.8), silver) * mix(0.66, 1.18, own);
        float drift = texture(uNoiseTexture, vec3(vOwn.x * 9.0, vOwn.y * 0.45, vOwn.z * 9.0) + vSeed * 0.37).g;
        float cracked = texture(uNoiseTexture, vOwn * vec3(1.6, 0.7, 1.6) + vSeed * 0.61).b;
        float wide = 0.014 * smoothstep(0.46, 0.62, cracked);
        float soft = max(fwidth(drift), 0.004);
        float split = (1.0 - smoothstep(wide, wide + soft, abs(drift - 0.5))) * smoothstep(0.001, 0.008, wide) * clamp(0.02 / soft, 0.0, 1.0);
        aged *= 1.0 - 0.72 * split;
        aged *= mix(0.55, 1.0, smoothstep(-0.95, 0.0, geo.y));
        col = mix(col, aged, uAged);

        // Sawn across: growth rings about the heart, a few cracks running out from it.
        float across = smoothstep(0.72, 0.86, abs(cut.y));
        vec2 q = vOwn.xz - uPith;
        float r = length(q) + (broad - 0.5) * 0.012;
        float ring = fract(r * 260.0 + fine * 0.35);
        float seen = 1.0 - smoothstep(0.35, 0.9, fwidth(r) * 260.0);
        float late = mix(0.4, smoothstep(0.35, 0.95, ring) * (1.0 - smoothstep(0.95, 1.0, ring)), seen);
        float spoke = atan(q.y, q.x + 1e-5);
        float crack = smoothstep(0.93, 1.0, sin(spoke * 3.0 + vSeed + fine * 1.4)) * smoothstep(0.004, 0.02, r);
        vec3 face = mix(vec3(0.175, 0.125, 0.078), vec3(0.085, 0.055, 0.031), late) * mix(0.82, 1.1, fine) * (1.0 - crack * 0.55);
        col = mix(col, face, across);
        rough = mix(rough, 0.92, across);

        // Where hands have held it: darker, smoother.
        float held = uWorn * smoothstep(-0.50, -0.38, vOwn.y) * (1.0 - smoothstep(-0.06, 0.10, vOwn.y));
        col *= mix(1.0, 0.66, held * mix(0.6, 1.0, broad));
        rough = mix(rough, rough * 0.68, held);

        // Burnt: black, cracked into small blocks, grey ash on some of them, fire still in the cracks.
        float burnt = smoothstep(uBurnt.x, uBurnt.y, vOwn.y + (broad - 0.5) * 0.05 + (fine - 0.5) * 0.03);
        float gape = 0.0;
        float swells = 0.0;
        csm_Emissive = vec3(0.0);
        if (burnt > 0.003) {
          // Char splits across the grain first, then along it: rows of little pillows, each row with its own steps.
          float round1 = atan(vOwn.z, vOwn.x + 1e-5) * max(length(vOwn.xz), 0.012);
          vec2 tile = mix(vec2(round1, vOwn.y), vOwn.xz, across) / (clamp(length(vOwn.xz) * 0.4, 0.007, 0.021) * vec2(1.0, 1.3)) + (vec2(broad, fine) - 0.5) * vec2(1.1, 0.7);
          float row = floor(tile.x);
          tile.y = tile.y * mix(0.75, 1.3, fract(sin(row * 17.3 + vSeed) * 437.5)) + fract(sin(row * 41.3 + vSeed * 3.1) * 143.7);
          vec2 in1 = abs(fract(tile) - 0.5) * 2.0;
          float own1 = fract(sin(dot(vec2(row, floor(tile.y)), vec2(12.99, 78.23))) * 43758.5);
          float rim = max(in1.x * 0.97, in1.y);
          gape = smoothstep(mix(0.72, 0.84, own1), 0.98, rim);
          swells = smoothstep(0.25, 1.0, rim);
          float ashy = smoothstep(0.50, 0.72, broad * 0.5 + own1 * 0.3 + 0.25 * geo.y) * (1.0 - gape);
          vec3 char1 = mix(vec3(0.016, 0.0145, 0.013) * mix(0.6, 1.9, own1), vec3(0.16, 0.15, 0.14) * mix(0.5, 1.2, fine), ashy * 0.55) * (1.0 - 0.9 * gape);
          col = mix(col, char1, burnt);
          rough = mix(rough, mix(0.74, 0.95, ashy), burnt);
          // Wood that lies in a fire (below 0) glows from under, where the coals are; the head of a torch all round.
          float glow = burnt * abs(uBurnt.z) * gape * smoothstep(0.50, 0.72, broad + 0.16 * max(-geo.y, 0.0)) * (uBurnt.z < 0.0 ? 1.0 - smoothstep(-0.55, 0.05, geo.y) : 1.0) * (0.65 + 0.35 * sin(uTime * 2.3 + broad * 30.0));
          csm_Emissive = vec3(1.0, 0.13, 0.008) * glow * 0.7;
        }

        col *= mix(1.0, 0.62, uRain * 0.8);
        csm_DiffuseColor = vec4(col, 1.0);
        csm_Roughness = clamp(mix(rough, 0.42, uRain * 0.6), 0.3, 1.0);
        vec3 N = normalize(geo + lean * uRelief * (1.0 - across) * mix(1.0, 0.55, held) * (1.0 - 0.7 * burnt));
        if (burnt > 0.003) {
          // The pillows round off toward their cracks (from how the picture itself runs over the wood).
          vec3 dx = dFdx(vAt), dy = dFdy(vAt);
          float h = -swells * 0.0045;
          vec3 r1 = cross(dy, N), r2 = cross(N, dx);
          float det = dot(dx, r1);
          N = normalize(max(abs(det), 1e-12) * N - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2) * burnt);
        }
        csm_FragNormal = normalize((viewMatrix * vec4(N, 0.0)).xyz);
    }
  `
};

/** A knapped flake. The scars are in its shape (ItemGeometry createShardGeometry); this is the glassy stone. */
export const SHARD_SHADER = {
  vertex: /* glsl */ `
    uniform float uSeed;
    ${SURFACE_VARYINGS}
    ${LAY_GLSL}
    void main() {
        vSeed = uSeed;
        vOwn = position * drawnSize();
        vCut = normal;
        csm_Position = position;
        csm_Normal = normal;
        vAt = (modelMatrix * vec4(position, 1.0)).xyz;
        vFacing = facing(normal);
    }
  `,
  fragment: /* glsl */ `
    ${SURFACE_FRAGMENT}
    ${SCAN_UNIFORMS}
    void main() {
        vec3 geo = normalize(vFacing);
        vec2 m = vOwn.xy / uScanSize + vec2(fract(vSeed * 0.731), fract(vSeed * 0.317));
        vec3 s = texture(uScanSurface, m).rgb;
        float broad = texture(uNoiseTexture, vOwn * 5.0 + vSeed * 0.13).r;
        float fine = texture(uNoiseTexture, vOwn * 34.0).g;
        vec3 col = texture(uScanColor, m).rgb * uTint * mix(0.62, 1.4, broad);
        // Paler flecks and bands, as flint grows them.
        col = mix(col, col * 1.7 + 0.006, smoothstep(0.60, 0.72, texture(uNoiseTexture, vOwn * vec3(9.0, 22.0, 9.0) + 2.0).b) * 0.45);
        // Light comes through where it is thin.
        float thin = 1.0 - smoothstep(0.0008, 0.0026, abs(vOwn.z));
        col += vec3(0.050, 0.036, 0.022) * thin;
        // The chalky rind it had in the ground, left on the butt.
        float rind = smoothstep(0.0, 0.012, -vOwn.y - 0.094 + (broad - 0.5) * 0.05);
        col = mix(col, vec3(0.20, 0.18, 0.145) * mix(0.75, 1.1, fine), rind);
        col *= mix(1.0, 0.75, uRain * 0.7);
        csm_DiffuseColor = vec4(col, 1.0);
        csm_Roughness = clamp(mix(mix(0.22, 0.36, fine), 0.95, rind), 0.2, 1.0);
        csm_Metalness = 0.0;
        vec3 N = normalize(geo + tilt(m, s.xy * 2.0 - 1.0) * mix(uRelief, 1.0, rind));
        csm_FragNormal = normalize((viewMatrix * vec4(N, 0.0)).xyz);
    }
  `
};

export const ROCK_SHADER = {
  vertex: /* glsl */ `
    attribute vec3 aInstancePos;
    attribute vec3 aInstanceNormal;
    attribute float aSeed;
    uniform float uSeed;
    uniform bool uInstancing;
    ${SMALL_GLSL}
    ${STANDS_GLSL}
    uniform float uVary; // 1: every stone its own size, proportions and turn
    varying vec3 vFoot; // height over its own underside, in stones; how deep in snow it lies; how far its ground has come (standing.ts)
    uniform float uEarthed;
    ${WINTER_GLSL}
    ${GROUND_ATLAS_GLSL}
    ${SURFACE_VARYINGS}
    ${LAY_GLSL}
    void main() {
        float seed = uInstancing ? aSeed : uSeed;
        #ifdef USE_INSTANCING
          // A boulder: every one shows another part of the stone.
          if (!uInstancing) seed = fract(dot(instanceMatrix[3].xz, vec2(0.0731, 0.0531))) * 60.0;
        #endif
        vSeed = seed;
        mat3 turn = turnY(uVary * fract(sin(seed * 12.9898 + 78.233) * 43758.5453) * 6.28318);
        // Size and proportions from the seed, so one shape reads as many different
        // stones, and a slight sink into the ground so they rest rather than balance.
        float h2 = chance(seed, 5.31);
        float size = 0.7 + chance(seed, 3.17) * 0.6;
        vec3 shape = vec3(0.85 + h2 * 0.35, 0.8 + chance(seed, 7.73) * 0.4, 0.85 + (1.0 - h2) * 0.35) * size;
        shape = mix(vec3(1.0), shape, uVary);
        vec3 pos = position * shape;
        vCut = normalize(normal / shape);
        vFoot = vec3(pos.y, 0.0, 1.0);
        #ifdef USE_INSTANCING
          if (!uInstancing) vFoot.z = standsHere((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz);
        #endif
        vec3 n = vCut;
        if (uInstancing) {
            vOwn = pos;
            pos.y -= 0.06 * shape.y;
            mat3 frame = groundFrame(aInstanceNormal);
            pos = aInstancePos + frame * (turn * pos) * smallAt(aInstancePos.xz, seed);
            n = frame * (turn * n);
        } else {
            vOwn = pos * drawnSize();
            pos = turn * pos;
            n = turn * n;
        }
        csm_Position = pos;
        csm_Normal = normalize(n);
        vAt = (placing() * vec4(pos, 1.0)).xyz;
        vFacing = facing(csm_Normal);
        // Only what lies out in the open, not in a cave under the snow.
        bool lies = uEarthed > 0.5;
        #ifdef USE_INSTANCING
          lies = true;
        #endif
        if (lies && vAt.y > groundTexel(ivec2(floor(vAt.xz))).x - 2.5) vFoot.y = winterAt(vAt.xz) * step(-900.0, groundTexel(ivec2(floor(vAt.xz))).x);
    }
  `,
  fragment: /* glsl */ `
    ${SURFACE_FRAGMENT}
    ${SCAN_UNIFORMS}
    uniform float uMoss;
    uniform float uEarthed;
    varying vec3 vFoot;
    ${STANDS_GLSL}
    ${SNOW_ON_GLSL}
    void main() {
        if (vFoot.z < 0.999 && standsGrain(gl_FragCoord.xy) >= vFoot.z) discard;
        vec3 geo = normalize(vFacing) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 w = pow(abs(normalize(vCut)) + 1e-4, vec3(6.0));
        w /= w.x + w.y + w.z;
        vec3 off = vec3(fract(vSeed * 0.731), fract(vSeed * 0.317), fract(vSeed * 0.193));
        vec2 mx = vOwn.zy / uScanSize + off.xy;
        vec2 my = vOwn.xz / uScanSize + off.yz;
        vec2 mz = vOwn.xy / uScanSize + off.zx;
        vec3 col = (texture(uScanColor, mx).rgb * w.x + texture(uScanColor, my).rgb * w.y + texture(uScanColor, mz).rgb * w.z) * uTint;
        vec3 sx = texture(uScanSurface, mx).rgb;
        vec3 sy = texture(uScanSurface, my).rgb;
        vec3 sz = texture(uScanSurface, mz).rgb;
        float rough = sx.b * w.x + sy.b * w.y + sz.b * w.z;
        vec3 lean = tilt(mx, sx.xy * 2.0 - 1.0) * w.x + tilt(my, sy.xy * 2.0 - 1.0) * w.y + tilt(mz, sz.xy * 2.0 - 1.0) * w.z;
        float broad = texture(uNoiseTexture, vOwn * 1.1 + off).r;
        float fine = texture(uNoiseTexture, vOwn * 9.0 + off).g;
        col *= mix(0.8, 1.2, broad);
        float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));

        // Lichen: pale crusts with a torn edge, where no moss is.
        float mid = texture(uNoiseTexture, vOwn * 2.3 + off.yzx).r;
        float crust = smoothstep(0.56, 0.62, mid * 0.6 + broad * 0.4 + (fine - 0.5) * 0.35) * min(1.0, uMoss * 1.6);
        col = mix(col, mix(vec3(0.15, 0.16, 0.14), vec3(0.27, 0.28, 0.25), fine), crust * 0.6);

        // Moss: one blanket over its back, with a few large bare windows and a ragged rim.
        // Each size of noise is turned its own way, and none decides alone: one size cut
        // off at a height drew worms all over the stone.
        vec3 T1 = vec3(dot(vOwn, vec3(0.80, 0.48, 0.36)), dot(vOwn, vec3(-0.60, 0.64, 0.48)), dot(vOwn, vec3(0.0, -0.60, 0.80)));
        vec3 T2 = vec3(dot(vOwn, vec3(0.36, 0.80, -0.48)), dot(vOwn, vec3(0.48, 0.36, 0.80)), dot(vOwn, vec3(0.80, -0.48, -0.36)));
        float patchy = texture(uNoiseTexture, T1 * 0.34 + off.yxz).r;
        vec3 mounds = T2 * 0.95 + off.zxy;
        float mound = texture(uNoiseTexture, mounds).r;
        vec4 rag = texture(uNoiseTexture, T1 * 2.3 + off.zyx);
        float torn = (rag.r - 0.5) * 0.45 + (rag.g - 0.5) * 0.35 + (rag.b - 0.5) * 0.30 + (fine - 0.5) * 0.35;
        float over = geo.y * 0.52 + (patchy - 0.5) * 1.25 + (mound - 0.5) * 0.28 + (0.18 - lum) * 0.25 + torn * 0.34;
        // Little moss covers less of the stone; it is no thinner where it grows.
        float grows = uMoss < 0.01 ? -1.0 : over - mix(0.72, 0.21, uMoss);
        float moss = smoothstep(-0.012, 0.022, grows);
        float deepIn = smoothstep(0.02, 0.26, grows);
        // Dark at the rim and between the mounds, fresh on top, dry and golden where it stands proudest.
        vec3 piles = T2 * 4.6 + off;
        const vec4 PILE = vec4(0.0, 0.4, 0.35, 0.25); // tufts of 2 cm, 1 cm and half that
        float pile = dot(texture(uNoiseTexture, piles), PILE);
        float lit = clamp(0.10 + deepIn * 0.30 + (mound - 0.5) * 0.7 + (pile - 0.5) * 3.2 + (rag.g - 0.5) * 0.4, 0.0, 1.0);
        vec3 green = mix(vec3(0.010, 0.013, 0.004), vec3(0.056, 0.064, 0.011), lit);
        green = mix(green, vec3(0.100, 0.082, 0.017), smoothstep(0.46, 0.70, broad * 0.6 + mid * 0.4) * deepIn * lit * 0.8);
        col *= 1.0 - 0.4 * smoothstep(-0.07, -0.01, grows) * (1.0 - moss); // the stone is dark and damp beside it
        col = mix(col, green, moss * 0.97);
        // How it swells, and its pile, read from above.
        vec2 swell = vec2(texture(uNoiseTexture, mounds + vec3(0.05, 0.0, 0.0)).r, texture(uNoiseTexture, mounds + vec3(0.0, 0.0, 0.05)).r) - mound;
        vec2 sprig = vec2(dot(texture(uNoiseTexture, piles + vec3(0.02, 0.0, 0.0)), PILE), dot(texture(uNoiseTexture, piles + vec3(0.0, 0.0, 0.02)), PILE)) - pile;
        lean = mix(lean, tilt(vOwn.xz, swell * -1.5 - sprig * 4.6), moss * smoothstep(0.1, 0.5, geo.y));
        csm_AO = moss * (0.12 + 0.42 * (1.0 - smoothstep(0.38, 0.56, pile)));
        float soil = uEarthed * (1.0 - smoothstep(-0.055, 0.035, vFoot.x + (fine - 0.5) * 0.04));
        col = mix(col, vec3(0.060, 0.046, 0.032), soil * 0.75);

        col *= mix(1.0, 0.55, uRain * 0.8);
        float snow = vFoot.y < 0.01 ? 0.0 : snowOn(vFoot.y, geo.y - 0.2, broad * 0.8 + fine * 0.4 - 0.1);
        col = mix(col, SNOW_ON_THINGS, snow);
        csm_DiffuseColor = vec4(col, 1.0);
        csm_Roughness = clamp(mix(mix(mix(rough, 0.96, moss), 0.32, uRain * 0.65), 0.85, snow), 0.25, 1.0);
        vec3 N = normalize(geo + lean * uRelief * (1.0 - snow * 0.85));
        csm_FragNormal = normalize((viewMatrix * vec4(N, 0.0)).xyz);
    }
  `
};

/**
 * A great stone set on end (standingStone.ts), out in the weather for ages: the
 * beds of the rock run up through it, and crusts of lichen have it nearly all.
 * Always instanced; one metre of it is `drawnSize` metres of stone.
 */
export const STANDING_STONE_SHADER = {
  vertex: /* glsl */ `
    varying float vUpIt; // metres over the grass at its foot
    varying float vWinter; // how deep in snow it stands
    ${WINTER_GLSL}
    #ifdef WASHED // the rocks of a fall (BrookFalls.tsx)
      attribute vec2 aWash;  // metres over the ground at its foot, how wet it is kept
      varying float vWash;
    #endif
    #ifdef SPLIT
      attribute float aDeep; // 1: down in the split, where no daylight comes
      varying vec2 vSplit;   // that, and 1 out in the open, 0 hanging from the roof of a cave
    #endif
    #ifdef HEARTH // laid field stones (features/hearth)
      attribute vec4 aLaid;   // which stone (below 0: the clay between), soot, how far inside the mouth, how deep in a joint
      attribute vec4 aHearth; // how it burns, the height over which it stands in the open
      varying vec4 vLaid;
      varying vec2 vHome;     // how it burns, 1 out under the sky
    #endif
    ${SURFACE_VARYINGS}
    ${LAY_GLSL}
    void main() {
        vec4 mid = placing() * vec4(0.0, 0.0, 0.0, 1.0);
        vSeed = fract(dot(mid.xz, vec2(0.0731, 0.0531))) * 60.0;
        vOwn = position * drawnSize();
        vCut = normal;
        vAt = (placing() * vec4(position, 1.0)).xyz;
        vUpIt = vAt.y - mid.y;
        #ifdef SPLIT
          vSplit = vec2(aDeep, step(0.0, placing()[1].y));
          vUpIt = max(vUpIt, 1.0 - vSplit.y);
        #endif
        vWinter = winterAt(mid.xz);
        vFacing = facing(normal);
        #ifdef WASHED
          // Its beds lie flat, those of a standing stone stand.
          vOwn = vOwn.xzy; vCut = vCut.xzy;
          vUpIt = aWash.x; vWash = aWash.y;
        #endif
        #ifdef HEARTH
          vSeed = fract(aLaid.x * 7.31 + 0.13) * 60.0;
          vOwn = vOwn.xzy; vCut = vCut.xzy;
          vLaid = aLaid;
          vHome = vec2(aHearth.x, smoothstep(-0.15, 0.1, vUpIt - aHearth.y));
          vWinter *= vHome.y;
        #endif
        csm_Position = position;
        csm_Normal = normal;
    }
  `,
  fragment: /* glsl */ `
    ${SURFACE_FRAGMENT}
    ${SCAN_UNIFORMS}
    uniform float uMoss;
    #ifdef WASHED
      varying float vWash;
    #endif
    #ifdef HEARTH
      varying vec4 vLaid;
      varying vec2 vHome;
      uniform float uTime;
    #endif
    varying float vUpIt;
    varying float vWinter;
    ${SNOW_ON_GLSL}
    #ifdef SPLIT
      varying vec2 vSplit;
    #endif
    float grain(vec3 p) { return texture(uNoiseTexture, p).r; }
    void main() {
        vec3 geo = normalize(vFacing);
        float open = 1.0, deep = 0.0, rain = uRain; // what grows needs the sky
        #ifdef HEARTH
          open = vHome.y * 0.55 * (1.0 - vLaid.y) * (1.0 - vLaid.z);
          rain *= vHome.y;
        #endif
        #ifdef SPLIT
          open = 0.6 * vSplit.y * (1.0 - smoothstep(0.15, 0.55, vSplit.x));
          deep = vSplit.x;
        #endif
        #ifdef WASHED
          open = 1.0 - smoothstep(0.08, 0.4, vWash); // no lichen where water keeps running
        #endif
        vec3 w = pow(abs(normalize(vCut)) + 1e-4, vec3(6.0));
        w /= w.x + w.y + w.z;
        vec3 off = vec3(fract(vSeed * 0.731), fract(vSeed * 0.317), fract(vSeed * 0.193));
        vec2 mx = vOwn.zy / uScanSize + off.xy;
        vec2 my = vOwn.xz / uScanSize + off.yz;
        vec2 mz = vOwn.xy / uScanSize + off.zx;
        vec3 col = (texture(uScanColor, mx).rgb * w.x + texture(uScanColor, my).rgb * w.y + texture(uScanColor, mz).rgb * w.z) * uTint;
        vec3 sx = texture(uScanSurface, mx).rgb;
        vec3 sy = texture(uScanSurface, my).rgb;
        vec3 sz = texture(uScanSurface, mz).rgb;
        float rough = sx.b * w.x + sy.b * w.y + sz.b * w.z;
        vec3 lean = tilt(mx, sx.xy * 2.0 - 1.0) * w.x + tilt(my, sy.xy * 2.0 - 1.0) * w.y + tilt(mz, sz.xy * 2.0 - 1.0) * w.z;

        float broad = grain(vOwn * 0.22 + off);
        float mid = grain(vOwn * 0.9 + off.yzx);
        float fine = grain(vOwn * 4.1 + off.zxy);
        float grit = texture(uNoiseTexture, vOwn * 13.0 + off).g;

        // Beds: thin leaves of light and dark rock, drawn out along the stone; quartz in a few.
        float bed = grain(vec3(vOwn.x * 0.35 + vOwn.y * 0.05, vOwn.y * 0.16, vOwn.z * 5.5 + vOwn.x * 0.8) + off);
        float cleft = smoothstep(0.56, 0.72, grain(vec3(vOwn.x * 2.4, vOwn.y * 0.24, vOwn.z * 6.0) + off.zxy));
        col *= mix(0.5, 1.2, smoothstep(0.32, 0.68, bed)) * mix(0.85, 1.15, broad);
        col = mix(col, vec3(0.42, 0.40, 0.36), smoothstep(0.70, 0.76, bed) * 0.55);
        col *= 1.0 - cleft * 0.55;
        // Dark runnels where the rain comes down.
        float run = smoothstep(0.52, 0.72, grain(vec3(vOwn.x * 1.9, vOwn.y * 0.11, vOwn.z * 1.9) + off.xzy));
        col *= 1.0 - run * 0.3 * (1.0 - abs(geo.y));

        #ifdef HEARTH
          // No two stones are of one colour: grey, warm brown, now and then a rusty or a pale one.
          float hue = fract(vLaid.x * 13.7), pale0 = fract(vLaid.x * 5.3);
          col = mix(col * 1.15, vec3(dot(col, vec3(0.33))), 0.35);
          col *= mix(vec3(0.86, 0.92, 1.0), vec3(1.22, 1.0, 0.74), smoothstep(0.25, 0.9, hue)) * mix(0.62, 1.38, pale0);
          col = mix(col, col * vec3(1.35, 0.82, 0.55), smoothstep(0.9, 0.93, hue) * 0.7);
          float clay = step(vLaid.x, -0.5);
          col = mix(col, vec3(0.060, 0.043, 0.028) * mix(0.6, 1.3, fine), clay);
        #endif

        // Lichen: pale crusts with a torn edge, yellow-green maps, orange on the crown and the sunny edges.
        // Colonies of every size: the three grains are added at strengths that change over the stone,
        // so here it is one great patch and there a scatter of specks. The rim of a colony is paler than its middle.
        float tiny = grain(vOwn * 9.7 + off.yxz), torn = (tiny - 0.5) * 0.30 + (grit - 0.5) * 0.34;
        float crowd = smoothstep(0.35, 0.65, grain(vOwn * 0.37 + off.zyx));
        float high = smoothstep(0.1, 1.6, vUpIt), sunny = 0.5 + 0.5 * dot(geo, normalize(vec3(0.3, 0.35, 0.85)));
        float p1 = mix(mid, fine, 0.25 + 0.55 * crowd) + torn * 0.8 + (broad - 0.5) * 0.5 + high * 0.02 - cleft * 0.08;
        float pale = smoothstep(0.545, 0.60, p1), rim1 = pale * (1.0 - smoothstep(0.60, 0.68, p1));
        col = mix(col, mix(vec3(0.17, 0.18, 0.165), vec3(0.30, 0.31, 0.28), grit) * (1.0 + rim1 * 0.35), pale * 0.72 * open);
        float p2 = mix(grain(vOwn * 0.7 + off.zxy), grain(vOwn * 3.3 + off.zxy), 0.7 - 0.5 * crowd) + torn * 0.75 + (sunny - 0.5) * 0.10;
        float map = smoothstep(0.64, 0.70, p2), rim2 = map * (1.0 - smoothstep(0.70, 0.76, p2));
        col = mix(col, mix(vec3(0.17, 0.165, 0.06), vec3(0.29, 0.275, 0.11), grit) * (1.0 + rim2 * 0.3), map * 0.7 * open);
        float p3 = mix(grain(vOwn * 1.3 + off.xzy), grain(vOwn * 6.1 + off.xzy), 0.35 + 0.4 * crowd) + torn * 0.7 + (high - 0.8) * 0.16 + (sunny - 0.6) * 0.16 + max(geo.y, 0.0) * 0.10;
        float gold = smoothstep(0.68, 0.75, p3);
        col = mix(col, mix(vec3(0.19, 0.075, 0.012), vec3(0.37, 0.17, 0.03), grit), gold * 0.82 * open);

        // Moss in the shade low down, and on what faces the sky; earth thrown up on the foot.
        float moss = uMoss * smoothstep(0.50, 0.66, mid * 0.4 + fine * 0.2 + 0.42 * (1.0 - smoothstep(0.0, 0.75, vUpIt)) + 0.22 * (0.5 - sunny) + 0.10 * max(geo.y, 0.0));
        #ifdef WASHED
          // Cushions on all that faces up and is not swept by the water; that is bare and dark, with a film of algae.
          moss = smoothstep(0.42, 0.56, mid * 0.45 + fine * 0.25 + 0.30 * smoothstep(-0.1, 0.7, geo.y) - 0.05) * (1.0 - smoothstep(0.35, 0.85, vWash));
          col *= mix(1.0, 0.36, smoothstep(0.1, 0.8, vWash));
          col = mix(col, vec3(0.040, 0.045, 0.016), 0.35 * vWash * smoothstep(0.45, 0.65, mid));
          col = mix(col, mix(vec3(0.012, 0.020, 0.004), vec3(0.062, 0.088, 0.014), fine * 0.7 + grit * 0.4), moss * 0.94);
        #else
        col = mix(col, mix(vec3(0.022, 0.028, 0.008), vec3(0.072, 0.082, 0.022), fine), moss * 0.92);
        #endif
        float soil = 1.0 - smoothstep(0.02, 0.16, vUpIt + (fine - 0.5) * 0.12);
        col = mix(col, vec3(0.055, 0.043, 0.029), soil * 0.8);

        #ifdef HEARTH
          // Baked red behind the fire, black where its smoke goes, ash along the ledges.
          float in0 = vLaid.z, soot = clamp(max(vLaid.y, in0 * mix(0.55, 0.99, smoothstep(0.1, 0.62, vUpIt + (mid - 0.5) * 0.5))) * 1.1 + (broad - 0.5) * 0.7 * step(0.02, vLaid.y + in0), 0.0, 1.0);
          col = mix(col, col * vec3(1.3, 0.78, 0.55), in0 * 0.6);
          col = mix(col, vec3(0.012, 0.010, 0.009), soot * 0.95);
          col = mix(col, vec3(0.105, 0.098, 0.090) * mix(0.5, 1.3, fine), in0 * smoothstep(0.55, 0.85, geo.y) * smoothstep(0.35, 0.6, mid) * 0.8);
          deep = max(deep, vLaid.w * (1.0 - in0 * 0.6));
        #endif
        col *= mix(1.0, 0.55, rain * 0.8) * mix(1.0, 0.16, deep);
        // Snow on its crown and ledges, driven into the lee of its beds by the wind, and heaped about its foot.
        float snow = 0.0;
        if (vWinter > 0.01 && open > 0.3) {
          float driven = smoothstep(0.62, 0.80, dot(geo.xz, vec2(-0.924, -0.383)) * 0.34 + mid * 0.45 + cleft * 0.22 + (grit - 0.5) * 0.3) * 0.85;
          float heaped = 1.0 - smoothstep(0.10, 0.34, vUpIt + (mid - 0.5) * 0.5 + (grit - 0.5) * 0.08);
          snow = max(snowOn(vWinter, geo.y, mid * 0.8 + grit * 0.4 - 0.1), max(driven, heaped) * smoothstep(0.1, 0.6, vWinter));
        }
        col = mix(col, SNOW_ON_THINGS, snow);
        csm_DiffuseColor = vec4(col, 1.0);
        csm_AO = clamp(max(cleft * 0.4 + soil * 0.35, deep * 0.8) * (1.0 - snow), 0.0, 1.0);
        csm_Roughness = clamp(mix(mix(mix(rough, 0.95, max(moss, pale)), 0.34, rain * 0.6), 0.85, snow), 0.3, 1.0);
        #ifdef WASHED
          csm_Roughness = mix(csm_Roughness, 0.24, vWash * (1.0 - moss) * (1.0 - snow));
        #endif
        #ifdef HEARTH
          // The fire lights its own walls, most low down, and never holds still.
          float flicker = 0.80 + 0.12 * sin(uTime * 7.3 + vAt.x) + 0.07 * sin(uTime * 13.1 + 1.3) + 0.05 * sin(uTime * 23.7 + vAt.y * 3.0);
          csm_Emissive = vec3(0.012, 0.0022, 0.0002) * in0 * in0 * vHome.x * flicker * mix(1.0, 0.10, smoothstep(0.02, 0.62, vUpIt + (broad - 0.5) * 0.3)) * mix(0.25, 1.4, mid) * (1.0 - vLaid.w * 0.8);
          csm_AO = clamp(max(csm_AO, vLaid.w * 0.9), 0.0, 0.95);
        #endif
        vec3 N = normalize(geo + lean * uRelief * (1.0 - moss * 0.6) * (1.0 - snow * 0.85));
        csm_FragNormal = normalize((viewMatrix * vec4(N, 0.0)).xyz);
    }
  `
};

/** The small old things at the standing stones (grove/findShapes.ts): bone, antler, amber, soapstone, flint, by uKind in the order of FIND_KINDS. */
export const FIND_SHADER = {
  vertex: /* glsl */ `
    ${SURFACE_VARYINGS}
    ${LAY_GLSL}
    uniform float uLarger;
    void main() {
        vSeed = 0.0;
        vOwn = position / uLarger; // metres on the real thing
        vCut = normal;
        vAt = (modelMatrix * vec4(position, 1.0)).xyz;
        vFacing = facing(normal);
        csm_Position = position;
        csm_Normal = normal;
    }
  `,
  fragment: /* glsl */ `
    ${SURFACE_FRAGMENT}
    uniform float uKind;
    uniform vec3 uSunDir;
    float grain(vec3 p) { return texture(uNoiseTexture, p).r; }
    float ringAt(vec2 p, vec2 c, float r, float w) { return 1.0 - smoothstep(w * 0.5, w, abs(length(p - c) - r)); }
    void main() {
        vec3 geo = normalize(vFacing), cut = normalize(vCut);
        vec3 eye = normalize(cameraPosition - vAt);
        float broad = grain(vOwn * 9.0), mid = grain(vOwn * 34.0 + 0.3), fine = grain(vOwn * 120.0 + 0.7);
        vec3 col = vec3(0.2);
        vec3 glow = vec3(0.0);
        float rough = 0.6, hollow = 0.0;
        if (uKind < 1.5) {
            // Bone and antler: yellowed, darker where the earth got in, fine cracks along it.
            float along = grain(vec3(vOwn.x * 14.0, vOwn.y * 90.0, vOwn.z * 90.0));
            col = mix(vec3(0.19, 0.125, 0.060), vec3(0.36, 0.275, 0.165), smoothstep(0.35, 0.65, broad * 0.6 + mid * 0.4));
            float crack = smoothstep(0.62, 0.68, along);
            col *= 1.0 - crack * 0.5;
            col = mix(col, vec3(0.15, 0.085, 0.04), smoothstep(0.54, 0.70, mid * 0.5 + broad * 0.5) * 0.65);
            rough = mix(0.42, 0.62, fine);
            if (uKind < 0.5) {
                // Five finger holes, and one to blow over.
                float d = 9.0;
                for (int i = 0; i < 5; i++) d = min(d, length(vec2(vOwn.x - (-0.062 + float(i) * 0.0215), vOwn.z)) - 0.0033);
                d = min(d, length(vec2((vOwn.x - 0.078) * 0.7, vOwn.z)) - 0.0042);
                float top = step(0.0, vOwn.y);
                hollow = (1.0 - smoothstep(-0.0005, 0.0002, d)) * top;
                col = mix(col, vec3(0.16, 0.095, 0.05), (1.0 - smoothstep(0.0, 0.0016, d)) * top * 0.6);
                // Rings scratched round it.
                float ring = 1.0 - smoothstep(0.0002, 0.0006, abs(abs(abs(vOwn.x) - 0.088) - 0.0016));
                col *= 1.0 - ring * 0.55;
            } else {
                // Rings with a dot, drilled in a row along the back, between two lines.
                float marks = 0.0;
                if (cut.y > 0.6) {
                    vec2 p = vec2(vOwn.x, -vOwn.z);
                    for (int i = 0; i < 6; i++) {
                        vec2 c = vec2(-0.035 + float(i) * 0.014, 0.0165);
                        marks = max(marks, max(ringAt(p, c, 0.0036, 0.0008), 1.0 - smoothstep(0.0007, 0.0012, length(p - c))));
                    }
                    marks = max(marks, 1.0 - smoothstep(0.0003, 0.0007, min(abs(p.y - 0.0075), abs(p.y - 0.0255))));
                }
                col = mix(col, vec3(0.06, 0.035, 0.02), marks * 0.85);
            }
        } else if (uKind < 2.5) {
            // Amber: the light goes in and comes back warmer. The insides are looked at a little behind the surface.
            vec3 look = normalize(vec3(dot(eye, vec3(1.0, 0.0, 0.0)), 1.0, dot(eye, vec3(0.0, 0.0, 1.0))));
            vec3 in1 = vOwn - cut * 0.006 - look * 0.004;
            float cloud = grain(in1 * 30.0), thick = clamp(dot(geo, eye), 0.0, 1.0);
            // Dark and red where one looks through much of it, gold at the thin rim.
            float deep = clamp(thick * thick * 0.85 + (cloud - 0.5) * 1.1, 0.0, 1.0);
            col = mix(vec3(0.34, 0.115, 0.008), vec3(0.075, 0.012, 0.001), deep);
            col = mix(col, vec3(0.42, 0.20, 0.03), smoothstep(0.60, 0.72, grain(in1 * 55.0 + 0.6)) * 0.45);
            // A gnat, caught while it was still resin.
            vec2 g = vec2(in1.x - 0.003, in1.z + 0.001);
            float body = 1.0 - smoothstep(0.7, 1.1, length(g / vec2(0.0036, 0.0011)));
            float head = 1.0 - smoothstep(0.7, 1.1, length((g - vec2(0.0042, 0.0)) / vec2(0.0012, 0.0011)));
            float wing = 1.0 - smoothstep(0.75, 1.05, length(vec2(g.x + 0.0016 + abs(g.y) * 0.5, abs(g.y) - 0.0028) / vec2(0.0022, 0.0019)));
            float legs = (1.0 - smoothstep(0.00012, 0.0003, abs(abs(g.x) - 0.0012 - abs(g.y) * 0.4))) * step(abs(g.y), 0.0042);
            float gnat = max(max(body, head), max(wing * 0.35, legs * 0.6)) * step(0.0, cut.y);
            col = mix(col, vec3(0.025, 0.010, 0.004), gnat);
            glow = mix(vec3(0.27, 0.072, 0.004), vec3(0.055, 0.009, 0.0006), deep) * (1.0 - gnat) * smoothstep(-0.05, 0.3, uSunDir.y);
            // The crust it had in the ground, in patches.
            float crust = smoothstep(0.64, 0.74, broad * 0.5 + mid * 0.5);
            col = mix(col, vec3(0.13, 0.062, 0.024), crust * 0.7);
            glow *= 1.0 - crust;
            rough = mix(0.10, 0.75, crust);
        } else if (uKind < 3.5) {
            // Soapstone, polished by fingers; lines cut from the hole outwards.
            col = mix(vec3(0.048, 0.056, 0.044), vec3(0.115, 0.120, 0.098), smoothstep(0.35, 0.68, mid * 0.6 + broad * 0.4));
            col = mix(col, vec3(0.20, 0.20, 0.17), smoothstep(0.66, 0.72, grain(vOwn * vec3(26.0, 60.0, 14.0))) * 0.6);
            float a = atan(vOwn.z, vOwn.x + 1e-6), r = length(vOwn.xz);
            float line = (1.0 - smoothstep(0.0004, 0.0009, abs(fract(a * 14.0 / 6.28318) - 0.5) * r * 6.28318 / 14.0)) * smoothstep(0.0095, 0.011, r) * (1.0 - smoothstep(0.021, 0.023, r));
            col *= 1.0 - line * 0.6;
            hollow = (1.0 - smoothstep(0.0055, 0.0078, r)) * 0.7;
            rough = mix(0.36, 0.55, fine);
        } else {
            // Honey-grey flint.
            col = mix(vec3(0.055, 0.042, 0.030), vec3(0.130, 0.098, 0.064), smoothstep(0.35, 0.65, broad));
            col = mix(col, vec3(0.36, 0.32, 0.25), smoothstep(0.66, 0.74, mid) * 0.5);
            float edge = 1.0 - smoothstep(0.0004, 0.0015, abs(vOwn.y));
            col += vec3(0.07, 0.045, 0.022) * edge;
            rough = mix(0.24, 0.40, fine);
        }
        // Soil in what lies lowest.
        float soil = smoothstep(0.1, 0.8, -cut.y) * 0.5 + smoothstep(0.62, 0.72, mid) * 0.22 * step(uKind, 1.5);
        col = mix(col, vec3(0.055, 0.040, 0.026), clamp(soil + hollow * 0.9, 0.0, 1.0));
        csm_DiffuseColor = vec4(col * mix(1.0, 0.75, uRain * 0.6), 1.0);
        csm_Emissive = glow;
        csm_AO = clamp(hollow, 0.0, 1.0);
        csm_Roughness = clamp(mix(rough, 0.95, max(soil, hollow)) * mix(1.0, 0.7, uRain), 0.08, 1.0);
        vec3 bump = vec3(grain(vOwn * 70.0 + 0.1), grain(vOwn * 70.0 + 0.4), grain(vOwn * 70.0 + 0.8)) - 0.5;
        csm_FragNormal = normalize((viewMatrix * vec4(normalize(geo + bump * (uKind > 1.5 && uKind < 2.5 ? 0.06 : 0.3)), 0.0)).xyz);
    }
  `
};

/** Finds of the living world (features/making/forageShapes.ts); uv says where on the thing a point is. */
export const FORAGE_SHADER = {
  vertex: /* glsl */ `
    ${SURFACE_VARYINGS}
    varying vec2 vPart;
    void main() {
        vSeed = 0.0;
        vPart = uv;
        vOwn = position;
        vCut = normal;
        vAt = (modelMatrix * vec4(position, 1.0)).xyz;
        vFacing = normalize(mat3(modelMatrix) * normal);
        csm_Position = position;
        csm_Normal = normal;
    }
  `,
  fragment: /* glsl */ `
    ${SURFACE_FRAGMENT}
    uniform float uKind;
    uniform vec3 uSunDir;
    varying vec2 vPart;
    float grain(vec3 p) { return texture(uNoiseTexture, p).r; }
    void main() {
        vec3 geo = normalize(vFacing);
        vec3 eye = normalize(cameraPosition - vAt);
        if (dot(geo, eye) < 0.0) geo = -geo;
        float broad = grain(vOwn * 7.0), mid = grain(vOwn * 26.0 + 0.3), fine = grain(vOwn * 95.0 + 0.7);
        vec3 col = vec3(0.2), glow = vec3(0.0), lean = vec3(0.0);
        float rough = 0.6, shut = 0.0;
        if (uKind < 0.5) {
            // Resin: clear where it is thin, dusty where it has begun to set.
            float thick = clamp(dot(geo, eye), 0.0, 1.0);
            float cloud = grain((vOwn - geo * 0.006) * 24.0);
            float deep = clamp(thick * 0.8 + (cloud - 0.5) * 0.9, 0.0, 1.0);
            col = mix(vec3(0.42, 0.175, 0.020), vec3(0.150, 0.036, 0.003), deep);
            float set = smoothstep(0.56, 0.70, broad * 0.5 + mid * 0.5);
            col = mix(col, vec3(0.40, 0.265, 0.115), set * 0.75);
            glow = vec3(0.16, 0.052, 0.004) * (1.0 - deep) * (1.0 - set) * smoothstep(-0.05, 0.3, uSunDir.y);
            rough = mix(0.14, 0.62, set);
        } else if (uKind < 1.5) {
            // A wing feather: x from the quill to the tip, y across, 0 at the shaft. Beyond 2 is the shaft itself.
            float t = vPart.x, side = vPart.y;
            if (side > 1.5) {
                col = mix(vec3(0.42, 0.36, 0.27), vec3(0.13, 0.095, 0.065), smoothstep(0.25, 0.9, t));
                rough = 0.42;
            } else {
                float out1 = abs(side);
                // Barbs run outwards and to the tip.
                float barb = t * 150.0 - out1 * 13.0;
                float strand = abs(fract(barb) - 0.5) * 2.0;
                float hold = 1.0 - smoothstep(0.35, 0.9, fwidth(barb));
                // Here and there they have let go of each other.
                float parted = grain(vec3((t * 20.0 - out1 * 1.8) * 0.5, side > 0.0 ? 0.2 : 0.7, 0.4));
                float gap = smoothstep(0.665, 0.70, parted) * smoothstep(0.35, 0.8, out1);
                float rim = 0.96 - 0.10 * grain(vec3(barb * 0.11, 0.5, side > 0.0 ? 0.1 : 0.6));
                if (gap > 0.5 || out1 > rim) discard;
                float down = 1.0 - smoothstep(0.02, 0.16, t);
                float bars = smoothstep(0.42, 0.58, 0.5 + 0.5 * sin((t * 5.6 - out1 * 0.35 + (broad - 0.5) * 0.25) * 6.28318));
                col = mix(vec3(0.062, 0.043, 0.032), vec3(0.560, 0.500, 0.420), bars * (side > 0.0 ? 0.75 : 1.0));
                col = mix(col, vec3(0.70, 0.67, 0.61), max(down, smoothstep(0.90, 0.95, t) * 0.85));
                col *= mix(1.0, mix(0.72, 1.12, strand), hold) * mix(0.85, 1.15, fine);
                rough = 0.72;
                // The sun comes through the vane a little.
                glow = col * 0.10 * smoothstep(-0.05, 0.3, uSunDir.y);
            }
        } else if (uKind < 2.5) {
            // A mussel: x from the beak to the rim, y 0 outside, 1 inside.
            float t = vPart.x;
            if (vPart.y < 0.5) {
                float rings = t * 15.0 + (broad - 0.5) * 1.6, ring = abs(fract(rings) - 0.5) * 2.0;
                float hold = 1.0 - smoothstep(0.4, 1.0, fwidth(rings));
                col = mix(vec3(0.020, 0.024, 0.036), vec3(0.085, 0.078, 0.068), smoothstep(0.35, 0.65, broad));
                col = mix(col, vec3(0.115, 0.075, 0.034), smoothstep(0.62, 1.0, t) * 0.55);
                col *= mix(1.0, mix(0.6, 1.25, ring), hold);
                // Worn to the white at the beak.
                col = mix(col, vec3(0.36, 0.37, 0.39), (1.0 - smoothstep(0.03, 0.18, t + (mid - 0.5) * 0.12)) * 0.85);
                rough = mix(0.28, 0.5, fine);
            } else {
                // Mother of pearl: its colours change with the way one looks.
                float turn = dot(geo, eye) * 2.4 + t * 1.7 + broad * 1.3;
                vec3 play = 0.5 + 0.5 * cos(6.28318 * (turn + vec3(0.0, 0.33, 0.67)));
                col = mix(vec3(0.40, 0.43, 0.46), vec3(0.50, 0.49, 0.47), broad);
                col = mix(col, col * (0.62 + 0.76 * play), 0.42);
                col = mix(col, vec3(0.085, 0.080, 0.125), smoothstep(0.80, 0.97, t + (mid - 0.5) * 0.08) * 0.85);
                rough = 0.24;
            }
        } else if (uKind > 11.5) {
            // Tinstone from a brook: black glass inside, brown where light gets a little way in, its faces scratched dull by the gravel. A crust of quartz still on it.
            float crust = smoothstep(0.60, 0.66, broad * 0.6 + mid * 0.25 + smoothstep(0.55, 1.0, vPart.x) * 0.5 - 0.19);
            float worn = smoothstep(0.54, 0.72, mid * 0.6 + fine * 0.4);
            float zone = smoothstep(0.35, 0.65, grain(vOwn * vec3(9.0, 34.0, 9.0)));
            col = mix(vec3(0.006, 0.005, 0.005), vec3(0.026, 0.014, 0.009), zone * 0.8);
            col = mix(col, vec3(0.075, 0.068, 0.062), worn * 0.5);
            col = mix(col, mix(vec3(0.36, 0.34, 0.31), vec3(0.62, 0.60, 0.56), fine), crust);
            rough = mix(mix(0.13, 0.5, worn), 0.62, crust);
            lean = (vec3(grain(vOwn * 70.0), grain(vOwn * 70.0 + 0.4), grain(vOwn * 70.0 + 0.8)) - 0.5) * mix(0.16, 0.8, crust);
            // Its faces flash as one walks by.
            float face = grain(floor(geo * 3.0) * 0.37 + 0.1), flash = pow(max(0.0, 1.0 - abs(fract(dot(eye, vec3(1.7, 0.9, 1.3)) * 2.2 + face * 3.0) - 0.5) * 9.0), 3.0);
            glow = vec3(0.85, 0.80, 0.72) * flash * (1.0 - crust) * (1.0 - worn) * 0.55 * smoothstep(-0.05, 0.3, uSunDir.y);
            lean += geo.yzx * (smoothstep(0.4, 0.6, fract(vOwn.y * 210.0 + broad * 5.0)) - 0.5) * 0.10 * (1.0 - crust);
        } else if (uKind > 10.5) {
            // What falls from trees (features/garden/seedShapes.ts): the whole of y is the part, the rest how far round it.
            float t = vPart.x, part = floor(vPart.y + 0.01), turn = clamp(vPart.y - part, 0.0, 0.4) * 2.5;
            if (part < 0.5) {
                // An acorn: fresh at the cup, brown to the point, dark lines down its length.
                float line = grain(vec3(turn * 5.0, t * 0.35, 0.3));
                col = mix(vec3(0.170, 0.115, 0.030), vec3(0.135, 0.050, 0.013), smoothstep(0.15, 0.65, t + (broad - 0.5) * 0.7));
                col = mix(col, vec3(0.050, 0.018, 0.007), smoothstep(0.50, 0.68, line) * 0.65);
                col = mix(col, vec3(0.20, 0.14, 0.07), smoothstep(0.93, 1.0, t) * 0.6);
                rough = mix(0.42, 0.55, mid);
            } else if (part < 1.5) {
                // Its cup: small scales, one row over the next.
                vec2 g = vec2(turn * 20.0, t * 7.5);
                g.x += 0.5 * mod(floor(g.y), 2.0);
                float scale = 1.0 - smoothstep(0.18, 0.56, length((fract(g) - 0.5) * vec2(1.0, 0.85)));
                col = mix(vec3(0.030, 0.022, 0.012), vec3(0.165, 0.135, 0.072), scale) * mix(0.8, 1.15, broad);
                shut = 0.5 * (1.0 - scale);
                rough = 0.85;
            } else if (part < 2.5) {
                col = mix(vec3(0.150, 0.100, 0.050), vec3(0.260, 0.200, 0.105), mid);
                rough = 0.75;
            } else if (part < 3.5) {
                // A leaf of last year.
                float rib = 1.0 - smoothstep(0.015, 0.07, t), vein = 1.0 - smoothstep(0.03, 0.10, abs(fract(turn * 9.0 - t * 0.55) - 0.5));
                col = mix(vec3(0.105, 0.046, 0.014), vec3(0.215, 0.115, 0.040), smoothstep(0.3, 0.7, broad * 0.6 + mid * 0.4));
                col = mix(col, vec3(0.27, 0.17, 0.075), max(rib, vein * 0.45) * 0.7);
                col *= mix(1.0, 0.55, smoothstep(0.62, 0.72, fine * 0.4 + mid * 0.6));
                rough = 0.7;
            } else if (part < 4.5) {
                // A scale of a pine cone: nearly black where it grows, its thick end pale, with a knob in the middle.
                float end = smoothstep(0.55, 0.88, t + (mid - 0.5) * 0.12);
                col = mix(vec3(0.016, 0.009, 0.005), vec3(0.180, 0.105, 0.050), end) * mix(0.75, 1.2, broad);
                col = mix(col, vec3(0.27, 0.20, 0.12), smoothstep(0.95, 1.0, t) * 0.7);
                shut = 0.75 * (1.0 - smoothstep(0.1, 0.8, t));
                rough = 0.7;
            } else if (part < 5.5) {
                // A dry pod: leathery, darker over each seed, a seam down both edges.
                float seed = 0.5 + 0.5 * cos(t * 43.98), seam = 1.0 - smoothstep(0.02, 0.05, min(abs(turn - 0.5), min(turn, 1.0 - turn)));
                col = mix(vec3(0.150, 0.072, 0.030), vec3(0.062, 0.024, 0.011), seed * 0.7 + (broad - 0.5) * 0.7);
                col = mix(col, vec3(0.20, 0.12, 0.06), seam * 0.6);
                col *= mix(0.8, 1.2, fine);
                rough = 0.42;
            } else if (part < 6.5) {
                // A gum nut: weathered wood, a rim worn pale.
                float furrow = grain(vec3(turn * 6.0, t * 1.2, 0.6));
                col = mix(vec3(0.045, 0.029, 0.020), vec3(0.175, 0.130, 0.095), smoothstep(0.32, 0.66, furrow * 0.6 + fine * 0.4));
                col = mix(col, vec3(0.21, 0.15, 0.10), smoothstep(0.86, 0.96, t) * 0.6);
                shut = 0.3 * (1.0 - smoothstep(0.32, 0.55, furrow));
                rough = 0.82;
            } else {
                // Inside: dark, with red valves folded in.
                float valve = smoothstep(0.35, 0.5, abs(fract(turn * 4.0) - 0.5)) ;
                col = mix(vec3(0.230, 0.082, 0.036), vec3(0.030, 0.014, 0.009), max(valve, 1.0 - smoothstep(0.35, 0.75, t)));
                shut = 0.35;
                rough = 0.8;
            }
        } else if (uKind > 9.5) {
            // A triton's shell: x turns from the tip, y round the tube (0.5 outermost), from 2 inside its mouth, 4 the worn hole.
            float turn = vPart.x, round = vPart.y, lip = smoothstep(6.05, 6.2, turn);
            if (round < 1.5) {
                // Rows of chestnut crescents on cream, every third row pale; each row half a step on.
                float row = round * 17.0, id = floor(row), across = (fract(row) - 0.5) * 2.0;
                float step1 = turn * 19.0 + 0.5 * mod(id, 2.0) + (mid - 0.5) * 0.7 + 0.32 * across * across;
                float u = fract(step1), soft = clamp(fwidth(turn * 19.0) * 1.5, 0.06, 0.5);
                float mark = smoothstep(0.30 - soft, 0.30 + soft, u) * (1.0 - smoothstep(0.74 - soft, 0.74 + soft, u));
                float pale = step(mod(id, 3.0), 0.5);
                float hold = 1.0 - smoothstep(0.5, 1.6, fwidth(row));
                mark = mix(0.42, mark * (1.0 - 0.75 * pale) * smoothstep(1.0, 0.72, abs(across)), hold);
                col = mix(vec3(0.700, 0.500, 0.300), vec3(0.790, 0.700, 0.560), smoothstep(0.35, 0.65, broad));
                col = mix(col, vec3(0.560, 0.235, 0.070), smoothstep(0.05, 0.45, mark) * 0.75);
                col = mix(col, vec3(0.105, 0.036, 0.020), smoothstep(0.45, 0.85, mark));
                // Older turns have lain in the sun: rose and chalk.
                float old = 1.0 - smoothstep(1.2, 4.2, turn + (mid - 0.5));
                col = mix(col, mix(vec3(0.430, 0.255, 0.220), vec3(0.640, 0.540, 0.470), mid), old * 0.72);
                // Grime where one turn lies on the next.
                float seam = 1.0 - smoothstep(0.10, 0.24, min(round - 0.12, 0.90 - round));
                col *= 1.0 - 0.45 * seam;
                shut = seam * 0.5;
                col = mix(col, vec3(0.80, 0.56, 0.31), lip * 0.6);
                rough = mix(0.26, 0.46, fine) + old * 0.2;
            } else if (round < 3.5) {
                // The mouth: smooth as a cup, orange, paler at the lip, where dark teeth stand in pairs.
                float deep = 1.0 - smoothstep(5.62, 6.12, turn), a = (round - 2.0) * 26.0;
                col = mix(vec3(0.800, 0.410, 0.150), vec3(0.520, 0.170, 0.045), deep);
                float tooth = smoothstep(0.30, 0.36, abs(fract(a) - 0.5)) * smoothstep(6.10, 6.15, turn) * step(2.28, round) * step(round, 2.80);
                col = mix(col, vec3(0.085, 0.030, 0.018), tooth * 0.9);
                shut = deep * 0.8;
                rough = 0.17;
            } else { col = vec3(0.02, 0.012, 0.01); shut = 0.9; }
        } else if (uKind > 4.5) {
            float t = vPart.x;
            if (uKind < 5.5 || uKind > 8.5) {
                // A penny bun: y 0 the cap, 1 the sponge under it, 2 the foot. Over the fire all of it goes brown and dry.
                float done = step(8.5, uKind);
                vec3 cap = mix(vec3(0.175, 0.066, 0.022), vec3(0.330, 0.150, 0.055), smoothstep(0.35, 0.7, broad * 0.6 + mid * 0.4));
                cap = mix(cap, vec3(0.46, 0.31, 0.17), smoothstep(0.86, 1.0, t) * 0.7);
                vec3 foot = mix(vec3(0.52, 0.42, 0.29), vec3(0.68, 0.60, 0.46), mid);
                float net = smoothstep(0.42, 0.6, grain(vec3(atan(vOwn.z, vOwn.x + 1e-5) * 0.9, vOwn.y * 14.0, 0.3)));
                foot = mix(foot * 0.72, foot, net);
                foot = mix(foot, vec3(0.09, 0.062, 0.04), smoothstep(0.80, 1.0, t + (mid - 0.5) * 0.3) * (1.0 - done));
                vec3 sponge = vec3(0.56, 0.50, 0.29) * mix(0.75, 1.1, fine);
                col = vPart.y < 0.5 ? cap : (vPart.y < 1.5 ? sponge : foot);
                rough = vPart.y < 0.5 ? mix(0.34, 0.6, mid) : 0.8;
                shut = vPart.y > 0.5 && vPart.y < 1.5 ? 0.35 : 0.0;
                float burnt = smoothstep(0.50, 0.68, broad * 0.55 + mid * 0.45);
                col = mix(col, mix(col * vec3(0.72, 0.50, 0.30), vec3(0.030, 0.018, 0.012), burnt * 0.85), done);
                rough = mix(rough, 0.36, done * (1.0 - burnt));
            } else if (uKind < 6.5) {
                if (vPart.y > 0.5) {
                    float rib = max(1.0 - smoothstep(0.0, 0.05, t), 0.6 * (1.0 - smoothstep(0.03, 0.09, abs(fract(vOwn.x * 62.0 - t * 1.1) - 0.5))));
                    col = mix(mix(vec3(0.060, 0.115, 0.030), vec3(0.100, 0.165, 0.045), broad), vec3(0.20, 0.27, 0.10), rib * 0.6);
                    rough = 0.55;
                } else {
                    // Nearly black, and red where the sun has not finished with it.
                    col = mix(vec3(0.34, 0.020, 0.020), vec3(0.020, 0.010, 0.026), smoothstep(0.3, 0.95, t + (mid - 0.5) * 0.12));
                    glow = vec3(0.020, 0.002, 0.008) * (1.0 - clamp(dot(geo, eye), 0.0, 1.0)) * smoothstep(-0.05, 0.3, uSunDir.y);
                    rough = 0.17;
                }
            } else {
                // A trout: x from the nose to the tail, its back dark, its belly pale, spots between.
                float roast = step(7.5, uKind), up = vOwn.y / 0.034;
                if (vPart.y > 1.5) { col = mix(vec3(0.005), vec3(0.75), roast); rough = mix(0.08, 0.6, roast); }
                else {
                    vec3 back = vec3(0.045, 0.050, 0.020), side = vec3(0.205, 0.170, 0.070), belly = vec3(0.52, 0.46, 0.32);
                    col = mix(belly, side, smoothstep(-0.9, -0.4, up));
                    col = mix(col, back, smoothstep(0.05, 0.75, up + (mid - 0.5) * 0.3));
                    col = mix(col, vec3(0.42, 0.18, 0.13), 0.35 * (1.0 - smoothstep(0.05, 0.28, abs(up))) * smoothstep(0.15, 0.3, t));
                    vec2 cell = vOwn.xy * 92.0, id = floor(cell);
                    vec2 off2 = vec2(fract(sin(dot(id, vec2(12.9, 78.2))) * 437.5), fract(sin(dot(id, vec2(39.3, 11.1))) * 437.5));
                    float spot = (1.0 - smoothstep(0.15, 0.23, length(fract(cell) - 0.24 - off2 * 0.52))) * step(0.35, off2.x) * smoothstep(-0.35, 0.0, up);
                    col = mix(col, off2.y > 0.78 ? vec3(0.45, 0.05, 0.02) : vec3(0.018, 0.016, 0.012), spot);
                    float gill = (1.0 - smoothstep(0.004, 0.012, abs(t - 0.185 - 0.03 * (1.0 - up * up)))) * step(abs(up), 0.95) * step(vPart.y, 0.5);
                    col *= 1.0 - gill * 0.6;
                    if (vPart.y > 0.5) { col = mix(back, side, 0.45) * mix(0.75, 1.15, fine); }
                    rough = 0.24;
                    // Off the fire: gold, blistered, black where the flame reached it.
                    vec3 gold = mix(vec3(0.44, 0.215, 0.060), vec3(0.200, 0.080, 0.022), smoothstep(0.35, 0.65, mid * 0.6 + broad * 0.4));
                    gold *= mix(1.0, 0.72, smoothstep(0.0, 0.8, up));
                    float burnt = smoothstep(0.54, 0.70, broad * 0.5 + fine * 0.2 + mid * 0.3) + 0.8 * smoothstep(0.86, 0.98, t) + step(0.5, vPart.y) * 0.5;
                    float cut = (1.0 - smoothstep(0.004, 0.010, abs(fract((vOwn.x + vOwn.y * 0.35) * 21.0) - 0.5) / 21.0)) * smoothstep(0.25, 0.32, t) * (1.0 - smoothstep(0.66, 0.72, t)) * step(vPart.y, 0.5);
                    gold = mix(gold, vec3(0.62, 0.50, 0.33), cut * 0.8);
                    col = mix(col, mix(gold, vec3(0.022, 0.014, 0.010), clamp(burnt, 0.0, 0.9) * (1.0 - cut)), roast);
                    rough = mix(rough, 0.42, roast);
                    lean = roast * (vec3(grain(vOwn * 60.0), grain(vOwn * 60.0 + 0.4), grain(vOwn * 60.0 + 0.8)) - 0.5) * 0.6;
                }
            }
        } else {
            // Antler: x from the burr to a tip, y round it. Furrowed and brown below, rubbed pale at the points.
            float t = vPart.x;
            float furrow = grain(vec3(vPart.y * 3.0, vOwn.x * 5.0, vOwn.z * 5.0) + vec3(0.0, vOwn.y * 5.0, 0.0));
            float cut = smoothstep(0.36, 0.60, furrow);
            col = mix(vec3(0.120, 0.074, 0.040), vec3(0.420, 0.315, 0.205), cut);
            float pale = smoothstep(0.62, 0.97, t + (mid - 0.5) * 0.18);
            col = mix(col, vec3(0.68, 0.60, 0.47), pale);
            col *= mix(0.82, 1.15, fine);
            shut = (1.0 - cut) * 0.45 * (1.0 - pale);
            lean = (vec3(grain(vOwn * 48.0 + 0.1), grain(vOwn * 48.0 + 0.4), grain(vOwn * 48.0 + 0.8)) - 0.5) * 0.7 * (1.0 - pale * 0.8);
            rough = mix(0.72, 0.36, pale);
            if (uKind > 3.5) {
                // Carved: scraped smooth, a blow hole and two lines round it.
                float along = vPart.x;
                col = mix(vec3(0.33, 0.245, 0.150), vec3(0.50, 0.41, 0.28), smoothstep(0.3, 0.7, mid * 0.5 + broad * 0.5));
                float line = 1.0 - smoothstep(0.006, 0.011, min(abs(along - 0.30), abs(along - 0.345)));
                float hole = 1.0 - smoothstep(0.75, 1.0, length(vec2((along - 0.68) / 0.055, (abs(vPart.y - 0.25)) / 0.10)));
                col = mix(col, vec3(0.045, 0.028, 0.016), max(line * 0.8, hole));
                shut = max(line * 0.4, hole);
                lean *= 0.35;
                rough = 0.42;
            }
        }
        csm_DiffuseColor = vec4(col * mix(1.0, 0.72, uRain * 0.7), 1.0);
        csm_Emissive = glow;
        csm_AO = clamp(shut, 0.0, 1.0);
        csm_Roughness = clamp(rough * mix(1.0, 0.65, uRain), 0.08, 1.0);
        csm_FragNormal = normalize((viewMatrix * vec4(normalize(geo + lean), 0.0)).xyz);
    }
  `
};

/** Twisted cord: three strands about each other, on a tube whose uv.x runs along it. */
export const CORD_SHADER = {
  vertex: /* glsl */ `
    varying vec2 vTube;
    ${SURFACE_VARYINGS}
    void main() {
        vTube = uv;
        vSeed = 0.0;
        vOwn = position;
        vCut = normal;
        csm_Position = position;
        csm_Normal = normal;
        vAt = (modelMatrix * vec4(position, 1.0)).xyz;
        vFacing = normalize(mat3(modelMatrix) * normal);
    }
  `,
  fragment: /* glsl */ `
    ${SURFACE_FRAGMENT}
    uniform vec3 uTint;
    uniform float uTwists;
    varying vec2 vTube;
    void main() {
        vec2 m = vec2(vTube.y * 3.0 + vTube.x * uTwists * 3.0, vTube.x * uTwists);
        float s = fract(m.x) * 2.0 - 1.0; // across one strand, -1 .. 1
        float full = sqrt(max(1.0 - s * s, 0.0));
        float hair = texture(uNoiseTexture, vec3(m.x * 0.9, m.y * 0.16, 0.3)).g;
        float broad = texture(uNoiseTexture, vOwn * 9.0).r;
        float seen = 1.0 - smoothstep(0.4, 1.0, fwidth(m.x));
        // Each strand is itself twisted, the other way, from a few yarns, and each yarn from single hairs.
        float yarns = m.x * 5.0 - vTube.x * uTwists * 7.0 + (hair - 0.5) * 0.7, y = fract(yarns) * 2.0 - 1.0;
        float close = 1.0 - smoothstep(0.25, 0.8, fwidth(yarns)), yarn = sqrt(max(1.0 - y * y, 0.0));
        float strayAt = texture(uNoiseTexture, vec3(yarns * 0.55, m.y * 0.35, 0.8)).b;
        vec3 col = uTint * mix(0.8, mix(0.14, 1.15, full), seen) * mix(0.65, 1.35, hair) * mix(0.75, 1.2, broad);
        col *= mix(1.0, mix(0.42, 1.12, yarn) * mix(0.6, 1.4, strayAt), close);
        // Dry grass is not one colour: straw and grey among the brown.
        col = mix(col, col * vec3(1.18, 1.10, 0.86), smoothstep(0.5, 0.75, strayAt) * close);
        col *= mix(1.0, 0.6, uRain * 0.8);
        csm_DiffuseColor = vec4(col, 1.0);
        csm_Roughness = 0.93;
        vec3 N = normalize(normalize(vFacing) + tilt(m, vec2(s * 0.95 + (hair - 0.5) * 0.7 + y * 0.45 * close, 0.0)) * seen);
        csm_FragNormal = normalize((viewMatrix * vec4(N, 0.0)).xyz);
    }
  `
};

/** A rope out in the world: its points are moved by hand, so it says where each was a frame ago. */
export const ROPE_SHADER = {
  vertex: CORD_SHADER.vertex
    .replace('varying vec2 vTube;', 'varying vec2 vTube;\n    attribute vec3 aLast;')
    .replace('csm_Position = position;', 'csm_Position = position;\n        csm_LocalLast = aLast;'),
  fragment: CORD_SHADER.fragment,
};

/**
 * FLORA_SHADER - Bioluminescent organic material
 * Creates cell structure, internal veins, and pulsing glow effects.
 * Used for Lumina flora items in all contexts.
 */
export const FLORA_SHADER = {
  vertex: `
    uniform float uTime;
    uniform float uSeed;
    varying vec3 vPos;
    varying vec3 vWorldNormal;
    varying float vPulse;

    void main() {
        vPos = position;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);

        // Breathing pulse
        float pulse = sin(uTime * 2.0 + uSeed) * 0.35 + 1.15;
        vPulse = pulse;

        // Subtle vertex displacement for organic feel
        // Pods are ~3 cm: a gentle breath, not a 2 cm swell.
        float breathe = sin(uTime * 1.5 + uSeed + position.y * 3.0) * 0.004;
        vec3 pos = position;
        pos += normal * breathe * pulse;

        csm_Position = pos;
    }
  `,
  fragment: `
    precision highp sampler3D;
    uniform float uTime;
    uniform float uSeed;
    uniform vec3 uColor;
    uniform sampler3D uNoiseTexture;
    varying vec3 vPos;
    varying vec3 vWorldNormal;
    varying float vPulse;

    void main() {
        // Multi-scale noise for organic detail
        vec3 noiseCoord = vPos * 3.0 + vec3(uSeed * 0.1);
        float nBase = texture(uNoiseTexture, noiseCoord * 0.3).r;
        float nFine = texture(uNoiseTexture, noiseCoord * 0.8).g;
        float nMicro = texture(uNoiseTexture, noiseCoord * 2.0).b;

        // Cell structure pattern
        float cells = smoothstep(0.4, 0.6, nFine);
        float membranes = smoothstep(0.55, 0.6, nMicro);

        // Internal glow veins - pulsing with time
        float veinPhase = sin(uTime * 3.0 + vPos.y * 8.0 + uSeed) * 0.5 + 0.5;
        float veins = smoothstep(0.6, 0.75, nBase + veinPhase * 0.2);

        // Base dark color with subtle variation
        vec3 baseColor = vec3(0.08, 0.1, 0.12);
        baseColor *= 0.8 + nFine * 0.4;

        // Color variation in the glow
        vec3 glowColor = uColor;
        glowColor.r *= 0.9 + nMicro * 0.2;
        glowColor.g *= 1.0 + (nFine - 0.5) * 0.1;
        glowColor.b *= 1.0 + nBase * 0.15;

        // Subsurface scattering simulation
        float fresnel = 1.0 - abs(dot(normalize(vWorldNormal), vec3(0.0, 1.0, 0.0)));
        fresnel = pow(fresnel, 2.0);
        float subsurface = fresnel * 0.3 + 0.1;

        // Apply membrane darkening
        baseColor *= 1.0 - membranes * 0.3;

        // Add internal glow through the membrane
        vec3 internalGlow = glowColor * (cells * 0.4 + veins * 0.6);
        baseColor += internalGlow * subsurface;

        csm_DiffuseColor = vec4(baseColor, 1.0);

        // Emissive with vein modulation and pulse
        float glowIntensity = 1.35 * vPulse;
        glowIntensity *= 0.7 + veins * 0.4 + cells * 0.2;
        glowIntensity *= 1.0 + fresnel * 0.3;
        csm_Emissive = glowColor * glowIntensity;

        // Variable roughness - cells are shinier
        float rough = 0.5 - cells * 0.15 + membranes * 0.1;
        csm_Roughness = clamp(rough, 0.25, 0.6);
    }
  `
};

/**
 * Copper beaten by hand: nuggets and straps in the fire (uHot 0..1), and the
 * finished blade. uZoom: how fine its patterns are for the size of the mesh;
 * uGround: from this height (y) up it was rubbed bright on a stone (the edge).
 */
export const COPPER_SHADER = {
  vertex: /* glsl */ `
    varying vec3 vAt;
    varying vec3 vN;
    varying vec3 vAxisX;
    varying vec3 vAxisY;
    varying vec3 vAxisZ;
    void main() {
      vAt = position;
      vN = normal;
      vAxisX = (modelMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz;
      vAxisY = (modelMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
      vAxisZ = (modelMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz;
      csm_Position = position;
      csm_Normal = normal;
    }
  `,
  fragment: /* glsl */ `
    uniform highp sampler3D uNoiseTexture;
    uniform vec3 uDeep;
    uniform vec3 uFace;
    uniform vec3 uKeen;
    uniform float uHot;
    uniform float uZoom;
    uniform float uGround;
    varying vec3 vAt;
    varying vec3 vN;
    varying vec3 vAxisX;
    varying vec3 vAxisY;
    varying vec3 vAxisZ;
    // Height of the hammered face: shallow round marks side by side.
    float hammered(vec3 p) {
      vec3 cell = floor(p), f = p - cell;
      float near = 1.0;
      for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) {
        vec3 o = vec3(float(i), float(j), float(k));
        vec3 q = cell + o;
        vec3 r = fract(sin(vec3(dot(q, vec3(12.7, 31.1, 7.4)), dot(q, vec3(26.9, 18.3, 24.6)), dot(q, vec3(11.3, 27.1, 12.4)))) * 4375.85);
        near = min(near, length(o + r * 0.8 - f));
      }
      return near * near;
    }
    void main() {
      vec3 at = vAt * uZoom;
      float broad = texture(uNoiseTexture, at * 0.23).r, fine = texture(uNoiseTexture, at * 1.1 + 0.3).g;
      float clean = smoothstep(0.22, 0.70, broad + (fine - 0.5) * 0.5);
      // The edge was rubbed on a wet stone: bright, with fine lines along the way it was drawn.
      float curve = vAt.y + 5.0 * vAt.x * vAt.x;
      float ground = smoothstep(uGround, uGround + 0.012, curve + (fine - 0.5) * 0.008);
      float lines = texture(uNoiseTexture, vec3(vAt.x * 60.0, vAt.y * 4.0, 0.4)).r;
      vec3 metal = mix(uDeep, uFace, clean);
      metal = mix(metal, uKeen * mix(0.75, 1.02, lines), ground);
      // Heat leaves a dark skin on it.
      csm_DiffuseColor = vec4(mix(metal, vec3(0.05, 0.03, 0.025), uHot * 0.7), 1.0);
      csm_Roughness = mix(mix(mix(0.55, 0.33, clean), 0.22 + 0.16 * lines, ground), 0.75, uHot);
      csm_Metalness = mix(mix(0.88, 1.0, max(clean, ground)), 0.0, uHot);
      float marks = (1.0 - ground) * (1.0 - uHot) * smoothstep(1.5, 4.0, uZoom);
      if (marks > 0.01) {
        vec3 p = vAt * uZoom * 7.0;
        float h = hammered(p), e = 0.06;
        vec3 slope = vec3(hammered(p + vec3(e, 0.0, 0.0)), hammered(p + vec3(0.0, e, 0.0)), hammered(p + vec3(0.0, 0.0, e))) - h;
        vec3 n = normalize(vN);
        slope -= n * dot(slope, n);
        n = normalize(n - slope / e * 0.24 * marks);
        csm_FragNormal = normalize((viewMatrix * vec4(vAxisX * n.x + vAxisY * n.y + vAxisZ * n.z, 0.0)).xyz);
        csm_DiffuseColor.rgb *= mix(1.0, 0.82 + 0.3 * smoothstep(0.0, 0.35, h), marks);
      }
      float glow = smoothstep(0.35, 1.0, uHot) * mix(0.55, 1.15, smoothstep(0.3, 0.7, fine));
      csm_Emissive = mix(vec3(0.16, 0.006, 0.0), vec3(0.30, 0.040, 0.0), glow) * glow * 0.6;
    }
  `
};
