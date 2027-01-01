import { CACTUS_FLESH, CACTUS_GLSL, CACTUS_SPINES, SPINE_LENGTH } from './cactusGrowth';
import { AIR_BLOCK_GLSL } from '@core/render/airBlock';
import * as THREE from 'three';
import { litMaterial } from '@core/render/materials';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { SNOW_ON_GLSL, WINTER_GLSL, uWinter } from '@features/terrain/logic/winterMap';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { getLeafTexture } from './leafAtlas';
import { STANDS_GLSL, uStands } from '@features/terrain/logic/standing';
import { scanTexture, type WoodSkin } from '@core/graphics/scans';

/**
 * Bark and leaves of every tree: standing (instanced), felled (single mesh) and
 * the stumps they leave. One source, so a tree never changes look when it falls.
 */

/**
 * A struck tree shudders: trunk and crown shake and settle over ~1 s. One
 * shared hit (uTreeHitPos/uTreeHitTime, set by useTerrainInteraction) picks
 * the instance whose base is there; the rest of the forest is untouched.
 */
const TREE_MOTION_GLSL = /* glsl */ `
  uniform float uTime;
  uniform float uTimeLast;
  uniform vec3 uTreeHitPos;
  uniform float uTreeHitTime;
  uniform vec4 uBrush;
  uniform vec4 uBrushLast;
  #ifdef USE_INSTANCING
    vec3 treeOrigin() { return instanceMatrix[3].xyz; }
    // The wind has a standing tree; one that lies on the ground is still.
    float treeStands() { return smoothstep(0.6, 0.98, (modelMatrix * vec4(0.0, 1.0, 0.0, 0.0)).y); }
  #else
    vec3 treeOrigin() { return vec3(0.0); }
    float treeStands() { return 0.0; }
  #endif
  float treeSeed() { return fract(dot(treeOrigin().xz, vec2(0.7131, 0.5317))); }
  float treeHitShake(float heightFactor, float time) {
    #ifdef USE_INSTANCING
      vec3 o = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
      float ht = time - uTreeHitTime;
      float near = 1.0 - step(0.8, distance(o.xz, uTreeHitPos.xz));
      float live = step(0.0, ht) * (1.0 - step(1.6, ht));
      return near * live * exp(-ht * 4.0) * sin(ht * 24.0) * heightFactor;
    #else
      return 0.0;
    #endif
  }
  // A body goes through: leaves and twigs part round it, and shiver as it passes. Trunk and limbs stay.
  vec3 brushed(vec3 p, float give, vec4 body, float time) {
    if (give < 0.05) return p;
    #ifdef USE_INSTANCING
      mat4 world = modelMatrix * instanceMatrix;
    #else
      mat4 world = modelMatrix;
    #endif
    vec3 at = (world * vec4(p, 1.0)).xyz;
    vec3 away = at - vec3(body.x, clamp(at.y, body.y - 0.7, body.y + 0.6), body.z);
    float d2 = dot(away, away);
    if (d2 > 9.0) return p;
    float d = sqrt(d2);
    // Pushed out to the skin of the body, more than up or down; what is a metre off hardly knows.
    vec3 move = away / max(d, 0.08) * vec3(1.0, 0.6, 1.0) * 0.52 * (1.0 - smoothstep(0.15, 1.25, d));
    float near = 1.0 - smoothstep(0.6, 3.0, d);
    move += vec3(sin(time * 15.0 + at.x * 5.0 + at.y * 3.0), 0.7 * sin(time * 17.0 + at.z * 4.0), cos(time * 13.0 + at.z * 5.0 - at.y * 4.0)) * 0.045 * near * near * body.w;
    move *= give;
    // Back into the tree: it is only turned and evenly scaled.
    vec3 ax = world[0].xyz, ay = world[1].xyz, az = world[2].xyz;
    return p + vec3(dot(move, ax), dot(move, ay), dot(move, az)) / max(dot(ax, ax), 1e-6);
  }
  // The whole crown leans with the gusts, boughs nod, leaves flutter.
  vec3 treeSway(vec3 p, float limb, float leaf, float time) {
    float s = treeSeed() * 6.2831;
    float gust = 0.55 + 0.45 * sin(time * 0.37 + s + p.y * 0.05);
    float bough = sin(time * 1.3 + s + dot(p, vec3(0.6, 0.3, 0.5)));
    vec3 d = vec3(0.92, 0.0, 0.38) * (0.010 * gust * clamp(p.y * p.y * 0.05, 0.0, 6.0));
    d += vec3(0.7, 0.35, 0.5) * bough * gust * 0.055 * limb;
    d += vec3(sin(time * 5.1 + p.x * 9.0 + s), cos(time * 4.3 + p.z * 9.0), sin(time * 4.7 + p.y * 8.0)) * leaf * gust * 0.014;
    float shudder = treeHitShake(clamp(p.y / 6.0, 0.0, 1.5), time);
    vec3 swayed = p + d * treeStands() + vec3(0.07, 0.0, 0.045) * shudder * (1.0 + leaf);
    return brushed(swayed, limb, time == uTimeLast ? uBrushLast : uBrush, time);
  }
  // Where that was a frame ago, in the object: without it a crown smears in the wind.
  vec3 treeSwayLast(vec3 p, float limb, float leaf) {
    vec3 was = treeSway(p, limb, leaf, uTimeLast);
    #ifdef USE_INSTANCING
      was = (instanceMatrix * vec4(was, 1.0)).xyz;
    #endif
    return was;
  }
`;

