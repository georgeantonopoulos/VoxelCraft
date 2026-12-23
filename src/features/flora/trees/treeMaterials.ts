import { AIR_BLOCK_GLSL } from '@core/render/airBlock';
import * as THREE from 'three';
import CustomShaderMaterial from 'three-custom-shader-material/vanilla';
import { getNoiseTexture } from '@core/memory/sharedResources';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { getLeafTexture } from './leafAtlas';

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
  uniform vec3 uTreeHitPos;
  uniform float uTreeHitTime;
  uniform float uSway; // 1 standing in the wind, 0 lying on the ground
  #ifdef USE_INSTANCING
    vec3 treeOrigin() { return instanceMatrix[3].xyz; }
  #else
    uniform vec3 uTreeOrigin;
    vec3 treeOrigin() { return uTreeOrigin; }
  #endif
  float treeSeed() { return fract(dot(treeOrigin().xz, vec2(0.7131, 0.5317))); }
  float treeHitShake(float heightFactor) {
    #ifdef USE_INSTANCING
      vec3 o = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
      float ht = uTime - uTreeHitTime;
      float near = 1.0 - step(0.8, distance(o.xz, uTreeHitPos.xz));
      float live = step(0.0, ht) * (1.0 - step(1.6, ht));
      return near * live * exp(-ht * 4.0) * sin(ht * 24.0) * heightFactor;
    #else
      return 0.0;
    #endif
  }
  // The whole crown leans with the gusts, boughs nod, leaves flutter.
  vec3 treeSway(vec3 p, float limb, float leaf) {
    float s = treeSeed() * 6.2831;
    float gust = 0.55 + 0.45 * sin(uTime * 0.37 + s + p.y * 0.05);
    float bough = sin(uTime * 1.3 + s + dot(p, vec3(0.6, 0.3, 0.5)));
    vec3 d = vec3(0.92, 0.0, 0.38) * (0.010 * gust * clamp(p.y * p.y * 0.05, 0.0, 6.0));
    d += vec3(0.7, 0.35, 0.5) * bough * gust * 0.055 * limb;
    d += vec3(sin(uTime * 5.1 + p.x * 9.0 + s), cos(uTime * 4.3 + p.z * 9.0), sin(uTime * 4.7 + p.y * 8.0)) * leaf * gust * 0.014;
    float shudder = treeHitShake(clamp(p.y / 6.0, 0.0, 1.5));
    return p + d * uSway + vec3(0.07, 0.0, 0.045) * shudder * (1.0 + leaf);
  }
`;

/**
 * Real trees dissolve into their cards (farTrees.ts) over a few metres: both read
 * the same noise, so every pixel shows exactly one of them. Needs the air block.
 */
export const TREE_SWAP_BAND = 8;
export const TREE_SWAP_GLSL = /* glsl */ `
  float swapNoise() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }
  float treeSwap(float d) { return smoothstep(airEye.w, airEye.w + ${TREE_SWAP_BAND}.0, d); }
`;

/** Bark colour (sRGB) per tree type: what planks, chips and logs cut from it are tinted with. */
export const treeBarkColor = (type: number): string => {
  // Warm grey-browns (red-browns read mauve under the cool sky fill).
  if (type === TreeType.OAK) return '#5b4a38';
  if (type === TreeType.PINE) return '#4d3b2a';
  if (type === TreeType.PALM) return '#795548';
  if (type === TreeType.ACACIA) return '#6e5b45';
  if (type === TreeType.CACTUS) return '#2E7D32';
  if (type === TreeType.JUNGLE) return '#56483a';
  return '#3e2723';
};

const BARK_FILES: Partial<Record<number, string>> = {
  [TreeType.OAK]: 'oak',
  [TreeType.PINE]: 'pine',
  [TreeType.JUNGLE]: 'jungle',
  [TreeType.ACACIA]: 'acacia',
  [TreeType.PALM]: 'palm',
};
const barkTextures = new Map<string, THREE.Texture>();

/** Scanned bark: `color` (sRGB) or `surface` (normal xy, roughness). */
export function getBarkTexture(name: string, kind: 'color' | 'surface'): THREE.Texture {
  const key = `${name}-${kind}`;
  let tex = barkTextures.get(key);
  if (!tex) {
    tex = typeof document === 'undefined'
      ? new THREE.Texture()
      : new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/bark/${key}.webp`);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    if (kind === 'color') tex.colorSpace = THREE.SRGBColorSpace;
    barkTextures.set(key, tex);
  }
  return tex;
}

