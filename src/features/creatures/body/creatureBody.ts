import { packAttributes } from '@core/render/packAttributes';
import { stagFace, STAG_SKIN } from './stagFace';
import * as THREE from 'three';
import { litMaterial } from '@core/render/materials';
import { readCreature, type CreatureFile } from './creatureFile';
import { writeBones, type Pose, type Stand } from './pose';

/** So high the grass takes the light from what stands in it (m). */
const SWARD = 0.17;

/**
 * Draws every animal of one kind in one call. Bones come from a texture (one
 * row per animal, world space), and a coat is grown by drawing the skin again a
 * little further out each time (shells), keeping only where a hair stands. The
 * nearer the animal, the more layers; far ones have the skin alone. A first,
 * unlit pass finds which hairs are seen, so only those are ever lit.
 */

export interface CreatureLook {
  /** Fish and birds: thin parts with holes in their picture, seen from both sides. */
  cutout?: boolean;
  stagFace?: boolean;
  roughness?: number;
  /** Hair width at the skin (metres). */
  hair?: number;
  /** 0..1: how many of the long hairs have dark tips. */
  grizzle?: number;
  /** How much its eyes throw back in the dark, 1 if not said: great eyes need less. */
  eyeshine?: number;
  /** Wet, scaly shine. */
  scales?: boolean;
  /** How much one of them differs from the next: lighter or darker (share, both ways), and redder or greyer (0..1). */
  varies?: readonly [number, number];
}

const VARIES = [0.14, 0.5] as const, STEPS = 63;
const roll = (seed: number, n: number): number => { const s = Math.sin(seed * 127.1 + n * 311.7) * 43758.5453; return s - Math.floor(s); };
/** The coat an animal was born with: how light (a factor) and how warm (-1 grey .. 1 red). Always the same for the same seed. */
export const coatOf = (seed: number, [light, warm]: readonly [number, number] = VARIES): { light: number; warm: number } =>
  ({ light: (1 + light) ** (2 * roll(seed, 1) - 1), warm: warm * (2 * roll(seed, 2) - 1) });
/** Both in one number beside "has it layers" (0 or 1): there is no room for another list per animal. The shader takes it apart. */
export const packCoat = (c: { light: number; warm: number }): number => 2 * Math.round(Math.min(1, c.light / 2) * STEPS) + 128 * Math.round((c.warm * 0.5 + 0.5) * STEPS);

const LAYERS = [{ within: 4, count: 22 }, { within: 8, count: 14 }, { within: 16, count: 8 }, { within: 30, count: 4 }];
/** Room for the skins, and always a whole coat for the nearest two. */
export const roomFor = (capacity: number): number => Math.max(capacity * 9, capacity + Math.min(capacity, 2) * LAYERS[0].count);
const layersAt = (distance: number): number => LAYERS.find((l) => distance < l.within)?.count ?? 0;