/**
 * The tree of a woken hollow (`#define LUMINA`): an oak like any other that grows
 * before your eyes, with a little turquoise light left in it.
 */
const LUMINA_GLSL = /* glsl */ `
  uniform float uGrowth;     // 0 .. 1
  uniform float uGrowthLast; // a frame ago
  uniform float uReach;      // the farthest twig from the root, metres along the wood
  attribute vec4 aBorn;      // the middle of its bough (a leaf: where it leaves the twig); how far along the wood
  // The way a tree does grow: the sap climbs from the root along the wood, every bough gets longer at
  // its tip and thicker behind it, and all the while the whole of it gets bigger. So at any moment
  // it is a whole, smaller tree, and nothing ever hangs in the air.
  float sap(float growth) { return growth * uReach * 1.28; }
  #ifdef HEART
    float grownSize(float growth) { return 1.0; } // it stands already; only its leaves are new
  #else
    float grownSize(float growth) { return mix(0.30, 1.0, growth * (2.0 - growth)); }
  #endif
  // 0 where the sap has just got to, 1 when it is as thick as it will be.
  float woodAge(float growth) { return clamp((sap(growth) - aBorn.w) / (uReach * 1.28 - aBorn.w), 0.0, 1.0); }
  vec3 grownWood(vec3 p, vec3 before, float growth) {
    vec3 way = aBorn.xyz - before;
    float len = length(way);
    float there = len < 1e-4 ? 1.0 : clamp((sap(growth) - aBorn.w + len) / len, 0.0, 1.0);
    return (before + way * there + (p - aBorn.xyz) * pow(woodAge(growth), 0.5)) * grownSize(growth);
  }
  // A spray opens once the sap has passed its place by a little.
  float leafOpen(float rand, float growth) { return smoothstep(0.0, 1.0, (sap(growth) - aBorn.w - rand * 0.05 * uReach) / (uReach * 0.20)); }
  vec3 grownLeaf(vec3 p, float rand, float growth) { return (aBorn.xyz + (p - aBorn.xyz) * leafOpen(rand, growth)) * grownSize(growth); }
`;
const LUMINA_LIGHT = 'vec3(0.123, 0.791, 0.687)'; // #62e6d8
/** The Heart (`#define HEART`, with LUMINA): how far the light given to each of its seven roots has climbed, 0..1. */
const VOICE_GLSL = /* glsl */ `
  uniform vec4 uLitA; // roots 0..3
  uniform vec4 uLitB; // roots 4..6
  uniform float uShine; // less at night, when the eye is wide open
  float litOf(float voice) {
    vec4 a = max(vec4(0.0), 1.0 - abs(vec4(0.0, 1.0, 2.0, 3.0) - voice)), b = max(vec4(0.0), 1.0 - abs(vec4(4.0, 5.0, 6.0, 7.0) - voice));
    return dot(a, uLitA) + dot(b, uLitB);
  }
`;

/**
 * Real trees go over into their cards (farTrees.ts) within a few metres: first the card fills in
 * behind the leaves, a patch the size of a leaf at a time, then the tree loses leaf after leaf before it.
 * Nothing here goes by the pixel: leaves in the wind have too short a memory in the built-up
 * picture to average a grain, and it stood in every wood as a weave. Needs the air block.
 */
export const TREE_SWAP_BAND = 16;
/** How far a tree's card has come, for texts that have no pixels yet. Needs the air block. */
export const CARD_COMES = /* glsl */ `float cardComes(float d) { return smoothstep(airEye.w, airEye.w + ${TREE_SWAP_BAND / 2}.0, d); }`;
/** How far off a tree counts as standing: while its chunk is still coming it is as good as far away, and the far land's card of it fills the rest. */
const TREE_AWAY = /* glsl */ `
  ${STANDS_GLSL}
  float treeAway(vec2 foot) {
    float here = standsHere(foot);
    return here < 1.0 ? max(distance(airEye.xz, foot), airEye.w + ${TREE_SWAP_BAND}.0 * (1.0 - 0.5 * here)) : distance(airEye.xz, foot);
  }
`;
export const TREE_SWAP_GLSL = /* glsl */ `
  float swapHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  // For what is half there close by: another grain every frame, with no weave in it.
  float swapNoise() { return swapHash(vec3(floor(gl_FragCoord.xy), mod(airSky.w, 32.0) * 7.0 + 3.0)); }
  float treeGoes(float d) { return smoothstep(airEye.w + ${TREE_SWAP_BAND / 2}.0, airEye.w + ${TREE_SWAP_BAND}.0, d); }
`;

/** Bark colour (sRGB) per tree type: what planks, chips and logs cut from it are tinted with. */
export const treeBarkColor = (type: number): string => {
  // Warm grey-browns (red-browns read mauve under the cool sky fill).
  if (type === TreeType.OAK) return '#5b4a38';
  if (type === TreeType.PINE) return '#4d3b2a';
  if (type === TreeType.PALM) return '#795548';
  if (type === TreeType.ACACIA) return '#6e5b45';
  if (type === TreeType.CACTUS) return '#66704a';
  if (type === TreeType.JUNGLE) return '#56483a';
  if (type === TreeType.GUM) return '#a1937e';
  return '#3e2723';
};