const WOOD_VERTEX = /* glsl */ `
  ${AIR_BLOCK_GLSL}
  varying float vTreeDist;
  attribute float aBranchDepth;
  attribute vec3 aBranchAxis;
  attribute vec3 aBranchOrigin;
  varying vec3 vPos;
  varying vec2 vBarkUv;
  varying vec3 vBranchAxis;
  varying vec3 vBranchOrigin;
  varying vec3 vWoodNormal;
  varying float vTreeSeed;
  varying vec2 vTurn; // the tree's turn about y (cos, sin), for the bark relief
  ${TREE_MOTION_GLSL}
  void main() {
    vPos = position;
    vBarkUv = uv;
    vBranchAxis = aBranchAxis;
    vBranchOrigin = aBranchOrigin;
    vTreeSeed = treeSeed();
    #ifdef USE_INSTANCING
      mat3 toWorld = mat3(modelMatrix) * mat3(instanceMatrix);
    #else
      mat3 toWorld = mat3(modelMatrix);
    #endif
    vWoodNormal = normalize(toWorld * normal);
    vTurn = toWorld[0].xz / max(length(toWorld[0].xz), 1e-4);
    csm_Position = treeSway(position, aBranchDepth * aBranchDepth, 0.0);
    #ifdef USE_INSTANCING
      vTreeDist = distance(airEye.xz, (modelMatrix * instanceMatrix)[3].xz);
      if (vTreeDist > airEye.w + ${TREE_SWAP_BAND}.0) csm_Position = vec3(0.0, -9999.0, 0.0);
    #else
      vTreeDist = 0.0;
    #endif
  }
`;

const WOOD_FRAGMENT = /* glsl */ `
  precision highp sampler3D;
  ${AIR_BLOCK_GLSL}
  ${TREE_SWAP_GLSL}
  varying float vTreeDist;
  varying vec3 vPos;
  varying vec2 vBarkUv;
  varying vec3 vBranchAxis;
  varying vec3 vBranchOrigin;
  varying vec3 vWoodNormal;
  varying float vTreeSeed;
  varying vec2 vTurn;
  uniform vec3 uColorBase;
  uniform sampler3D uNoiseTexture;
  uniform sampler2D uBarkColor;
  uniform sampler2D uBarkSurface;
  uniform float uMoss;
  uniform float uRain;
  uniform float uAround;   // > 0: map from the branch axis, this many repeats around
  uniform float uFade;     // weathering: 1 = grey, long dead

  vec3 treeToWorld(vec3 v) { return vec3(vTurn.x * v.x - vTurn.y * v.z, v.y, vTurn.y * v.x + vTurn.x * v.z); }

  void main() {
    if (swapNoise() < treeSwap(vTreeDist)) discard;
    vec3 geo = normalize(vWoodNormal);
    vec3 N = geo;
    float broad = texture(uNoiseTexture, vPos * 0.32 + vec3(7.0) + vTreeSeed * 5.0).r;
    float fine = texture(uNoiseTexture, vPos * 2.6).g;
    #ifdef CACTUS_SKIN
      float rib = texture(uNoiseTexture, vPos * vec3(6.0, 0.8, 6.0)).r;
      csm_DiffuseColor = vec4(uColorBase * mix(0.55, 1.15, rib) * mix(0.8, 1.1, broad), 1.0);
      csm_Roughness = 0.62;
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
      vec3 col = bark * mix(0.78, 1.22, broad) * mix(0.9, 1.1, vTreeSeed);
      col = mix(col, vec3(lum) * vec3(1.25, 1.2, 1.12), uFade);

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
      float moss = smoothstep(0.74, 1.02, mossy * 0.66 + broad * 0.34 + (0.10 - lum) * 1.2 + (fine - 0.5) * 0.35) * uMoss;
      col = mix(col, mix(vec3(0.026, 0.030, 0.010), vec3(0.078, 0.082, 0.026), fine) * mix(0.7, 1.3, lum * 8.0), moss * 0.88);
      // Pale crusts of lichen on the drier side.
      float crust = smoothstep(0.66, 0.74, texture(uNoiseTexture, vPos * 1.3 + 3.0).b) * smoothstep(0.45, 0.6, fine);
      col = mix(col, vec3(0.20, 0.22, 0.17), crust * (1.0 - moss) * uMoss * 0.55);

      col *= mix(1.0, 0.62, uRain * 0.8);
      csm_DiffuseColor = vec4(col, 1.0);
      csm_Roughness = clamp(mix(mix(surf.b, 0.95, moss), 0.42, uRain * 0.6), 0.3, 1.0);
      csm_FragNormal = normalize((viewMatrix * vec4(N, 0.0)).xyz);
    #endif
  }
`;

