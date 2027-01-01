import * as THREE from 'three';
import { FULLSCREEN_VERTEX, shaderMaterial, type UniformMaterial } from './materials';

/**
 * Light that bounces. Round the player hang two nets of probes, a fine one and a coarse one. Each probe knows, for
 * six directions, the light that comes back from what stands there (sunlit sand, turf, snow, a cliff, a wall) and how
 * much of the sky it sees. Every lit material reads them in place of one mean colour of the land and one look at the sky
 * (`core/gpu/litMaterial.ts`).
 *
 * The graphics chip fills them: from each probe a few rays walk through a coarse model of the world (`Matter`,
 * features/environment/logic/matter.ts), and where one ends, the sun's own shadow map says whether the sun is there.
 * What the probes knew a moment ago lights those places too, so light goes round more than one corner. One flat layer of
 * a net every few frames; nothing is baked, so the sun, digging, building and falling trees follow by themselves.
 *
 * Both nets wrap round like a tile (cell number modulo size), so nothing moves when the player walks.
 */
export const NET = { wide: 48, high: 24, near: 1, far: 3 } as const;
const { wide: N, high: H } = NET;
/** Each of the six directions has its own piece of the map, with a seam column on both sides so it can be read smoothly. */
const PIECE = N + 2, NET_WIDTH = PIECE * 6;
const RAYS = 10, STEPS = 15;

/** What every lit material reads (`bounceNodes` in core/gpu). */
export const bounceBlock = {
  /** Middle of each net (m); w: how far it is trusted, 0..1. */
  near: new THREE.Vector4(0, 0, 0, 0),
  far: new THREE.Vector4(0, 0, 0, 0),
  /** rgb: what the sky's own light map holds for the ground (taken out again, the probes know better); w: what gives back the sky dimmed for an eye underground. */
  ground: new THREE.Vector4(0, 0, 0, 1),
};
/** The nets, in one map: six directions side by side, first the fine net, then the coarse. Across: x; down: z; layers: height. */
export const bounceMap = new THREE.RenderTarget3D(NET_WIDTH * 2, N, H, { type: THREE.HalfFloatType, depthBuffer: false });
bounceMap.texture.generateMipmaps = false;
bounceMap.texture.minFilter = bounceMap.texture.magFilter = THREE.LinearFilter;
bounceMap.texture.wrapS = THREE.ClampToEdgeWrapping;
bounceMap.texture.wrapT = (bounceMap.texture as THREE.Data3DTexture).wrapR = THREE.RepeatWrapping;

interface Chip { backend?: { isWebGPUBackend?: boolean; device?: { limits: { maxSampledTexturesPerShaderStage: number } } } }
/** Whether the nets can be read at all: not on the WebGL 2 path, nor where a shader may read only sixteen maps. The plain light stays there. */
export const bounceFits = (renderer: unknown): boolean => {
  const { backend } = renderer as Chip;
  return !!backend?.isWebGPUBackend && (backend.device?.limits.maxSampledTexturesPerShaderStage ?? 0) > 16;
};

const SIZE = `vec3(${N}.0, ${H}.0, ${N}.0)`;
const real = (v: number): string => (Number.isInteger(v) ? `${v}.0` : String(v));

/**
 * `netLight(place, normal, fine)`: rgb light come back from things, a: share of the sky (1 for a floor under open sky, half for a wall).
 * `netEdge(place, middle, cell)`: 0 in the middle of a net .. 1 at its rim.
 */
export const BOUNCE_GLSL = /* glsl */ `
  uniform highp sampler3D uNets;
  float netEdge(vec3 p, vec3 middle, float cell) {
    vec3 q = abs(p - middle) / (${SIZE} * 0.5 * cell);
    return max(q.x, max(q.y, q.z));
  }
  vec4 netFace(vec3 g, float first, float face) {
    return textureLod(uNets, vec3((first + face * ${PIECE}.0 + 1.0 + fract(g.x / ${N}.0) * ${N}.0) / ${NET_WIDTH * 2}.0, g.z / ${N}.0, g.y / ${H}.0), 0.0);
  }
  vec4 netLight(vec3 p, vec3 n, float fine) {
    vec3 g = p / mix(${real(NET.far)}, ${real(NET.near)}, fine), w = n * n, back = step(n, vec3(0.0));
    float first = (1.0 - fine) * ${NET_WIDTH}.0;
    return netFace(g, first, back.x) * w.x + netFace(g, first, 2.0 + back.y) * w.y + netFace(g, first, 4.0 + back.z) * w.z;
  }
`;