export const BARK_FILES: Partial<Record<number, Exclude<WoodSkin, 'timber'>>> = {
  [TreeType.OAK]: 'oak',
  [TreeType.PINE]: 'pine',
  [TreeType.JUNGLE]: 'jungle',
  [TreeType.ACACIA]: 'acacia',
  [TreeType.PALM]: 'palm',
  [TreeType.GUM]: 'gum',
};

/** The bark a log wears, known by the colour it was cut with. */
export const barkOf = (color: string): Exclude<WoodSkin, 'timber'> => {
  const type = Object.keys(BARK_FILES).find((t) => treeBarkColor(Number(t)) === color);
  return (type !== undefined && BARK_FILES[Number(type)]) || 'oak';
};

/** Scanned bark: `color` (sRGB) or `surface` (normal xy, roughness). */
export const getBarkTexture = (name: string, kind: 'color' | 'surface'): THREE.Texture => scanTexture(`bark/${name}`, kind);

const WOOD_VERTEX = /* glsl */ `
  #define SWAYS
  ${AIR_BLOCK_GLSL}
  ${TREE_AWAY}
  uniform float uStays;
  attribute float aBranchDepth;
  attribute vec3 aBranchAxis;
  attribute vec3 aBranchOrigin;
  varying vec3 vPos;
  varying vec2 vBarkUv;
  varying vec3 vBranchAxis;
  varying vec3 vBranchOrigin;
  varying vec3 vWoodNormal;
  varying vec2 vTurn; // the tree's turn about y (cos, sin), for the bark relief
  varying vec3 vTreeIs; // its number, its distance, how deep in snow it stands
  ${WINTER_GLSL}
  ${TREE_MOTION_GLSL}
  #ifdef LUMINA
    varying float vNewWood;
    ${LUMINA_GLSL}
  #endif
  #ifdef HEART
    varying vec4 vHeart; // whose wood, how open, how far from the root, how far the waking has come here
  #endif
  void main() {
    vPos = position;
    vBarkUv = uv;
    vBranchAxis = aBranchAxis;
    vBranchOrigin = aBranchOrigin;
    vTreeIs.x = treeSeed();
    #ifdef USE_INSTANCING
      mat3 toWorld = mat3(modelMatrix) * mat3(instanceMatrix);
    #else
      mat3 toWorld = mat3(modelMatrix);
    #endif
    vWoodNormal = normalize(toWorld * normal);
    #ifdef USE_INSTANCING
      vTreeIs.z = winterAt((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz);
    #else
      vTreeIs.z = winterAt(modelMatrix[3].xz);
    #endif
    vTurn = toWorld[0].xz / max(length(toWorld[0].xz), 1e-4);
    vec3 here = position, was = position;
    #if defined(CACTUS_SKIN) && defined(SHADOW_PASS)
      // The comb of spines is cut out of a strip by the picture only: in a shadow it would be a wall.
      if (uv.x > ${CACTUS_SPINES}.5 && uv.x < ${CACTUS_FLESH}.0) here -= normal * ${(SPINE_LENGTH + 0.002).toFixed(3)};
    #endif
    #ifdef HEART
      vNewWood = 0.0;
      vHeart = vec4(aBorn.xy, aBorn.w, smoothstep(0.0, 0.3 * uReach, sap(uGrowth) - aBorn.w));
    #elif defined(LUMINA)
      here = grownWood(position, aBranchOrigin, uGrowth);
      was = grownWood(position, aBranchOrigin, uGrowthLast);
      vNewWood = (1.0 - smoothstep(0.0, 0.16 * uReach, sap(uGrowth) - aBorn.w)) * (1.0 - smoothstep(0.93, 1.0, uGrowth));
    #endif
    csm_Position = treeSway(here, aBranchDepth * aBranchDepth, 0.0, uTime);
    csm_LocalLast = treeSwayLast(was, aBranchDepth * aBranchDepth, 0.0);
    #if defined(USE_INSTANCING) && !defined(LUMINA)
      vTreeIs.y = treeAway((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz);
      // No card takes the place of a stump or a hollow: it goes with its ground alone.
      if (uStays > 0.5) vTreeIs.y = airEye.w + ${TREE_SWAP_BAND}.0 * (1.0 - 0.5 * standsHere((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xz));
      if (vTreeIs.y >= airEye.w + ${TREE_SWAP_BAND}.0) csm_Position = vec3(0.0, -9999.0, 0.0);
    #else
      vTreeIs.y = 0.0;
    #endif
  }
`;

