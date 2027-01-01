import { troop, type Troop } from '@core/render/crowd';
import * as THREE from 'three';
import { litMaterial, shaderMaterial } from '@core/render/materials';
import { AIR_BLOCK_GLSL } from '@core/render/airBlock';
import { sharedUniforms } from '@core/graphics/SharedUniforms';
import { TreeGeometryFactory } from '@features/flora/logic/TreeGeometryFactory';
import { SNOW_ON_GLSL, WINTER_GLSL, uWinter } from '@features/terrain/logic/winterMap';
import { FAR_TREE_ROWS, FAR_TREE_STRIDE } from '@features/terrain/logic/farLand';
import { TreeType } from '@features/terrain/logic/VegetationConfig';
import { GROUND_ATLAS_GLSL, groundAtlas } from '@features/terrain/logic/groundAtlas';
import { getLeafTexture } from './leafAtlas';
import { STANDS_GLSL, uStands } from '@features/terrain/logic/standing';
import { BARK_FILES, CARD_COMES, TREE_SWAP_GLSL, getBarkTexture, treeBarkColor } from './treeMaterials';

/**
 * Distant trees: each kind of tree is photographed once from eight sides
 * (colour, shape, shade), and far away a flat card shows the side you would
 * see, lit by the real sun. Two triangles instead of thousands.
 */
const VIEWS = 8;
/** Past this the wood is only a colour of the far land (m). The tiles that have single trees reach 768. */
export const SINGLE_TREES = 760;
const CELL = 256;

export interface FarTreeSheet { color: THREE.Texture; shape: THREE.Texture; frames: THREE.Vector4[] }

const BAKE_VERTEX = /* glsl */ `
  varying vec2 vUv; varying vec3 vN; varying float vAo; varying float vRand;
  #ifdef LEAF
    attribute float aLeafAo; attribute float aLeafRand;
  #endif
  void main() {
    vUv = uv; vN = normal;
    #ifdef LEAF
      vAo = aLeafAo; vRand = aLeafRand;
    #else
      vAo = 1.0; vRand = 0.5;
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
// Colour is kept as its square root (even steps in the dark); shape is the normal, and shade with a leaf flag.
const BAKE_FRAGMENT = /* glsl */ `
  varying vec2 vUv; varying vec3 vN; varying float vAo; varying float vRand;
  uniform sampler2D uMap; uniform vec3 uTint; uniform float uShape;
  void main() {
    vec4 t = texture2D(uMap, vUv);
    vec3 col = t.rgb;
    #ifdef LEAF
      if (t.a < 0.42) discard;
      col *= mix(vec3(0.80, 0.90, 0.86), vec3(1.22, 1.10, 0.82), fract(vRand * 7.13) * 0.6 + 0.2) * mix(0.86, 1.14, fract(vRand * 23.7));
      float shade = 0.5 + 0.5 * vAo;
    #else
      col *= uTint;
      float shade = 0.45;
    #endif
    gl_FragColor = uShape > 0.5 ? vec4(normalize(vN) * 0.5 + 0.5, shade) : vec4(sqrt(clamp(col, 0.0, 1.0)), 1.0);
  }