type Uniforms = Record<string, THREE.IUniform>;
type CsmCtor = new (options: object) => THREE.Material & { uniforms: Uniforms };
const Csm = CustomShaderMaterial as unknown as CsmCtor;

/** A tree drawn by itself (felled) instead of as an instance. */
export interface SingleTree {
  /** Where it stood inside its chunk: seeds the same colours it had. */
  origin: THREE.Vector3;
}

const motionUniforms = (single?: SingleTree): Uniforms => ({
  uTime: sharedUniforms.uTime,
  uTreeHitPos: sharedUniforms.uTreeHitPos,
  uTreeHitTime: sharedUniforms.uTreeHitTime,
  uSway: { value: single ? 0 : 1 },
  uTreeOrigin: { value: single?.origin ?? new THREE.Vector3() },
});

interface WoodOptions { moss?: number; around?: number; fade?: number; single?: SingleTree }

function createWood(type: number, { moss = 1, around = 0, fade = 0, single }: WoodOptions): THREE.Material {
  const bark = BARK_FILES[type] ?? 'oak';
  const dry = type === TreeType.ACACIA || type === TreeType.PALM;
  return new Csm({
    baseMaterial: THREE.MeshStandardMaterial,
    vertexShader: WOOD_VERTEX,
    fragmentShader: (type === TreeType.CACTUS ? '#define CACTUS_SKIN\n' : '') + WOOD_FRAGMENT,
    uniforms: {
      uColorBase: { value: new THREE.Color(treeBarkColor(type)) },
      uNoiseTexture: { value: getNoiseTexture() },
      uBarkColor: { value: getBarkTexture(bark, 'color') },
      uBarkSurface: { value: getBarkTexture(bark, 'surface') },
      uMoss: { value: dry ? moss * 0.15 : moss },
      uAround: { value: around },
      uFade: { value: fade },
      uRain: sharedUniforms.uRain,
      ...motionUniforms(single),
    },
    roughness: 0.9,
    metalness: 0,
  });
}

const LEAF_VERTEX = /* glsl */ `
  ${AIR_BLOCK_GLSL}
  attribute float aLeafRand;
  attribute float aLeafAo;
  varying vec2 vLeafUv;
  varying float vLeafRand;
  varying float vLeafAo;
  varying float vTreeSeed;
  varying float vTreeDist;
  varying vec3 vCrownNormal;
  ${TREE_MOTION_GLSL}
  void main() {
    vLeafUv = uv;
    vLeafRand = aLeafRand;
    vLeafAo = aLeafAo;
    vTreeSeed = treeSeed();
    #ifdef USE_INSTANCING
      mat4 toWorld = modelMatrix * instanceMatrix;
    #else
      mat4 toWorld = modelMatrix;
    #endif
    #ifdef USE_INSTANCING
      vTreeDist = distance(airEye.xz, toWorld[3].xz);
    #else
      vTreeDist = 0.0;
    #endif
    vCrownNormal = normalize(mat3(toWorld) * normal);
    csm_Position = treeSway(position, 1.0, 1.0);
    if (vTreeDist > airEye.w + ${TREE_SWAP_BAND}.0) csm_Position = vec3(0.0, -9999.0, 0.0);
  }
`;