const WOOD_FRAGMENT = /* glsl */ `
  precision highp sampler3D;
  ${AIR_BLOCK_GLSL}
  ${TREE_SWAP_GLSL}
  varying vec3 vPos;
  varying vec2 vBarkUv;
  varying vec3 vBranchAxis;
  varying vec3 vBranchOrigin;
  varying vec3 vWoodNormal;
  varying vec2 vTurn;
  varying vec3 vTreeIs;
  ${SNOW_ON_GLSL}
  uniform vec3 uColorBase;
  uniform sampler3D uNoiseTexture;
  uniform sampler2D uBarkColor;
  uniform sampler2D uBarkSurface;
  uniform float uMoss;
  uniform float uRain;
  uniform float uAround;   // > 0: map from the branch axis, this many repeats around
  uniform float uFade;     // weathering: 1 = grey, long dead
  #ifdef LUMINA
    varying float vNewWood;
    uniform float uGrowth;
    uniform float uTime;
  #endif
  #ifdef HEART
    varying vec4 vHeart;
    uniform float uReach;
    ${VOICE_GLSL}
  #endif

  #ifdef CACTUS_SKIN
    ${CACTUS_GLSL}
  #endif
  vec3 treeToWorld(vec3 v) { return vec3(vTurn.x * v.x - vTurn.y * v.z, v.y, vTurn.y * v.x + vTurn.x * v.z); }

  void main() {
    if (vTreeIs.y > airEye.w && swapHash(floor(vPos * 7.0) + 90.0) < treeGoes(vTreeIs.y)) discard;
    vec3 geo = normalize(vWoodNormal);
    vec3 N = geo;
    float broad = texture(uNoiseTexture, vPos * 0.32 + vec3(7.0) + vTreeIs.x * 5.0).r;
    float fine = texture(uNoiseTexture, vPos * 2.6).g;
    #ifdef CACTUS_SKIN
      if (vBarkUv.x > ${CACTUS_FLESH - 50}.0) cactusFlesh(vPos, vBarkUv.y, fine);
      else if (vBarkUv.x > 50.0) {
        if (spineComb(vBarkUv.x - ${CACTUS_SPINES}.0, vBarkUv.y) < 0.06 + 0.9 * swapNoise()) discard;
        csm_DiffuseColor = vec4(SPINE * mix(0.75, 1.15, fine), 1.0);
        csm_Roughness = 0.6;
      } else cactusSkin(vPos, vBarkUv, broad, vTreeIs.x);
    #else
      vec2 buv = vBarkUv;
      vec2 gx = dFdx(buv), gy = dFdy(buv);
      if (uAround > 0.0) {
        vec3 axis = normalize(vBranchAxis);
        vec3 ref = abs(axis.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 tg = normalize(cross(ref, axis));
        vec3 rel = vPos - vBranchOrigin;
        float along = dot(rel, axis);
        vec3 radial = rel - axis * along;
        vec2 q = vec2(dot(radial, tg), dot(radial, cross(axis, tg)));
        float a = dot(abs(q), vec2(1.0)) < 1e-6 ? 0.0 : atan(q.x, q.y) / 6.2831853;
        buv = vec2(a * uAround, along * 0.9);
        // The angle jumps by a whole turn at the back: take the calmer derivative.
        float b = fract(a + 0.5);
        vec2 da = vec2(dFdx(a), dFdy(a)), db = vec2(dFdx(b), dFdy(b));
        gx = vec2((abs(da.x) < abs(db.x) ? da.x : db.x) * uAround, dFdx(buv.y));
        gy = vec2((abs(da.y) < abs(db.y) ? da.y : db.y) * uAround, dFdy(buv.y));
      }
      vec3 bark = textureGrad(uBarkColor, buv, gx, gy).rgb;
      vec3 surf = textureGrad(uBarkSurface, buv, gx, gy).rgb;
      float lum = dot(bark, vec3(0.2126, 0.7152, 0.0722));
      vec3 col = bark * mix(0.78, 1.22, broad) * mix(0.9, 1.1, vTreeIs.x);
      #ifdef GUM_SKIN
        // Whole sheets of it are fresh, others weathered; the foot keeps its old rough coat.
        float old = smoothstep(0.44, 0.60, broad + 0.22 * (1.0 - smoothstep(0.2, 2.2, vPos.y)) + (fine - 0.5) * 0.12);
        col *= mix(vec3(1.10, 1.03, 0.93), vec3(0.50, 0.46, 0.42), old);
        lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      #endif
      float faded = uFade;
      #ifdef HEART
        faded *= 1.0 - 0.8 * vHeart.w;
        col *= mix(0.32, 1.0, smoothstep(0.1, 0.8, vHeart.y)) * mix(0.72, 1.0, vHeart.w); // no light finds its way into the furrows
      #endif
      col = mix(col, vec3(lum) * vec3(1.25, 1.2, 1.12), faded);

      // Bark relief: tangent frame from the screen derivatives of the mapping.
      vec3 p1 = dFdx(vPos), p2 = dFdy(vPos);
      vec3 T = p1 * gy.y - p2 * gx.y;
      vec3 B = p2 * gx.x - p1 * gy.x;
      float det = gx.x * gy.y - gx.y * gy.x;
      float tl = max(dot(T, T), dot(B, B));
      if (tl > 1e-16 && abs(det) > 1e-12) {
        float k = inversesqrt(tl) * sign(det);
        vec2 t = (surf.xy * 2.0 - 1.0) * 1.25;
        N = normalize(geo + treeToWorld(T * k * t.x + B * k * t.y));
      }

      // Moss: on top of limbs, and up the damp foot of the trunk.
      float low = 1.0 - smoothstep(0.1, 2.4, vPos.y + (broad - 0.5) * 2.4);
      float mossy = max(smoothstep(0.15, 0.85, geo.y) * 0.9, low * (0.55 + 0.45 * smoothstep(-0.6, 0.5, geo.z)));
      float moss = smoothstep(0.74, 1.02, mossy * 0.66 + broad * 0.34 + (0.10 - lum) * 1.2 + (fine - 0.5) * 0.35 + (1.0 - smoothstep(0.0, 1.5, vPos.y + (broad - 0.5) * 1.6)) * 0.24) * uMoss;
      col = mix(col, mix(vec3(0.026, 0.030, 0.010), vec3(0.080, 0.092, 0.024), fine) * mix(0.7, 1.3, lum * 8.0), moss * 0.88);
      // Pale crusts of lichen on the drier side.
      float crust = smoothstep(0.66, 0.74, texture(uNoiseTexture, vPos * 1.3 + 3.0).b) * smoothstep(0.45, 0.6, fine);
      col = mix(col, vec3(0.20, 0.22, 0.17), crust * (1.0 - moss) * uMoss * 0.55);

      col *= mix(1.0, 0.62, uRain * 0.8);
      // Snow: thick on the limbs, blown into the bark where the wind comes from.
      float snow = max(snowOn(vTreeIs.z, geo.y, fine * 0.7 + lum), smoothstep(0.60, 0.74, dot(geo.xz, vec2(-0.924, -0.383)) * 0.34 + broad * 0.5 + (fine - 0.5) * 0.4 - lum * 0.8) * vTreeIs.z * 0.8);
      col = mix(col, SNOW_ON_THINGS, snow);
      N = normalize(mix(N, geo, snow * 0.7));
      csm_DiffuseColor = vec4(col, 1.0);
      csm_Roughness = clamp(mix(mix(mix(surf.b, 0.95, moss), 0.42, uRain * 0.6), 0.85, snow), 0.3, 1.0);
      csm_FragNormal = normalize((viewMatrix * vec4(N, 0.0)).xyz);
      #ifdef HEART
        csm_AO = 1.0 - mix(0.25, 1.0, vHeart.y);
        // Each root's light climbs its own strand, and stays in the furrows it has passed.
        float given = litOf(floor(vHeart.x + 0.5)), front = given * (uReach + 6.0) - 3.0;
        float passed = smoothstep(0.0, 2.5, front - vHeart.z), past = (vHeart.z - front) / 1.6, crest = exp(-past * past) * step(0.001, given) * (1.0 - step(0.999, given));
        // Threads that run along the wood and join, deep in the bark.
        float along = abs(texture(uNoiseTexture, vec3(buv * vec2(1.9, 0.42), vHeart.x * 0.37)).r - 0.5);
        float strand = smoothstep(0.44, 0.60, texture(uNoiseTexture, vec3(buv * vec2(0.31, 0.11) + 3.7, vHeart.x * 0.61)).r);
        // Far off they are finer than the picture can show: then a mean of them, not a crawl of dots.
        float tooFar = clamp(fwidth(buv.x) * 14.0, 0.0, 1.0);
        float thread = mix((0.8 * exp(-along * along * 30000.0) + 0.3 * exp(-along * along * 1800.0)) * (1.0 - smoothstep(0.02, 0.2, lum)), 0.02, tooFar) * mix(strand, 0.5, tooFar);
        float wakes = uGrowth * (1.0 - smoothstep(0.75, 1.0, uGrowth)) * 3.0;
        float beat = 0.65 + 0.35 * sin(uTime * 1.1 - vHeart.z * 0.45);
        csm_Emissive = ${LUMINA_LIGHT} * (thread * passed * beat * (1.3 + 2.0 * wakes) * mix(1.0, 0.5, uGrowth) + crest * (0.05 + 0.5 * smoothstep(0.12, 0.02, lum) + thread));
        csm_Emissive += ${LUMINA_LIGHT} * passed * smoothstep(0.45, 0.95, 1.0 - vHeart.y) * 0.12 * beat * mix(1.0, 0.4, uGrowth); // it gathers in the hollows
        csm_Emissive *= uShine;
      #elif defined(LUMINA)
        // Hair-thin light deep in a few furrows; brighter in wood that has only just grown.
        float thread = abs(texture(uNoiseTexture, vPos * vec3(1.7, 0.45, 1.7) + 11.0).r - 0.5);
        float vein = (1.0 - smoothstep(0.004, 0.022, thread)) * (1.0 - smoothstep(0.03, 0.10, lum)) * smoothstep(0.42, 0.58, broad);
        float breath = 0.6 + 0.4 * sin(uTime * 0.7 + vPos.y * 1.1);
        csm_Emissive = ${LUMINA_LIGHT} * vein * (0.55 * breath + 1.6 * (1.0 - smoothstep(0.8, 1.0, uGrowth)));
        // The youngest wood is full of it: a light that climbs, runs out along every bough and goes out at the twigs.
        csm_Emissive += ${LUMINA_LIGHT} * vNewWood * vNewWood * (0.06 + 0.85 * smoothstep(0.02, 0.14, lum));
      #endif
    #endif
  }
`;

