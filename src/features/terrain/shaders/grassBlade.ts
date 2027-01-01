import { STANDS_GLSL } from '../logic/standing';
import { BURN_GLSL } from '@core/graphics/burns';
import { GROUND_ATLAS_GLSL } from '../logic/groundAtlas';
import { WEAR_GLSL } from '../logic/swardWear';
import { SHADE_GLSL, SHADED_HEIGHT } from '../logic/woodShade';
import { MEADOW_TINT_GLSL } from './meadowTint';

/**
 * A blade of grass in two halves. The rules (`chooseBlade`) say once per blade whether it stands here
 * and how: where its foot is, its colours, how long it is, how far it is bent. The shape (`shapeBlade`)
 * puts each of its corners in place from that.
 *
 * With WebGPU the rules run ahead of the picture, in `SIEVE`, which keeps only the blades that stand
 * and can be seen (`GrassField.tsx`); each corner then reads what was found (`KEPT_VERTEX`). On WebGL 2
 * both halves run for every corner of every blade (`VERTEX`). The text is the same one.
 */

/** What the rules find out and the shape needs. */
const FOUND = /* glsl */ `
  vec3 bFoot;
  vec3 bUp;
  vec2 bBend;     // how far over, and which way
  vec2 bBendLast; // the same a frame ago
  vec3 bRoot;
  vec3 bTip;
  vec3 bStraw;
  float bLong;    // 0: no blade here
  float bWide;
  float bLow;     // pressed flat: how high it still reaches
  float bLight;
  float bFlat;
  float bStalk;
  float bDry;
`;