const LEAF_FRAGMENT = /* glsl */ `
  #define SUN_CHEAP
  uniform sampler2D uLeafMap;
  uniform float uRain;
  ${AIR_BLOCK_GLSL}
  ${TREE_SWAP_GLSL}
  varying vec2 vLeafUv;
  varying float vLeafRand;
  varying float vLeafAo;
  varying float vTreeSeed;
  varying float vTreeDist;
  varying vec3 vCrownNormal;
  // Sunlight through the leaf (core/render/shaderPatches.ts).
  #define LEAF_TRANSMIT (diffuseColor.rgb * vec3(1.5, 1.55, 0.45) * mix(0.45, 1.15, vLeafAo))
  void main() {
    if (swapNoise() < treeSwap(vTreeDist)) discard;
    // Alpha sharpened by its screen derivative: crisp up close, and coverage
    // survives mipmapping far away.
    vec4 leaf = texture(uLeafMap, vLeafUv);
    if ((leaf.a - 0.42) / max(fwidth(leaf.a), 1e-4) + 0.5 < 0.5) discard;
    // Each tree and each spray has its own green.
    float warm = fract(vLeafRand * 7.13) * 0.6 + vTreeSeed * 0.4;
    vec3 col = leaf.rgb * mix(vec3(0.80, 0.90, 0.86), vec3(1.22, 1.10, 0.82), warm) * mix(0.86, 1.14, fract(vLeafRand * 23.7));
    csm_DiffuseColor = vec4(col, 1.0);
    csm_Roughness = mix(0.58, 0.32, uRain);
    csm_AO = 1.0 - vLeafAo;
    csm_FragNormal = normalize((viewMatrix * vec4(vCrownNormal, 0.0)).xyz);
  }
`;

const LEAF_DEPTH_VERTEX = /* glsl */ `
  varying vec2 vLeafUv;
  ${TREE_MOTION_GLSL}
  void main() {
    vLeafUv = uv;
    csm_Position = treeSway(position, 1.0, 1.0);
  }
`;

const LEAF_DEPTH_FRAGMENT = /* glsl */ `
  uniform sampler2D uLeafMap;
  varying vec2 vLeafUv;
  void main() {
    if (texture(uLeafMap, vLeafUv).a < 0.42) discard;
  }
`;

const createLeaves = (type: number, single?: SingleTree): THREE.Material => new Csm({
  baseMaterial: THREE.MeshStandardMaterial,
  vertexShader: LEAF_VERTEX,
  fragmentShader: LEAF_FRAGMENT,
  uniforms: {
    uLeafMap: { value: getLeafTexture(type as TreeType) },
    uRain: sharedUniforms.uRain,
    ...motionUniforms(single),
  },
  side: THREE.DoubleSide,
  metalness: 0,
});

/** Shadow depth for leaf cards: same sway, same cut-out, so leaves cast leaf-shaped shadows. */
const createLeafDepth = (type: number, single?: SingleTree): THREE.Material => new Csm({
  baseMaterial: THREE.MeshDepthMaterial,
  depthPacking: THREE.RGBADepthPacking,
  vertexShader: LEAF_DEPTH_VERTEX,
  fragmentShader: LEAF_DEPTH_FRAGMENT,
  uniforms: { uLeafMap: { value: getLeafTexture(type as TreeType) }, ...motionUniforms(single) },
  side: THREE.DoubleSide,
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
export const getTreeLeafDepthMaterial = (type: number) => pooled(`depth${type}`, () => createLeafDepth(type));
/** The Root Hollow stump: long-dead, weathered grey oak with a trace of moss. */
export const getHollowBarkMaterial = () => pooled('hollow', () => createWood(TreeType.OAK, { around: 4, moss: 0.35, fade: 0.55 }));

/** Materials of one felled tree; dispose them with it. */
export const createFelledMaterials = (type: number, tree: SingleTree) => ({
  wood: createWood(type, { single: tree }),
  leaves: createLeaves(type, tree),
  depth: createLeafDepth(type, tree),
});