`;

const loaded = (tex: THREE.Texture): Promise<void> => new Promise((resolve) => {
  const done = () => {
    const image = tex.image as { width?: number; complete?: boolean } | null;
    return !!image && (image.width ?? 0) > 0 && image.complete !== false;
  };
  const poll = () => (done() ? resolve() : void setTimeout(poll, 50));
  poll();
});

async function bake(renderer: THREE.WebGLRenderer): Promise<FarTreeSheet> {
  const maps = FAR_TREE_ROWS.map(({ type }) => ({
    leaf: type === TreeType.CACTUS ? null : getLeafTexture(type),
    bark: type === TreeType.CACTUS ? null : getBarkTexture(BARK_FILES[type] ?? 'oak', 'color'),
  }));
  await Promise.all(maps.flatMap((m) => [m.leaf, m.bark]).filter((t): t is THREE.Texture => !!t).map(loaded));

  const target = () => new THREE.WebGLRenderTarget(CELL * VIEWS, CELL * FAR_TREE_ROWS.length, {
    generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4,
  });
  const color = target(), shape = target();
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  white.needsUpdate = true;
  const material = (leaf: boolean) => shaderMaterial({
    vertexShader: BAKE_VERTEX, fragmentShader: BAKE_FRAGMENT, defines: leaf ? { LEAF: '' } : {}, side: leaf ? THREE.DoubleSide : THREE.FrontSide,
    uniforms: { uMap: { value: white }, uTint: { value: new THREE.Color(1, 1, 1) }, uShape: { value: 0 } }, toneMapped: false,
  });
  const wood = material(false), leaf = material(true);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const frames: THREE.Vector4[] = [];

  const before = { target: renderer.getRenderTarget(), auto: renderer.autoClear, color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), shadows: renderer.shadowMap.autoUpdate };
  renderer.shadowMap.autoUpdate = false;
  renderer.autoClear = false;
  for (const [rt, isShape] of [[color, 0], [shape, 1]] as const) {
    // Behind the leaves: leaf green (or a normal facing up), so shrunken copies have no dark rim.
    renderer.setRenderTarget(rt);
    renderer.setClearColor(isShape ? new THREE.Color().setRGB(0.5, 0.9, 0.5) : new THREE.Color().setRGB(0.24, 0.3, 0.13), isShape ? 0.8 : 0);
    renderer.clear();
    FAR_TREE_ROWS.forEach(({ type, variant }, row) => {
      const geo = TreeGeometryFactory.getTreeGeometry(type, variant, type === TreeType.CACTUS);
      const woodMesh = new THREE.Mesh(geo.wood, wood);
      scene.add(woodMesh);
      wood.uniforms.uMap.value = maps[row].bark ?? white;
      wood.uniforms.uTint.value.set(maps[row].bark ? '#ffffff' : treeBarkColor(type));
      const box = new THREE.Box3().setFromBufferAttribute(geo.wood.getAttribute('position') as THREE.BufferAttribute);
      if (geo.leaves.getAttribute('position')) {
        scene.add(new THREE.Mesh(geo.leaves, leaf));
        leaf.uniforms.uMap.value = maps[row].leaf ?? white;
        box.union(new THREE.Box3().setFromBufferAttribute(geo.leaves.getAttribute('position') as THREE.BufferAttribute));
      }
      wood.uniforms.uShape.value = leaf.uniforms.uShape.value = isShape;
      const reach = Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z);
      const half = Math.max(reach, (box.max.y - box.min.y) / 2) * 1.03;
      const mid = (box.max.y + box.min.y) / 2;
      if (!isShape) frames.push(new THREE.Vector4(half, mid, reach, box.max.y));
      camera.left = -half; camera.right = half; camera.top = half; camera.bottom = -half;
      camera.updateProjectionMatrix();
      for (let view = 0; view < VIEWS; view++) {
        const a = (view / VIEWS) * Math.PI * 2;
        camera.position.set(Math.cos(a) * 100, mid, Math.sin(a) * 100);
        camera.lookAt(0, mid, 0);
        rt.viewport.set(view * CELL, row * CELL, CELL, CELL);
        rt.scissor.copy(rt.viewport);
        rt.scissorTest = true;
        renderer.setRenderTarget(rt);
        renderer.render(scene, camera);
      }
      scene.clear();
    });
    rt.scissorTest = false;
    rt.viewport.set(0, 0, rt.width, rt.height);
  }
  renderer.setRenderTarget(before.target);
  renderer.autoClear = before.auto;
  renderer.setClearColor(before.color, before.alpha);
  renderer.shadowMap.autoUpdate = before.shadows;
  wood.dispose(); leaf.dispose(); white.dispose();
  if (import.meta.env.DEV) (window as unknown as { __farTreeSheet?: () => void }).__farTreeSheet = () => showSheet(renderer, color);
  return { color: color.texture, shape: shape.texture, frames };
}

let sheet: Promise<FarTreeSheet> | null = null;
export const getFarTreeSheet = (renderer: THREE.WebGLRenderer): Promise<FarTreeSheet> => (sheet ??= bake(renderer));

/** Dev: lay the sheet's colours over the page, to judge tree shapes on their own. */
const showSheet = (renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget): void => {
  const { width, height } = target;
  const px = new Uint8Array(width * height * 4);
  renderer.readRenderTargetPixels(target, 0, 0, width, height, px);
  const image = new ImageData(width, height);
  for (let y = 0; y < height; y++) image.data.set(px.subarray((height - 1 - y) * width * 4, (height - y) * width * 4), y * width * 4);
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  canvas.style.cssText = 'position:fixed;inset:0;margin:auto;height:100vh;z-index:99999;background:#b8c4cc';
  document.body.append(canvas);
};

const CARD_VERTEX = /* glsl */ `
  attribute vec4 aTree;  // place and scale
  attribute vec2 aKind;  // sheet row, turn
  uniform vec4 uFrames[${FAR_TREE_ROWS.length}];
  uniform float uSurvey; // 1: trees from the far survey, hidden where the real chunk is loaded
  varying vec2 vCard;
  flat varying vec4 vLook; // row of the sheet, the two sides shown, how much of the second
  flat varying vec3 vYaw; // its turn (cos, sin); how deep in snow it stands
  flat varying float vSeed;
  flat varying float vPush;
  varying float vTreeDist;
  flat varying vec2 vPart; // from .. to: which of its patches are drawn
  #define SINGLE_TREES ${SINGLE_TREES}.0
  ${STANDS_GLSL}
  ${CARD_COMES}
  ${GROUND_ATLAS_GLSL}
  ${WINTER_GLSL}
  void main() {
    vec4 f = uFrames[int(aKind.x + 0.5)];
    vec2 off = aTree.xz - airEye.xz;
    vTreeDist = length(off);
    float hide = 0.0;
    // A tree stands as far as its ground does (standing.ts): the chunk's own and the survey's are one tree, in two halves of its patches.
    float stands = standsHere(aTree.xz);
    vPart = uSurvey > 0.5 ? vec2(stands, 1.0 - smoothstep(SINGLE_TREES - 150.0, SINGLE_TREES, vTreeDist)) : vec2(0.0, min(stands, cardComes(vTreeDist)));
    if (vPart.x >= vPart.y) hide = 1.0;
    // Toward the eye; in the shadow maps, toward the light.
    #ifdef CARD_SHADOW
      vec3 back = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
      vec2 d = length(back.xz) > 0.02 ? normalize(back.xz) : vec2(1.0, 0.0);
    #else
      vec2 d = -off / max(vTreeDist, 0.01);
    #endif
    float c = cos(aKind.y), s = sin(aKind.y);
    float turn = atan(s * d.x + c * d.y, c * d.x - s * d.y) / 6.2831853 * ${VIEWS}.0;
    float at = floor(turn);
    vLook = vec4(aKind.x, mod(at + ${VIEWS}.0, ${VIEWS}.0), mod(at + ${VIEWS + 1}.0, ${VIEWS}.0), turn - at);
    vYaw = vec3(c, s, winterAt(aTree.xz));
    vSeed = fract(aTree.x * 0.137 + aTree.z * 0.071);
    vPush = f.z * aTree.w;
    vCard = position.xy;
    vec3 right = vec3(d.y, 0.0, -d.x);
    csm_Position = hide > 0.5 ? vec3(0.0, -9999.0, 0.0)
      : aTree.xyz + (right * position.x * f.x + vec3(0.0, f.y + position.y * f.x, 0.0)) * aTree.w;
    #ifndef CARD_SHADOW
      csm_Normal = vec3(d.x, 0.0, d.y);
    #endif
  }