type Uniforms = Record<string, THREE.IUniform>;

const motionUniforms = (): Uniforms => ({
  uStands,
  uTime: sharedUniforms.uTime,
  uTimeLast: sharedUniforms.uTimeLast,
  uTreeHitPos: sharedUniforms.uTreeHitPos,
  uTreeHitTime: sharedUniforms.uTreeHitTime,
  uBrush: sharedUniforms.uBrush,
  uBrushLast: sharedUniforms.uBrushLast,
});

interface WoodOptions { moss?: number; around?: number; fade?: number; /** No card takes its place further off. */ stays?: boolean; lumina?: LuminaUniforms | HeartUniforms }

/** Shared by the wood and leaves of one woken tree. */
export interface LuminaUniforms { uGrowth: THREE.IUniform<number>; uGrowthLast: THREE.IUniform<number>; uReach: THREE.IUniform<number> }
export interface HeartUniforms extends LuminaUniforms { uLitA: THREE.IUniform<THREE.Vector4>; uLitB: THREE.IUniform<THREE.Vector4>; uShine: THREE.IUniform<number> }
const glsl = (text: string, lumina?: LuminaUniforms | HeartUniforms): string => (lumina && 'uLitA' in lumina ? '#define HEART\n' : '') + (lumina ? '#define LUMINA\n' : '') + text;