/** The same from one direction, picked by grain as often as it counts: for grass and leaves, where the picture built up over time evens it out. */
export const BOUNCE_BY_GRAIN_GLSL = /* glsl */ `
  vec4 netGrain(vec3 p, vec3 n, float fine, float grain) {
    vec3 g = p / mix(${real(NET.far)}, ${real(NET.near)}, fine), w = n * n, back = step(n, vec3(0.0));
    float face = grain < w.y ? 2.0 + back.y : grain < w.y + w.x ? back.x : 4.0 + back.z;
    return netFace(g, (1.0 - fine) * ${NET_WIDTH}.0, face);
  }
`;

const TRACE_FRAGMENT = /* glsl */ `
  precision highp sampler3D;
  uniform sampler3D uNear;   // what stands there: rgb its colour times how full the cell is, a: how full
  uniform sampler3D uFar;
  uniform sampler2D uSunMap; // the widest shadow map of the sun
  uniform mat4 uSunView;
  uniform vec4 uSun;         // xyz toward the sun (or moon), w: bias of its map
  uniform vec3 uSunLight;
  uniform vec3 uSkyLight;    // of the open sky on a floor
  uniform vec3 uGround;      // what the land gives back beyond what is known
  uniform vec3 uMidNear;     // middle cell of each net
  uniform vec3 uMidFar;
  uniform vec3 uWas;         // and where the net being filled stood when this layer was last done
  uniform float uFine;       // 1: the fine net is being filled
  uniform float uLayer;
  uniform float uKeep;       // how much of what it knew before stays
  ${BOUNCE_GLSL}

  vec4 standsAt(vec3 p) {
    vec4 m = vec4(0.0);
    if (uFine > 0.5 && netEdge(p, uMidNear * ${real(NET.near)}, ${real(NET.near)}) < 0.94) m = textureLod(uNear, p / (${SIZE} * ${real(NET.near)}), 0.0);
    else if (netEdge(p, uMidFar * ${real(NET.far)}, ${real(NET.far)}) < 0.96) m = textureLod(uFar, p / (${SIZE} * ${real(NET.far)}), 0.0);
    return m;
  }
  // Which way the thing at p looks that is m full.
  vec3 faceAt(vec3 p, float h, float m, vec3 d) {
    vec3 s = vec3(d.x < 0.0 ? 1.0 : -1.0, d.y < 0.0 ? 1.0 : -1.0, d.z < 0.0 ? 1.0 : -1.0); // toward where the ray came from: half the looks of slopeAt
    return s * vec3(m - standsAt(p + vec3(s.x * h, 0.0, 0.0)).a, m - standsAt(p + vec3(0.0, s.y * h, 0.0)).a, m - standsAt(p + vec3(0.0, 0.0, s.z * h)).a);
  }
  vec3 slopeAt(vec3 p, float h) {
    return vec3(standsAt(p - vec3(h, 0.0, 0.0)).a - standsAt(p + vec3(h, 0.0, 0.0)).a,
                standsAt(p - vec3(0.0, h, 0.0)).a - standsAt(p + vec3(0.0, h, 0.0)).a,
                standsAt(p - vec3(0.0, 0.0, h)).a - standsAt(p + vec3(0.0, 0.0, h)).a);
  }
  float sunAt(vec3 p) {
    vec3 c = (uSunView * vec4(p, 1.0)).xyz;
    c.y = 1.0 - c.y;
    float lit = 1.0;
    if (all(greaterThan(c, vec3(0.0))) && all(lessThan(c, vec3(1.0)))) lit = step(c.z + uSun.w, textureLod(uSunMap, c.xy, 0.0).r);
    return lit;
  }

  void main() {
    ivec2 px = ivec2(gl_FragCoord.xy);
    int piece = px.x / ${PIECE};
    float cell = mix(${real(NET.far)}, ${real(NET.near)}, uFine);
    vec3 middle = mix(uMidFar, uMidNear, uFine);
    vec3 i = vec3(mod(float(px.x - piece * ${PIECE}) + ${N - 1}.0, ${N}.0), uLayer, float(px.y));
    vec3 id = i + ${SIZE} * floor((middle - i) / ${SIZE} + 0.5);
    vec3 P = (id + 0.5) * cell;
    vec3 away = abs(id + 0.5 - uWas) / (${SIZE} * 0.5);
    float keep = max(away.x, max(away.y, away.z)) < 1.0 ? uKeep : 0.0;

    vec3 axis = vec3(0.0), side = vec3(0.0), up = vec3(0.0);
    float way = piece % 2 == 0 ? 1.0 : -1.0;
    if (piece < 2) { axis.x = way; side.y = 1.0; up.z = 1.0; }
    else if (piece < 4) { axis.y = way; side.x = 1.0; up.z = 1.0; }
    else { axis.z = way; side.y = 1.0; up.x = 1.0; }

    // A probe in the ground or in a wall steps out of it: the way it looks, for only what stands on that side asks it.
    // (Out along the slope would not do: a thin wall has none.)
    float stuck = standsAt(P).a, buried = 0.0;
    if (stuck > 0.2) {
      float ahead = standsAt(P + axis * cell).a;
      buried = step(0.95, min(stuck, ahead)); // nobody asks it
      if (ahead < stuck) P += axis * cell * 0.8 * smoothstep(0.2, 0.4, stuck);
      else { vec3 free = slopeAt(P, cell); P += free / max(length(free), 0.05) * cell * 0.8 * smoothstep(0.2, 0.5, stuck); }
    }

    vec3 light = vec3(0.0), miss = vec3(0.0);
    float sky = 0.0, above = 0.0;
    for (int r = 0; r < ${RAYS}; r++) {
      if (buried > 0.5) break;
      float q = (float(r) + 0.5) / ${RAYS}.0, out1 = sqrt(q), turn = float(r) * 2.39996323 + 0.4;
      vec3 d = normalize(side * (out1 * cos(turn)) + up * (out1 * sin(turn)) + axis * sqrt(1.0 - q));
      float through = 1.0, far1 = cell * 0.5, pace = cell * 0.75;
      for (int k = 0; k < ${STEPS}; k++) {
        if (through <= 0.03) break;
        vec3 p = P + d * far1;
        vec4 m = standsAt(p);
        if (m.a > 0.02) {
          // Half full is where a thing begins: a wall thinner than a cell then counts as one cell, no more, and no light slips through between two looks. Leaves let some through.
          float took = through * max(min(1.0, m.a * 1.15), smoothstep(0.35, 0.6, m.a));
          if (took > 0.05) {
            vec3 before = p - d * max(pace, 0.8) * 0.8, n = -d;
            float falls = 0.45; // leaves face every way
            if (m.a > 0.35) {
              vec3 slope = faceAt(p, max(pace, 1.0), m.a, d);
              float firm = length(slope);
              if (firm > 0.15) n = slope / firm;
              falls = mix(falls, max(dot(n, uSun.xyz), 0.0), smoothstep(0.15, 0.6, firm));
            }
            float fine = uFine * step(netEdge(before, uMidNear * ${real(NET.near)}, ${real(NET.near)}), 0.9);
            vec4 round = netLight(before, n, fine);
            light += m.rgb / m.a * took * (uSunLight * (falls * sunAt(before) * 0.3183) + uSkyLight * round.a + round.rgb);
          }
          through -= took;
        }
        far1 += pace;
        if (k > 5) pace = max(pace, k > 9 ? ${real(NET.far)} : ${real(NET.far / 2)}); // coarser with distance
      }
      through = through > 0.05 ? through : 0.0;
      float high = smoothstep(-0.02, 0.04, d.y);
      above += high;
      sky += through * high;
      miss += uGround * (through * (1.0 - high));
    }
    // A handful of rays does not fall half above and half below the horizon: the open field has to come out even.
    float half1 = piece == 2 ? 1.0 : piece == 3 ? 0.0 : 0.5;
    sky *= half1 / max(above, 0.5);
    miss *= (1.0 - half1) / max(${RAYS}.0 - above, 0.5);
    vec4 now = vec4(light / ${RAYS}.0 + miss, sky);
    now = now.r >= 0.0 && now.g >= 0.0 && now.b >= 0.0 && now.a >= 0.0 ? min(now, vec4(1000.0)) : vec4(0.0);
    vec4 old = texelFetch(uNets, ivec3(px.x + int((1.0 - uFine) * ${NET_WIDTH}.0), px.y, int(uLayer)), 0);
    gl_FragColor = mix(now, old, keep);
  }
`;