`;

const CARD_SAMPLE = /* glsl */ `
  uniform sampler2D uSheetColor;
  uniform sampler2D uSheetShape;
  varying vec2 vCard;
  flat varying vec4 vLook; // row of the sheet, the two sides shown, how much of the second
  flat varying vec3 vYaw; // its turn (cos, sin); how deep in snow it stands
  flat varying float vSeed;
  flat varying float vPush;
  varying float vTreeDist;
  flat varying vec2 vPart;
  // By patches the size of a leaf, fixed to the tree: by the pixel it was a weave over every wood.
  float patchNumber() {
    vec2 patchAt = vCard * 30.0 + sin(vCard.yx * vec2(67.0, 83.0) + vSeed * 40.0) * 0.55 + sin(vCard.yx * vec2(211.0, 173.0)) * 0.35; // ragged, not square
    return swapHash(vec3(floor(patchAt) + 80.0, floor(vSeed * 97.0)));
  }
  vec2 cardUv(float view) {
    vec2 in01 = clamp(vCard * 0.5 + 0.5, 0.012, 0.988);
    in01.y = 1.0 - in01.y; // drawn maps have their first row on top there
    return (vec2(view, vLook.x) + in01) / vec2(${VIEWS}.0, ${FAR_TREE_ROWS.length}.0);
  }