function createWood(type: number, { moss = 1, around = 0, fade = 0, stays = false, lumina }: WoodOptions): THREE.Material {
  const bark = BARK_FILES[type] ?? 'oak';
  const dry = type === TreeType.ACACIA || type === TreeType.PALM || type === TreeType.GUM;
  return litMaterial({
    baseMaterial: THREE.MeshStandardMaterial,
    vertexShader: glsl((type === TreeType.CACTUS ? '#define CACTUS_SKIN\n' : '') + WOOD_VERTEX, lumina),
    fragmentShader: glsl((type === TreeType.CACTUS ? '#define CACTUS_SKIN\n' : type === TreeType.GUM ? '#define GUM_SKIN\n' : '') + WOOD_FRAGMENT, lumina),
    uniforms: {
      ...lumina,
      uColorBase: { value: new THREE.Color(treeBarkColor(type)) },
      uNoiseTexture: { value: getNoiseTexture() },
      uBarkColor: { value: getBarkTexture(bark, 'color') },
      uBarkSurface: { value: getBarkTexture(bark, 'surface') },
      uMoss: { value: dry ? moss * 0.15 : moss },
      uAround: { value: around },
      uFade: { value: fade },
      uStays: { value: stays ? 1 : 0 },
      uRain: sharedUniforms.uRain,
      uWinter,
      ...motionUniforms(),
    },
    roughness: 0.9,
    metalness: 0,
  });
}

/** The same as in TREE_SWAP_GLSL, where there are no pixels yet. */
const LEAF_GOES = /* glsl */ `float treeGoes(float d) { return smoothstep(airEye.w + ${TREE_SWAP_BAND / 2}.0, airEye.w + ${TREE_SWAP_BAND}.0, d); }`;

const LEAF_VERTEX = /* glsl */ `
  #define SWAYS
  ${AIR_BLOCK_GLSL}
  ${TREE_AWAY}
  ${LEAF_GOES}
  attribute float aLeafRand;
  attribute float aLeafAo;
  varying vec2 vLeafUv;
  varying vec4 vLeafIs; // its own number, light reaching it, the tree's number, the tree's distance
  varying vec3 vCrownNormal;
  varying vec4 vStands; // where it is, from the eye; how deep in snow the tree stands
  ${WINTER_GLSL}
  ${TREE_MOTION_GLSL}
  #ifdef LUMINA
    varying float vOpen;
    varying float vFresh;
    varying vec3 vPos;
    ${LUMINA_GLSL}
  #endif
  void main() {
    vec3 here = position, was = position;
    #ifdef LUMINA
      vOpen = leafOpen(aLeafRand, uGrowth);
      // The whole crown keeps its light until the last twig has opened, and turns green together (leaf by leaf it stood in dark patches).
      float young = 1.0 - smoothstep(0.10, 0.30, uGrowth * 1.28 - aBorn.w / uReach);
      vFresh = max(mix(0.8, 1.0, young), 0.35 * (1.0 - vOpen)) * (1.0 - smoothstep(0.90, 1.0, uGrowth));
      vPos = position;
      here = grownLeaf(position, aLeafRand, uGrowth);
      was = grownLeaf(position, aLeafRand, uGrowthLast);
    #endif
    vLeafUv = uv;
    vLeafIs.x = aLeafRand;
    vLeafIs.y = aLeafAo;
    vLeafIs.z = treeSeed();
    #ifdef USE_INSTANCING
      mat4 toWorld = modelMatrix * instanceMatrix;
    #else
      mat4 toWorld = modelMatrix;
    #endif
    #if defined(USE_INSTANCING) && !defined(LUMINA)
      vLeafIs.w = treeAway(toWorld[3].xz);
    #else
      vLeafIs.w = 0.0;
    #endif
    vCrownNormal = normalize(mat3(toWorld) * normal);
    vStands = vec4((toWorld * vec4(here, 1.0)).xyz - airEye.xyz, winterAt(toWorld[3].xz));
    csm_Position = treeSway(here, 1.0, 1.0, uTime);
    csm_LocalLast = treeSwayLast(was, 1.0, 1.0);
    if (vLeafIs.w > airEye.w && fract(aLeafRand * 7.31) * 0.998 < treeGoes(vLeafIs.w)) csm_Position = vec3(0.0, -9999.0, 0.0);
  }
`;