const RULES = /* glsl */ `
  ${STANDS_GLSL}
  ${GROUND_ATLAS_GLSL}
  ${MEADOW_TINT_GLSL}
  ${BURN_GLSL}
  ${WEAR_GLSL}
  ${SHADE_GLSL}
  uniform float uTime;
  uniform float uTimeLast;
  uniform float uPatch;
  uniform vec2 uRange;
  uniform vec2 uDense;     // share of blades kept at the near and far edge
  uniform vec2 uWidth;
  uniform float uRain;

  vec4 h42(vec2 p) {
    vec4 q = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
    q += dot(q, q.wzxy + 33.33);
    return fract((q.xxyz + q.yzzw) * q.zywx);
  }

  // Wind: gusts roll over the field; the tips flutter.
  vec2 windAt(vec2 xz, vec4 r, vec2 dir, float time) {
    float gust = textureLod(uMeadowMap, (xz - vec2(0.92, 0.38) * time * 7.0) / 256.0, 1.0).a;
    gust = smoothstep(0.35, 0.95, gust);
    float flutter = sin(time * (3.2 + r.y * 2.6) + r.x * 30.0 + xz.x * 0.7) * (0.06 + 0.16 * gust);
    return vec2(0.92, 0.38) * (0.10 + 0.75 * gust) + dir.yx * flutter;
  }

  // blade: xy place in the square 0..1, zw random. corner: xz corner of the square, y quarter turns.
  void chooseBlade(vec4 blade, vec3 corner) {
    bLong = 0.0;
    vec2 q = blade.xy - 0.5;
    int turn = int(corner.y + 0.5);
    if (turn == 1) q = vec2(-q.y, q.x); else if (turn == 2) q = -q; else if (turn == 3) q = vec2(q.y, -q.x);
    vec2 xz = corner.xz + (q + 0.5) * uPatch;
    vec2 toCam = xz - cameraPosition.xz;
    float dist = length(toCam);

    // Thin out with distance, widening what is left, so rings meet unseen.
    float k = clamp((dist - uRange.x) / (uRange.y - uRange.x), 0.0, 1.0);
    float keep = mix(uDense.x, uDense.y, k);
    float grow = 1.0 - smoothstep(keep - 0.08, keep, blade.z);
    if (grow < 0.02) return;
    vec4 r = h42(floor(xz * 331.0) + 17.0);
    vec3 up;
    float biome;
    vec4 g = groundAt(xz, r.zw, up, biome);
    grow *= step(0.5, g.w);
    grow *= smoothstep(mix(0.08, 0.6, r.x), mix(0.35, 0.95, r.x), g.y);
    grow *= smoothstep(r.y * 0.6, r.y * 0.6 + 0.4, standsHere(xz) * (1.0 - smoothstep(86.0, 103.0, dist))); // goes with the ground it stands on, and before its ring ends
    // Too steep to hold turf.
    grow *= smoothstep(0.48, 0.66, up.y + (r.y - 0.5) * 0.16);
    if (grow < 0.02) return;
    grow *= 1.0 - burnAt(vec3(xz.x, g.x, xz.y), r.y - 0.5);

    // In a wood it stands in thin tufts, with fallen leaves between them, and leaves the foot of a trunk to moss.
    vec2 wood = shadeAt(xz + (r.zw - 0.5) * 0.8);
    float tuft = wood.x > 0.02 ? tuftAt(xz) : 1.0;
    grow *= 1.0 - step(fract(r.x * 5.77 + r.w), wood.x * mix(0.94, 0.30, tuft));
    grow *= 1.0 - step(fract(r.y * 7.31 + r.z), wood.y * 0.85);
    // None in a brook or on its trodden bank; long and green just beyond.
    float brook = brookAt(xz);
    grow *= 1.0 - smoothstep(0.33, 0.45, brook + (r.w - 0.5) * 0.16);
    float lush = smoothstep(0.02, 0.25, brook);
    if (grow < 0.02) return;

    Meadow m = meadowAt(xz, biome);
    m.height *= mix(1.0, mix(${(SHADED_HEIGHT * 0.65).toFixed(3)}, ${(SHADED_HEIGHT * 1.15).toFixed(3)}, tuft), wood.x);
    m.height *= 1.0 + 0.45 * lush; m.dry *= 1.0 - 0.9 * lush;
    m.seed *= 1.0 - wood.x; m.dry *= 1.0 - 0.7 * wood.x;
    m.tip = mix(m.tip, m.tip * vec3(0.72, 0.92, 0.78), wood.x);
    // The last of it round a sleeping hollow is short, bleached straw; where life comes back it is young and green.
    float dying = bakedAt(xz).y * (1.0 - smoothstep(0.45, 0.97, g.y + (r.w - 0.5) * 0.2)) * (1.0 - smoothstep(0.0, 0.12, lifeAt(xz)));
    m.dry = mix(m.dry, 1.0, dying); m.height *= 1.0 - 0.35 * dying; m.seed *= 1.0 - dying;
    // Sward: tussocks of long grass among short turf.
    float len = m.height * mix(0.6, 1.25, r.y * r.y) * grow;
    float lean = mix(0.35, 1.35, r.z) * mix(0.8, 1.25, uRain);
    float stalk = step(1.0 - m.seed, r.w);
    if (stalk > 0.5) { len *= 1.75; lean *= 0.45; }
    // Eaten: short, each blade bitten at its own height. Trodden: it lies the way the feet went.
    vec4 worn = wearAt(xz + (r.xy - 0.5) * 0.3);
    float flat01 = smoothstep(0.0, 0.6, worn.y);
    len *= 1.0 - worn.x * mix(0.55, 0.85, r.x) * (stalk > 0.5 ? 1.12 : 1.0);
    float ang = r.x * 6.2831853;
    vec2 dir = vec2(cos(ang), sin(ang));

    // Step aside for the walker.
    float ad = max(dist, 0.02);
    float press = (1.0 - smoothstep(0.15, 0.75, ad)) * step(abs(cameraPosition.y - g.x - 1.2), 1.6);
    vec2 pushed = toCam / ad * press * 2.2 + dir * lean + (worn.zw + dir * 0.3) * flat01 * mix(0.9, 1.7, r.y);

    bFoot = vec3(xz.x, g.x - 0.02 - (1.0 - up.y) * 0.1, xz.y);
    bUp = up;
    bBend = pushed + windAt(xz, r, dir, uTime) * (1.0 - 0.7 * flat01);
    bBendLast = bBend;
    // Where it was a frame ago, or it drags a pale trail through the picture. Too small to see far off.
    if (uRange.x < 40.0) bBendLast = pushed + windAt(xz, r, dir, uTimeLast) * (1.0 - 0.7 * flat01);
    float bright = mix(0.78, 1.2, r.y);
    bRoot = m.root * bright; bTip = m.tip * bright; bStraw = m.straw * bright;
    bLong = len;
    bWide = mix(uWidth.x, uWidth.y, k) * mix(0.75, 1.3, r.y);
    bLow = 1.0 - mix(0.55, 0.88, r.x) * flat01;
    bLight = g.z;
    bFlat = max(worn.x, flat01);
    bStalk = stalk;
    bDry = step(1.0 - m.dry, fract(r.z * 7.13));
  }
`;