`;

const CARD_FRAGMENT = /* glsl */ `
  #define SUN_CHEAP
  #define LEAF_CARD
  // A card is flat, the tree is not: look for shadow from the crown's sunny side.
  #define SUN_PUSH vPush
  // The side of a crown away from the sun lies in the shade of the rest of it.
  #define SUN_KEPT vKept.x
  #define SKY_KEPT vKept.y
  vec2 vKept;
  uniform float uRain;
  ${AIR_BLOCK_GLSL}
  ${TREE_SWAP_GLSL}
  ${CARD_SAMPLE}
  float vCardLeaf;
  float vCardSnow;
  ${SNOW_ON_GLSL}
  #define LEAF_TRANSMIT (diffuseColor.rgb * vec3(1.5, 1.55, 0.45) * vCardLeaf)
  #define LEAF_COVERED vCardSnow
  #define LEAF_GLOSS mix(1.0, max(0.1 + uRain * 0.3, vCardSnow), step(0.001, vCardLeaf + vCardSnow))
  void main() {
    float n = patchNumber();
    if (n < vPart.x || n >= vPart.y) discard;
    vec2 uv = cardUv(fract(n * 7.7 + 0.3) < vLook.w ? vLook.z : vLook.y);
    vec2 one = vec2(${VIEWS}.0, ${FAR_TREE_ROWS.length}.0);
    vec2 gx = dFdx(vCard) * 0.5 / one, gy = dFdy(vCard) * 0.5 / one;
    vec4 c = textureGrad(uSheetColor, uv, gx, gy);
    vec4 s = textureGrad(uSheetShape, uv, gx, gy);
    // Shrunken copies lose coverage: ask for less of it with distance.
    float lod = log2(max(length(gx * vec2(${VIEWS * CELL}.0, ${FAR_TREE_ROWS.length * CELL}.0)), 1.0));
    if (c.a < mix(0.42, 0.24, clamp(lod / 3.0, 0.0, 1.0))) discard;
    float leaf = step(0.475, s.a);
    float ao = leaf > 0.5 ? clamp(s.a * 2.0 - 1.0, 0.0, 1.0) : 0.75;
    vCardLeaf = leaf * mix(0.45, 1.15, ao);
    vec3 col = c.rgb * c.rgb;
    col *= mix(vec3(1.0), mix(vec3(0.88, 0.94, 0.94), vec3(1.14, 1.06, 0.88), vSeed), leaf);
    csm_AO = 1.0 - ao;
    vec3 local = normalize(s.xyz * 2.0 - 1.0);
    vec3 N = vec3(vYaw.x * local.x + vYaw.y * local.z, local.y, -vYaw.y * local.x + vYaw.x * local.z);
    // As if it were a ball: how long the sun's way is through it to this place.
    // What little light reaches (ao) lies deep in it.
    vec3 inBall = N * mix(0.1, 0.96, ao);
    float rest = 1.0 - dot(inBall, inBall), ahead = dot(inBall, airSun.xyz);
    vKept = exp(-vec2(sqrt(ahead * ahead + rest) - ahead, sqrt(inBall.y * inBall.y + rest) - inBall.y) * vec2(2.2, 0.9));
    float pads = vYaw.z < 0.01 ? 0.0 : snowLumps(vCard * vec2(9.0, 17.0) + vSeed * 40.0) * 0.6 + snowLumps(vCard * vec2(23.0, 37.0) + vSeed * 70.0) * 0.4;
    float snow = snowOn(vYaw.z, 0.17 + N.y * 0.12 + ao * 0.3, pads * 1.3 - 0.25 + c.g * 0.9);
    csm_DiffuseColor = vec4(mix(col, SNOW_ON_THINGS, snow), 1.0);
    csm_Roughness = mix(mix(mix(0.92, 0.58, leaf), 0.4, uRain * 0.6), 0.85, snow);
    vCardLeaf *= 1.0 - snow; vCardSnow = snow;
    csm_FragNormal = normalize((viewMatrix * vec4(mix(N, vec3(0.0, 1.0, 0.0), snow * 0.6), 0.0)).xyz);
  }
`;

const CARD_DEPTH_FRAGMENT = /* glsl */ `
  ${AIR_BLOCK_GLSL}
  ${TREE_SWAP_GLSL}
  ${CARD_SAMPLE}
  void main() {
    float n = patchNumber();
    if (n < vPart.x || n >= vPart.y) discard;
    if (texture2D(uSheetColor, cardUv(vLook.w > 0.5 ? vLook.z : vLook.y)).a < 0.35) discard;
  }
`;

/** `survey`: trees known only from the far survey, which give way to those of loaded chunks. */
export const createFarTreeMaterial = (from: FarTreeSheet, survey: boolean): THREE.Material => litMaterial({
  baseMaterial: THREE.MeshStandardMaterial, vertexShader: CARD_VERTEX, fragmentShader: CARD_FRAGMENT, side: THREE.DoubleSide, metalness: 0,
  shadow: { vertexShader: `#define CARD_SHADOW\n${CARD_VERTEX}`, fragmentShader: CARD_DEPTH_FRAGMENT },
  uniforms: {
    uSheetColor: { value: from.color }, uSheetShape: { value: from.shape }, uFrames: { value: from.frames },
    uSurvey: { value: survey ? 1 : 0 }, uStands, uGround: { value: groundAtlas.texture }, uRain: sharedUniforms.uRain, uWinter,
  },
});

const quad = new THREE.PlaneGeometry(2, 2);

/** One card, to be drawn many times. */
export { quad as farTreeQuad };

/** What the cards read of each tree (stride FAR_TREE_STRIDE, world space): where and how large; sheet row and turn. */
export const CARD_ROWS = { aTree: 4, aKind: 2 };
export const cardTroop = (trees: Float32Array): Troop => troop(trees, FAR_TREE_STRIDE, (i, out, o) => {
  const k = i * FAR_TREE_STRIDE, size = trees[k + 3];
  out[o] = trees[k]; out[o + 1] = trees[k + 1] + 8 * size; out[o + 2] = trees[k + 2]; out[o + 3] = 16 * size;
});