const LEAF_FRAGMENT = /* glsl */ `
  #define SUN_CHEAP
  #define LEAF_FLAT
  uniform sampler2D uLeafMap;
  uniform float uRain;
  ${AIR_BLOCK_GLSL}
  ${TREE_SWAP_GLSL}
  varying vec2 vLeafUv;
  varying vec4 vLeafIs; // its own number, light reaching it, the tree's number, the tree's distance
  varying vec3 vCrownNormal;
  varying vec4 vStands;
  ${SNOW_ON_GLSL}
  float vSnowed;
  // Sunlight through the leaf (core/render/airAndSun.ts).
  #define LEAF_TRANSMIT (diffuseColor.rgb * vec3(1.5, 1.55, 0.45) * mix(0.45, 1.15, vLeafIs.y) * (1.0 - vSnowed))
  #define LEAF_COVERED vSnowed
  // Leaves lie every way: some catch the sun along a rib or a fold, most do not. Wet ones shine more.
  float vGlint;
  #define LEAF_GLOSS vGlint
  #ifdef LUMINA
    varying float vOpen;
    varying float vFresh;
    varying vec3 vPos;
    uniform float uTime;
    uniform highp sampler3D uNoiseTexture;
  #endif
  void main() {
    #ifdef LUMINA
      if (vOpen < 0.02) discard;
    #endif
    // With the face among the leaves they part: one card would fill the view. Quickly, both here and
    // below: half faded they hang before the sky as a screen of dots.
    if (swapNoise() > smoothstep(1.15, 1.45, 1.0 / max(gl_FragCoord.w, 1e-4))) discard;
    // A flat spray seen along its edge smears its picture into long streaks: near the eye it
    // gives way. How squashed the picture lies on the screen says how far it is turned away.
    vec2 ux = dFdx(vLeafUv), uy = dFdy(vLeafUv);
    float spread = dot(ux, ux) + dot(uy, uy), face = abs(ux.x * uy.y - ux.y * uy.x);
    float turned = 2.0 * face / max(spread + sqrt(max(spread * spread - 4.0 * face * face, 0.0)), 1e-12);
    float close = 1.0 - smoothstep(9.0, 18.0, 1.0 / max(gl_FragCoord.w, 1e-4));
    if (swapNoise() < close * (1.0 - smoothstep(0.16, 0.24, turned))) discard;
    // Alpha sharpened by its screen derivative: crisp up close, and coverage
    // survives mipmapping far away.
    vec4 leaf = texture(uLeafMap, vLeafUv);
    if ((leaf.a - 0.42) / max(fwidth(leaf.a), 1e-4) + 0.5 < 0.5) discard;
    // Each tree and each spray has its own green.
    float warm = fract(vLeafIs.x * 7.13) * 0.6 + vLeafIs.z * 0.4;
    vec3 col = leaf.rgb * mix(vec3(0.80, 0.90, 0.86), vec3(1.22, 1.10, 0.82), warm) * mix(0.86, 1.14, fract(vLeafIs.x * 23.7));
    #ifdef GUM_SKIN
      col = mix(vec3(dot(col, vec3(0.3, 0.6, 0.1))), col, 0.72) * vec3(0.98, 1.06, 1.12);
    #endif
    // Snow lies on the upper side of a bough: seen from below it is green.
    vec3 lies = cross(dFdx(vStands.xyz), dFdy(vStands.xyz));
    lies *= (dot(lies, vStands.xyz) > 0.0 ? -1.0 : 1.0) / max(length(lies), 1e-9);
    float pads = vStands.w < 0.01 ? 0.0 : snowLumps(vLeafUv * 22.0 + vLeafIs.x * 40.0);
    vSnowed = snowOn(vStands.w, smoothstep(-0.7, 0.5, lies.y) * 0.75 + vLeafIs.y * 0.2 + (fract(vLeafIs.x * 91.7) - 0.5) * 0.5, pads * 0.75 + leaf.g * 0.9);
    col = mix(col, SNOW_ON_THINGS, vSnowed);
    csm_DiffuseColor = vec4(col, 1.0);
    csm_Roughness = mix(mix(0.58, 0.32, uRain), 0.85, vSnowed);
    // What is paler than the leaf round it is a rib or a fold; from afar the picture has none left, and little shines.
    vec4 around = textureLod(uLeafMap, vLeafUv, 5.0);
    #ifdef GUM_SKIN
      around.g /= max(around.a, 0.1); // between the gum's leaves its picture is black, not green
    #endif
    float rib = smoothstep(0.02, 0.14, leaf.g - around.g);
    vGlint = max(0.06 + rib * mix(0.15, 0.75, fract(vLeafIs.x * 51.3)) + uRain * 0.35, vSnowed);
    csm_AO = (1.0 - vLeafIs.y) * (1.0 - vSnowed * 0.5);
    csm_FragNormal = normalize((viewMatrix * vec4(mix(vCrownNormal, vec3(0.0, 1.0, 0.0), vSnowed * 0.6), 0.0)).xyz);
    #ifdef LUMINA
      // Fresh leaves come out lit and turn green; a few single ones, here and there, keep their light.
      float lit = smoothstep(0.70, 0.76, texture(uNoiseTexture, vPos * 0.9 + vLeafIs.x).g) * step(0.55, fract(vLeafIs.x * 7.31));
      float glow = max(vFresh * 0.42, lit * (0.75 + 0.25 * sin(uTime * 0.9 + vLeafIs.x * 20.0)));
      float shape = smoothstep(0.02, 0.25, dot(leaf.rgb, vec3(0.33))); // its veins and shadows stay
      col = mix(col, col * vec3(1.5, 1.45, 0.8), vFresh); // young leaves are pale and yellowish
      csm_DiffuseColor.rgb = mix(col, ${LUMINA_LIGHT} * mix(0.25, 0.6, shape), glow * mix(0.6, 0.3, vFresh));
      // The light sits in some sprays more than in others, at the rim of the crown more than within it: it has depth, and the night shows through.
      float deep = smoothstep(0.30, 0.72, texture(uNoiseTexture, vPos * 0.16 + 3.0).g) * mix(0.25, 1.0, vLeafIs.y) * mix(0.55, 1.35, fract(vLeafIs.x * 37.1));
      glow *= mix(1.0, mix(0.10, 1.9, deep * deep), vFresh);
      csm_Emissive = ${LUMINA_LIGHT} * glow * mix(mix(0.18, 0.75, shape), mix(0.06, 0.95, shape * shape), vFresh);
    #endif
  }
`;