const VERTEX = /* glsl */ `
  #ifdef STAG_FACE
    attribute vec4 aMotion;
    attribute vec4 aFace;
    varying vec4 vFace;
  #endif
  attribute vec4 aFlow;
  attribute vec2 aSkin;
  attribute vec3 aCoat;
  attribute vec4 aJoint;
  attribute vec4 aWeight;
  attribute vec4 aOne; // row of its bones, layer 0..1, has it layers + its coat (packCoat), height of the ground it stands on
  uniform highp sampler2D uBones;
  varying vec4 vSkin; // place in the picture, how light and how warm this one's coat is
  varying vec3 vCoat;
  varying vec4 vLayer; // layer, has it layers, sky seen, height above the ground
  varying vec3 vLie;
  varying vec3 vAt;

  uniform float uRows;

  vec4 boneRow(float joint, float line) {
    return texelFetch(uBones, ivec2(int(joint * 255.0 + 0.5) * 3 + int(line), int(aOne.x)), 0);
  }
  // The same bone a frame ago, in the lower half of the map.
  vec4 boneLast(float joint, float line) {
    return texelFetch(uBones, ivec2(int(joint * 255.0 + 0.5) * 3 + int(line), int(aOne.x + uRows)), 0);
  }

  void main() {
    vec4 r0 = boneRow(aJoint.x, 0.0) * aWeight.x + boneRow(aJoint.y, 0.0) * aWeight.y + boneRow(aJoint.z, 0.0) * aWeight.z + boneRow(aJoint.w, 0.0) * aWeight.w;
    vec4 r1 = boneRow(aJoint.x, 1.0) * aWeight.x + boneRow(aJoint.y, 1.0) * aWeight.y + boneRow(aJoint.z, 1.0) * aWeight.z + boneRow(aJoint.w, 1.0) * aWeight.w;
    vec4 r2 = boneRow(aJoint.x, 2.0) * aWeight.x + boneRow(aJoint.y, 2.0) * aWeight.y + boneRow(aJoint.z, 2.0) * aWeight.z + boneRow(aJoint.w, 2.0) * aWeight.w;
    vec4 p = vec4(position, 1.0);
    #ifdef STAG_FACE
      vFace = vec4(position, aFace.x);
      p.xy += aMotion.xy * aFace.x + aMotion.zw * aFace.y;
    #endif
    vec3 at = vec3(dot(r0, p), dot(r1, p), dot(r2, p));
    vec3 n = normalize(vec3(dot(r0.xyz, normal), dot(r1.xyz, normal), dot(r2.xyz, normal)));
    vec3 lie = vec3(dot(r0.xyz, aFlow.xyz), dot(r1.xyz, aFlow.xyz), dot(r2.xyz, aFlow.xyz));
    float layer = aOne.y;
    // Hair leaves the skin, then bends over to lie along it.
    vec3 hair = (n * (0.62 * layer - 0.12 * layer * layer) + lie * (0.35 * layer + 0.75 * layer * layer)) * aCoat.x;
    at += hair;
    vec4 l0 = boneLast(aJoint.x, 0.0) * aWeight.x + boneLast(aJoint.y, 0.0) * aWeight.y + boneLast(aJoint.z, 0.0) * aWeight.z + boneLast(aJoint.w, 0.0) * aWeight.w;
    vec4 l1 = boneLast(aJoint.x, 1.0) * aWeight.x + boneLast(aJoint.y, 1.0) * aWeight.y + boneLast(aJoint.z, 1.0) * aWeight.z + boneLast(aJoint.w, 1.0) * aWeight.w;
    vec4 l2 = boneLast(aJoint.x, 2.0) * aWeight.x + boneLast(aJoint.y, 2.0) * aWeight.y + boneLast(aJoint.z, 2.0) * aWeight.z + boneLast(aJoint.w, 2.0) * aWeight.w;
    #ifdef STAG_FACE
      p.xy = position.xy + aMotion.xy * aFace.z + aMotion.zw * aFace.w;
    #endif
    csm_PositionLast = vec3(dot(l0, p), dot(l1, p), dot(l2, p)) + hair;
    #ifdef SHADOW_PASS
      if (layer > 0.0) at = vec3(0.0, -9999.0, 0.0);
    #endif
    float own = floor(aOne.z / 128.0), pale = floor((aOne.z - own * 128.0) / 2.0);
    vSkin = vec4(aSkin, pale / 31.5, own / 31.5 - 1.0);
    vCoat = aCoat;
    vLayer = vec4(layer, aOne.z - own * 128.0 - pale * 2.0, aFlow.w, at.y - aOne.w);
    vLie = lie;
    vAt = at;
    csm_Position = at;
    csm_Normal = n;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D uColours;
  uniform float uHair;
  uniform float uGrizzle;
  uniform float uRain;
  uniform float uEyeshine;
  #ifdef STAG_FACE
    varying vec4 vFace;
  #endif
  varying vec3 vAt;
  varying vec4 vSkin; // place in the picture, how light and how warm this one's coat is
  varying vec3 vCoat;
  varying vec4 vLayer;
  varying vec3 vLie;

  vec3 cell3(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yxz + 33.33);
    return fract((q.xxy + q.yzz) * q.zyx);
  }

  void main() {
    vec4 colour = texture2D(uColours, vSkin.xy);
    // No two of a kind are quite the same colour.
    vec3 born = vSkin.z * vec3(1.0 + 0.13 * vSkin.w, 1.0, 1.0 - 0.20 * vSkin.w);
    float layer = vLayer.x;
    vec3 n = csm_FragNormal;
    #ifdef CUTOUT
      if (colour.a < 0.5) discard;
    #endif
    #ifdef COAT
      float hairs = vCoat.y / uHair;
      vec2 where = vSkin.xy * hairs;
      if (vCoat.z < 0.5) colour.rgb *= born;
      vec3 one = cell3(floor(where));
      vec2 off = fract(where) - (0.5 + (one.xy - 0.5) * 0.5);
      float tall = 0.42 + 0.58 * one.z;
      if (layer > 0.0) {
        // A hair: round, thinner toward its tip.
        float thick = 0.62 * (1.0 - 0.75 * layer / tall);
        #ifndef FOUND
          if (vCoat.x < 0.0008 || layer > tall || dot(off, off) > thick * thick) discard;
        #endif
      }
      float furry = clamp(vCoat.x * 400.0, 0.0, 1.0);
      // Locks: hair hangs together in tufts, each a little lighter or darker.
      float lock = cell3(floor(where * 0.14)).x;
      float deep = mix(1.0, mix(0.42, 1.12, layer), furry * vLayer.y);
      colour.rgb *= deep * mix(1.0, 0.78 + 0.34 * one.x + 0.14 * lock, furry);
      // Guard hairs with dark tips, in locks.
      float tipped = step(one.x * 0.6 + lock * 0.4, uGrizzle) * smoothstep(0.25, 0.75, layer) * smoothstep(0.012, 0.03, vCoat.x);
      colour.rgb *= mix(vec3(1.0), vec3(0.34, 0.31, 0.29), tipped);
      // Each hair catches light its own way.
      vec3 lie = (viewMatrix * vec4(vLie, 0.0)).xyz;
      n = normalize(n + ((one.xyz - 0.5) * 0.7 + lie * (0.25 + 0.35 * layer)) * furry);
      // Down among the blades little light arrives, and what does is green.
      float sward = 1.0 - smoothstep(0.0, ${SWARD.toFixed(2)}, vLayer.w);
      colour.rgb *= mix(vec3(1.0), vec3(0.42, 0.47, 0.34), sward);
      csm_AO = clamp(1.0 - vLayer.z * mix(1.0, 0.55 + 0.45 * layer, furry) * (1.0 - 0.75 * sward), 0.0, 1.0);
      csm_Roughness = mix(0.62, 0.7, furry) - 0.25 * uRain * furry;
      if (vCoat.z > 0.5 && vCoat.z < 1.5) { csm_Roughness = 0.04; colour.rgb = vec3(0.012, 0.007, 0.004); csm_AO = 0.72 * step(EYESHINE, 0.5); }
      if (vCoat.z > 1.5) csm_Roughness = 0.55;
      if (vCoat.z > 2.5) { csm_Roughness = 0.08; csm_AO = 0.0; }
      if (uEyeshine > 0.0 && (vCoat.z > 2.5 || (vCoat.z > 0.5 && vCoat.z < 1.5)) && vCoat.z < 3.5) {
        // In the dark an eye that looks at the light sends it straight back.
        vec3 to = normalize((viewMatrix * vec4(cameraPosition - vAt, 0.0)).xyz);
        csm_Emissive = vec3(0.62, 0.95, 0.55) * EYESHINE * uEyeshine * pow(clamp(dot(n, to), 0.0, 1.0), 5.0);
      }
      if (vCoat.z > 3.5) csm_Emissive = colour.rgb * colour.rgb * 1.15;
      #ifdef STAG_FACE
        ${STAG_SKIN}
      #endif
      colour.rgb *= 1.0 - 0.35 * uRain * furry;
    #else
      colour.rgb *= born;
      csm_AO = 1.0 - vLayer.z;
    #endif
    csm_FragNormal = n;
    csm_DiffuseColor = vec4(colour.rgb, 1.0);
  }
`;