const SHAPE = /* glsl */ `
  varying float vT;
  varying float vSide;
  varying vec3 vBladeColor;
  varying vec3 vBladeN;
  varying float vGi;
  varying float vFlat;

  // A blade is an arc: it starts upright and bends over. xy how far over, z how far up, for a blade one unit long.
  vec3 arcOf(vec2 bend, float t) {
    float bl = length(bend);
    float a = min(bl * 1.05, 1.9);
    float c = a < 0.02 ? 0.0 : (1.0 - cos(a * t)) / a;
    return vec3(bend / max(bl, 1e-3) * c, a < 0.02 ? t : sin(a * t) / a);
  }

  // across: -1 left edge, 1 right edge; t: 0 foot, 1 tip.
  void shapeBlade(float across, float t) {
    vT = t; vSide = across; vGi = bLight; vFlat = bFlat;
    float bl = length(bBend);
    float a = min(bl * 1.05, 1.9);
    vec2 bd = bBend / max(bl, 1e-3);
    vec3 along = normalize(vec3(bd.x * sin(a * t), cos(a * t) * bLow, bd.y * sin(a * t)) + 1e-4);
    vec3 rise = normalize(mix(vec3(0.0, 1.0, 0.0), bUp, 0.45));
    vec3 arc = arcOf(bBend, t), arcLast = arcOf(bBendLast, t);
    arc.z *= bLow; arcLast.z *= bLow;
    vec3 p = bFoot + rise * (arc.z * bLong) + vec3(arc.x, 0.0, arc.y) * bLong;

    vec3 side = normalize(vec3(-bd.y, 0.0, bd.x) + 1e-4);
    // Turn blades partly to the eye: edge-on blades vanish and shimmer.
    float dist = length(bFoot.xz - cameraPosition.xz);
    vec3 eye = normalize(cameraPosition - bFoot);
    vec3 face = normalize(cross(along, eye) + 1e-4);
    if (dot(face, side) < 0.0) face = -face;
    side = normalize(mix(side, face, 0.35 + 0.4 * smoothstep(8.0, 40.0, dist)));
    float prof = (1.0 - t * t) * mix(0.75, 1.0, smoothstep(0.0, 0.25, t));
    if (bStalk > 0.5) prof = 0.28 + 1.25 * smoothstep(0.62, 0.78, t) * (1.0 - smoothstep(0.86, 1.0, t));
    p += side * (across * bWide * prof);

    vec3 n = normalize(cross(side, along));
    if (dot(n, eye) < 0.0) n = -n;
    n = normalize(n + side * across * 0.55);
    // Up close each blade catches light by itself; far away the field does.
    vBladeN = normalize(mix(n, bUp, mix(0.5, 0.86, smoothstep(6.0, 45.0, dist))));

    vec3 col = mix(bRoot, bTip, smoothstep(0.05, 1.0, t));
    col = mix(col, bStraw * mix(0.7, 1.1, t), bDry * mix(0.5, 0.95, t));
    vBladeColor = mix(col, bStraw * mix(0.8, 1.15, smoothstep(0.6, 0.9, t)), bStalk * smoothstep(0.25, 0.7, t));
    csm_Position = p;
    csm_PositionLast = p - rise * ((arc.z - arcLast.z) * bLong) - vec3(arc.x - arcLast.x, 0.0, arc.y - arcLast.y) * bLong;
    csm_Normal = vBladeN;
  }

  void noBlade() {
    vT = 0.0; vSide = 0.0; vGi = 0.0; vFlat = 0.0;
    vBladeColor = vec3(0.0); vBladeN = vec3(0.0, 1.0, 0.0);
    csm_Position = vec3(0.0, -9999.0, 0.0);
    csm_PositionLast = csm_Position;
    csm_Normal = vBladeN;
  }
`;

/** Rules and shape for every corner of every blade (WebGL 2). */
export const VERTEX = /* glsl */ `
  #define SWAYS
  attribute vec4 aBlade;
  attribute vec3 aPatch;
  ${FOUND}
  ${RULES}
  ${SHAPE}
  void main() {
    chooseBlade(aBlade, aPatch);
    if (bLong > 0.0) { shapeBlade(position.x, position.y); } else { noBlade(); }
  }
`;

/** Numbers a kept blade is written down in: three rows of four. */
export const BLADE_ROWS = 3;
/** Distance steps of a ring (`GrassField.tsx`). */
export const STEPS = 5;

/**
 * Before the picture, once per blade (WebGPU): what stands and can be seen is written to a list. From outside:
 * `squareRow` and `bladeRow` read what to look at, `claimBlade` gives the next free place in this ring's
 * part of the list (-1: full), `keepRow` writes.
 */