const LEAF_DEPTH_VERTEX = /* glsl */ `
  ${AIR_BLOCK_GLSL}
  ${TREE_AWAY}
  ${LEAF_GOES}
  varying vec2 vLeafUv;
  attribute float aLeafRand;
  ${TREE_MOTION_GLSL}
  #ifdef LUMINA
    ${LUMINA_GLSL}
  #endif
  void main() {
    vLeafUv = uv;
    vec3 here = position;
    #ifdef LUMINA
      here = grownLeaf(position, aLeafRand, uGrowth);
    #endif
    csm_Position = treeSway(here, 1.0, 1.0, uTime);
    #if defined(USE_INSTANCING) && !defined(LUMINA)
      // Its shadow goes leaf by leaf too, while that of its card comes.
      vec4 foot = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      if (fract(aLeafRand * 7.31) * 0.998 < treeGoes(treeAway(foot.xz))) csm_Position = vec3(0.0, -9999.0, 0.0);
    #endif
  }
`;

const LEAF_DEPTH_FRAGMENT = /* glsl */ `
  uniform sampler2D uLeafMap;
  varying vec2 vLeafUv;
  void main() {
    if (texture(uLeafMap, vLeafUv).a < 0.42) discard;
  }
`;

/** Thick, waxy leaves let little light through, and what comes is hardly yellower. */
const WAXY = 'vec3(0.72, 0.84, 0.50)';

const createLeaves = (type: number, lumina?: LuminaUniforms | HeartUniforms): THREE.Material => litMaterial({
  baseMaterial: THREE.MeshStandardMaterial,
  vertexShader: glsl(LEAF_VERTEX, lumina),
  fragmentShader: glsl(type === TreeType.GUM ? '#define GUM_SKIN\n' + LEAF_FRAGMENT.replace('vec3(1.5, 1.55, 0.45)', WAXY) : LEAF_FRAGMENT, lumina),
  shadow: { vertexShader: glsl(LEAF_DEPTH_VERTEX, lumina), fragmentShader: glsl(LEAF_DEPTH_FRAGMENT, lumina) },
  uniforms: {
    ...(lumina && { ...lumina, uNoiseTexture: { value: getNoiseTexture() } }),
    uLeafMap: { value: getLeafTexture(type as TreeType) },
    uRain: sharedUniforms.uRain,
    uWinter,
    ...motionUniforms(),
  },
  side: THREE.DoubleSide,
  metalness: 0,
});

const pool = new Map<string, THREE.Material>();
const pooled = (key: string, make: () => THREE.Material): THREE.Material => {
  let material = pool.get(key);
  if (!material) {
    material = make();
    pool.set(key, material);
  }
  return material;
};

// Shared by all instanced trees of a type: never write per-object uniforms on them.
export const getTreeWoodMaterial = (type: number) => pooled(`wood${type}`, () => createWood(type, {}));
export const getTreeLeafMaterial = (type: number) => pooled(`leaf${type}`, () => createLeaves(type));
/** Bark and leaves of one woken hollow's oak: its own, for it grows by itself. */
export const createLuminaTreeMaterials = (lumina: LuminaUniforms) => ({ wood: createWood(TreeType.OAK, { lumina }), leaves: createLeaves(TreeType.OAK, lumina) });
/** The Heart: dead and grey until its seven roots are lit, then an oak like no other. */
export const createHeartMaterials = (heart: HeartUniforms) => ({ wood: createWood(TreeType.OAK, { lumina: heart, fade: 0.92, moss: 0.55 }), leaves: createLeaves(TreeType.OAK, heart) });
/** The Root Hollow stump: long-dead, weathered grey oak, moss in its damp corners. */
export const getHollowBarkMaterial = () => pooled('hollow', () => createWood(TreeType.OAK, { around: 4, moss: 0.75, fade: 0.75, stays: true }));
/** Bark of a stump left by a felled tree: a tree's, but there is no card of it for further off. */
export const getStumpBarkMaterial = (type: number) => pooled(`stump:${type}`, () => createWood(type, { stays: true }));