/** Sizes of the smaller tables of bones (animals). */
const TABLES = [4, 12];

interface Row { stand: Stand; pose: Pose; distance: number; coat: number }

export class CreatureBody {
  readonly mesh: THREE.Mesh;
  /** Where the bones are handed over, small to large. The whole of a table goes to the graphics chip every frame: one for 48 birds cost 1.5 ms where three sat. */
  private readonly tables: { rows: number; data: Float32Array; texture: THREE.DataTexture }[];
  private readonly uBones: THREE.IUniform<THREE.DataTexture>;
  private readonly uRows: THREE.IUniform<number>;
  private readonly ones: THREE.InstancedBufferAttribute;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly faces?: THREE.InstancedBufferAttribute;
  private readonly rows: Row[] = [];
  /** Each animal's bones as last drawn. */
  private readonly last = new WeakMap<Pose, Float32Array>();

  constructor(readonly file: CreatureFile, colours: THREE.Texture, readonly capacity: number, uniforms: Record<string, THREE.IUniform>, private readonly look: CreatureLook = {}) {
    const { arrays } = file, g = this.geometry;
    const plain = (name: string, key: keyof CreatureFile['arrays'], normalized = false) =>
      g.setAttribute(name, new THREE.BufferAttribute(arrays[key].data as Float32Array, arrays[key].size, normalized));
    plain('position', 'position'); plain('normal', 'normal', true); plain('aFlow', 'flow', true);
    plain('aSkin', 'skin'); plain('aCoat', 'coat'); plain('aJoint', 'joint', true); plain('aWeight', 'weight', true);
    g.setIndex(new THREE.BufferAttribute(arrays.index.data as Uint16Array, 1));
    const coat = !look.cutout;
    this.ones = new THREE.InstancedBufferAttribute(new Float32Array(4 * (coat ? roomFor(capacity) : capacity)), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    g.setAttribute('aOne', this.ones);
    g.instanceCount = 0;

    const width = file.bones.length * 3;
    this.tables = [...TABLES.filter((n) => n < capacity), capacity].map((rows) => {
      const data = new Float32Array(width * rows * 2 * 4), texture = new THREE.DataTexture(data, width, rows * 2, THREE.RGBAFormat, THREE.FloatType);
      texture.needsUpdate = true;
      return { rows, data, texture };
    });
    this.uBones = { value: this.tables[0].texture }; this.uRows = { value: this.tables[0].rows };

    const defines: Record<string, string> = {};
    if (look.stagFace) {
      defines.STAG_FACE = '1';
      const face = stagFace(arrays.position.data as Float32Array, arrays.coat.data as Float32Array);
      // WebGPU guarantees eight vertex buffers. Share one for the static
      // float attributes so that the per-instance expression fits as well.
      g.setAttribute('position', new THREE.BufferAttribute(face.position, 3));
      g.setAttribute('aMotion', new THREE.BufferAttribute(face.motion, 4));
      packAttributes(g);
      this.faces = new THREE.InstancedBufferAttribute(new Float32Array(this.ones.array.length), 4);
      g.setAttribute('aFace', this.faces.setUsage(THREE.DynamicDrawUsage));
    }
    defines.EYESHINE = (look.eyeshine ?? 1).toFixed(2);
    if (coat) defines.COAT = '1'; else defines.CUTOUT = '1';
    const form = {
      baseMaterial: THREE.MeshStandardMaterial,
      roughness: look.roughness ?? 0.8, metalness: look.scales ? 0.35 : 0,
      side: look.cutout ? THREE.DoubleSide : THREE.FrontSide,
      vertexShader: VERTEX, fragmentShader: FRAGMENT,
      uniforms: { uBones: this.uBones, uRows: this.uRows, uColours: { value: colours }, uHair: { value: look.hair ?? 0.0016 }, uGrizzle: { value: look.grizzle ?? 0 }, uRain: uniforms.uRain, uEyeshine: uniforms.uEyeshine },
    };
    this.mesh = new THREE.Mesh(g, litMaterial({ ...form, defines: coat ? { ...defines, FOUND: '1' } : defines, ...(coat ? { depthFunc: THREE.EqualDepth, depthWrite: false } : {}) }));
    if (coat) {
      const finder = new THREE.Mesh(g, litMaterial({ ...form, defines, colorWrite: false, lights: false }));
      finder.renderOrder = -1;
      finder.frustumCulled = false;
      finder.name = 'coat-finder';
      this.mesh.add(finder);
    }
    this.mesh.frustumCulled = false; // its animals stand all around
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  begin(): void { this.rows.length = 0; }

  add(pose: Pose, stand: Stand, distance: number, seed: number): void {
    if (this.rows.length < this.capacity) this.rows.push({ pose, stand, distance, coat: packCoat(coatOf(seed, this.look.varies)) });
  }

  end(): void {
    const { rows, ones, file } = this, table = this.tables.find((t) => t.rows >= rows.length)!, bonesData = table.data, a = ones.array as Float32Array, most = a.length / 4;
    let i = 0;
    const put = (row: number, layer: number, layered: number, ground: number) => {
      if (i >= most) return;
      const face = rows[row].pose.face;
      if (this.faces && face) this.faces.array.set(face, i * 4);
      a[i * 4] = row; a[i * 4 + 1] = layer; a[i * 4 + 2] = layered + rows[row].coat; a[i * 4 + 3] = ground; i++;
    };
    rows.sort((p, q) => p.distance - q.distance); // the nearest get their layers first
    const coat = most > this.capacity;
    const layers = rows.map((r) => (coat ? layersAt(r.distance) : 0));
    rows.forEach((r, n) => {
      const size = file.bones.length * 12, at = n * size;
      writeBones(file, r.pose.now, r.stand, bonesData, at, r.pose.swell);
      const now = bonesData.subarray(at, at + size);
      const last = this.last.get(r.pose);
      bonesData.set(last ?? now, (n + table.rows) * size);
      if (last) last.set(now); else this.last.set(r.pose, now.slice());
      put(n, 0, layers[n] ? 1 : 0, r.stand.afloat ? -1e4 : r.stand.y - SWARD * (r.stand.bare ?? 0));
    });
    rows.forEach((r, n) => { for (let l = layers[n]; l > 0; l--) put(n, l / layers[n], 1, r.stand.afloat ? -1e4 : r.stand.y - SWARD * (r.stand.bare ?? 0)); });
    if (this.faces && i) this.faces.needsUpdate = true;
    this.geometry.instanceCount = i;
    this.mesh.visible = i > 0;
    if (i > 0) { this.uBones.value = table.texture; this.uRows.value = table.rows; table.texture.needsUpdate = true; ones.needsUpdate = true; }
  }

  dispose(): void {
    this.geometry.dispose();
    for (const m of [this.mesh, ...this.mesh.children as THREE.Mesh[]]) (m.material as THREE.Material).dispose();
    for (const t of this.tables) t.texture.dispose();
  }
}

const files = new Map<string, Promise<CreatureFile>>();
export const loadCreatureFile = (url: string): Promise<CreatureFile> => {
  let p = files.get(url);
  if (!p) files.set(url, p = fetch(url).then((r) => { if (!r.ok) throw new Error(`creature file: ${r.status}`); return r.arrayBuffer(); }).then(readCreature));
  return p;
};