export const SIEVE = /* glsl */ `
  ${FOUND}
  ${RULES}
  uniform vec4 uSteps[${STEPS}];  // x: the first blade of this step, y: blades to a square, z: its first square
  uniform vec4 uSight[6];         // the sides of the view
  uniform float uTotal;

  // Small numbers keep their steps fine: the square root is what is written.
  uint threeTens(vec3 c) {
    uvec3 q = uvec3(sqrt(clamp(c, 0.0, 1.0)) * 1023.0 + 0.5);
    return q.x | (q.y << 10u) | (q.z << 20u);
  }

  void main() {
    int k = gl_InstanceID;
    if (k < int(uTotal)) {
      vec4 step0 = uSteps[0];
      for (int i = 1; i < ${STEPS}; i++) {
        vec4 later = uSteps[i];
        if (k >= int(later.x)) { step0 = later; }
      }
      int off = k - int(step0.x), per = int(step0.y);
      int square = off / per;
      chooseBlade(bladeRow(off - square * per), squareRow(int(step0.z) + square).xyz);
      if (bLong > 0.0) {
        float inside = 1.0;
        for (int i = 0; i < 6; i++) {
          vec4 wall = uSight[i];
          inside = min(inside, step(-bLong - 0.1, dot(wall.xyz, bFoot) + wall.w));
        }
        if (inside > 0.5) {
          int at = claimBlade();
          if (at >= 0) {
            keepRow(at * ${BLADE_ROWS}, uvec4(floatBitsToUint(bFoot.x), floatBitsToUint(bFoot.y), floatBitsToUint(bFoot.z), packSnorm2x16(bUp.xz)));
            keepRow(at * ${BLADE_ROWS} + 1, uvec4(packHalf2x16(bBend), packHalf2x16(bBend - bBendLast), threeTens(bRoot), threeTens(bTip)));
            keepRow(at * ${BLADE_ROWS} + 2, uvec4(threeTens(bStraw), packHalf2x16(vec2(bLong, bWide)), packUnorm4x8(vec4(bLight, bFlat, bLow, (bStalk + bDry * 2.0) / 3.0)), 0u));
          }
        }
      }
    }
  }
`;

/** Blades drawn by one instance: single blades as instances of three corners starve some chips. */
export const BUNCH = 64;

/** The corners of what was kept. `position.z` is the blade's number in its bunch. */
export const KEPT_VERTEX = /* glsl */ `
  #define SWAYS
  uniform float uFirst;
  ${FOUND}
  ${SHAPE}
  vec3 ofThreeTens(uint c) {
    vec3 s = vec3(float(c & 1023u), float((c >> 10u) & 1023u), float((c >> 20u) & 1023u)) / 1023.0;
    return s * s;
  }
  void main() {
    int at = (int(uFirst) + gl_InstanceID * ${BUNCH} + int(position.z + 0.5)) * ${BLADE_ROWS};
    uvec4 a = keptRow(at);
    uvec4 b = keptRow(at + 1);
    uvec4 c = keptRow(at + 2);
    vec2 size = unpackHalf2x16(c.y);
    bLong = size.x; bWide = size.y;
    if (bLong > 0.0) {
      bFoot = vec3(uintBitsToFloat(a.x), uintBitsToFloat(a.y), uintBitsToFloat(a.z));
      vec2 lean = unpackSnorm2x16(a.w);
      bUp = vec3(lean.x, sqrt(max(1.0 - dot(lean, lean), 0.0)), lean.y);
      bBend = unpackHalf2x16(b.x);
      bBendLast = bBend - unpackHalf2x16(b.y);
      bRoot = ofThreeTens(b.z); bTip = ofThreeTens(b.w); bStraw = ofThreeTens(c.x);
      vec4 rest = unpackUnorm4x8(c.z);
      bLight = rest.x; bFlat = rest.y; bLow = rest.z;
      float kind = floor(rest.w * 3.0 + 0.5);
      bDry = step(1.5, kind); bStalk = kind - 2.0 * bDry;
      shapeBlade(position.x, position.y);
    } else { noBlade(); }
  }
`;

export const FRAGMENT = /* glsl */ `
  #define SUN_CHEAP
  varying float vT;
  varying float vSide;
  varying vec3 vBladeColor;
  varying vec3 vBladeN;
  varying float vGi;
  varying float vFlat;
  // Sunlight through the blade (used by the light loop, core/render/airAndSun.ts).
  #define LEAF_TRANSMIT (vBladeColor * vec3(1.25, 1.35, 0.55) * smoothstep(0.1, 0.8, vT) * 0.9)
  void main() {
    csm_FragNormal = normalize((viewMatrix * vec4(vBladeN, 0.0)).xyz);
    // Down in the sward little light arrives.
    float deep = mix(mix(0.30, 0.6, vFlat), 1.0, smoothstep(0.0, 0.75, vT));
    vec3 col = vBladeColor * mix(deep, 1.0, 0.25);
    col *= 1.0 - 0.18 * (1.0 - abs(vSide)); // mid rib
    csm_DiffuseColor = vec4(col, 1.0);
    csm_AO = 1.0 - deep * vGi;
    csm_Roughness = 0.62;
    csm_Metalness = 0.0;
  }
`;