/** Everything the rays need to know of the world now. */
export interface BounceWorld {
  near: { texture: THREE.Data3DTexture; middle: THREE.Vector3 };
  far: { texture: THREE.Data3DTexture; middle: THREE.Vector3 };
  sunMap: THREE.Texture; sunView: THREE.Matrix4; sunBias: number;
  sunWay: THREE.Vector3; sunLight: THREE.Color; skyLight: THREE.Color; ground: THREE.Color;
}

export class Bounce {
  private readonly done = new THREE.WebGLRenderTarget(NET_WIDTH, N, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
  private readonly trace: UniformMaterial;
  private readonly stage = new THREE.Scene();
  private readonly lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly from = new THREE.Box2(new THREE.Vector2(), new THREE.Vector2(NET_WIDTH, N));
  private readonly onto = new THREE.Vector3();
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly was = [0, 1].map(() => Array.from({ length: H }, () => new THREE.Vector3(1e6, 0, 0)));
  private readonly next = [0, 0];
  private turn = 0;
  /** Layers each net has done since everything was new. */
  readonly laid = [0, 0];

  constructor() {
    this.trace = shaderMaterial({ vertexShader: FULLSCREEN_VERTEX, fragmentShader: TRACE_FRAGMENT, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, uniforms: {
      uNets: { value: bounceMap.texture }, uNear: { value: null }, uFar: { value: null }, uSunMap: { value: null }, uSunView: { value: new THREE.Matrix4() }, uSun: { value: new THREE.Vector4(0, 1, 0, 0) },
      uSunLight: { value: new THREE.Color() }, uSkyLight: { value: new THREE.Color() }, uGround: { value: new THREE.Color() },
      uMidNear: { value: new THREE.Vector3() }, uMidFar: { value: new THREE.Vector3() }, uWas: { value: new THREE.Vector3() },
      uFine: { value: 1 }, uLayer: { value: 0 }, uKeep: { value: 0 },
    } });
    this.quad.material = this.trace;
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  private asked: { net: number; layer: number; x: number; z: number; tell: (v: number[][]) => void } | null = null;
  /** For looking into a probe: what it knows toward +x, -x, +y, -y, +z, -z (light, and share of the sky). */
  ask(x: number, y: number, z: number, net = 0): Promise<number[][]> {
    const cell = net ? NET.far : NET.near, at = (v: number, n: number) => ((Math.floor(v / cell) % n) + n) % n;
    return new Promise((tell) => { this.asked = { net, layer: at(y, H), x: at(x, N), z: at(z, N), tell }; });
  }

  /** Nothing known any more (another place, another hour). */
  forget(): void {
    this.was.flat().forEach((v) => v.set(1e6, 0, 0));
    this.laid.fill(0);
  }

  /** Fill `layers` more layers: two of the fine net for each of the coarse. */
  update(renderer: THREE.WebGLRenderer, world: BounceWorld, layers = 1): void {
    const u = this.trace.uniforms, target = renderer.getRenderTarget(), autoClear = renderer.autoClear;
    u.uNear.value = world.near.texture; u.uFar.value = world.far.texture;
    u.uSunMap.value = world.sunMap; u.uSunView.value.copy(world.sunView);
    u.uSun.value.set(world.sunWay.x, world.sunWay.y, world.sunWay.z, world.sunBias);
    u.uSunLight.value.copy(world.sunLight); u.uSkyLight.value.copy(world.skyLight); u.uGround.value.copy(world.ground);
    u.uMidNear.value.copy(world.near.middle); u.uMidFar.value.copy(world.far.middle);
    renderer.autoClear = false;
    for (let n = 0; n < layers; n++) {
      const net = this.turn++ % 3 === 2 ? 1 : 0, layer = this.next[net], was = this.was[net][layer];
      this.next[net] = (layer + 1) % H;
      u.uFine.value = 1 - net; u.uLayer.value = layer; u.uWas.value.copy(was); u.uKeep.value = 0.4;
      was.copy(net ? world.far.middle : world.near.middle);
      renderer.setRenderTarget(this.done);
      renderer.render(this.stage, this.lens);
      // Copied over, not drawn: every pass has a price of its own, which is also why it is a whole layer now and then and not a bit of one each frame.
      renderer.copyTextureToTexture(this.done.texture, bounceMap.texture, this.from, this.onto.set(net * NET_WIDTH, 0, layer));
      this.laid[net]++;
      const a = this.asked;
      if (a && a.net === net && a.layer === layer) {
        this.asked = null;
        const read = renderer as unknown as { readRenderTargetPixelsAsync(t: unknown, x: number, y: number, w: number, h: number): Promise<Uint16Array> };
        void read.readRenderTargetPixelsAsync(this.done, 0, a.z, NET_WIDTH, 1).then((v) => {
          a.tell(Array.from({ length: 6 }, (_, f) => [0, 1, 2, 3].map((c) => THREE.DataUtils.fromHalfFloat(v[(f * PIECE + 1 + a.x) * 4 + c]))));
        });
      }
    }
    renderer.setRenderTarget(target);
    renderer.autoClear = autoClear;
  }

  dispose(): void {
    this.done.dispose(); this.trace.dispose(); this.quad.geometry.dispose();
  }
}
